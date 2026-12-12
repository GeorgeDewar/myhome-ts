import * as THREE from "three";
import { ROOM_AT_GLSL, type ExtraLight } from "./bounce";

/**
 * Proof of concept: light straight from the sky, worked out once for a plan rather than each frame.
 *
 * The sky is a huge, soft light, so each point in a room is lit by all the sky it can see through the windows. That is
 * found for points on a grid through the plan: the plan is drawn from many directions over the sky and the ground,
 * as depth pictures like shadow maps, and each point adds up the directions it can see. It does so for each of the six
 * directions a surface can face (an "ambient cube"), and a surface blends those of the point just in front of it,
 * by its normal.
 *
 * A small window takes up few of those directions, so points far from it see one or two more or fewer than the next,
 * which looks blotchy. Once they are all in, each point is averaged with those around it that it has a way to.
 *
 * Values are a fraction of the sky's illuminance on open level ground, so the time of day only scales them.
 */

// The number of directions over the whole sphere, about half of them over the sky and half over the ground
const DIRECTIONS = 2048;
// Steps through the directions in an order that is spread over the sphere, and has no factor in common with their number
const ORDER_STRIDE = 1229;
const CELL_METRES = 0.2;
const MAX_CELLS = 256;
const MAX_LAYERS = 96;
const DEPTH_SIZE = 1024;
// Past the plan, so that points just outside it see out
const MARGIN_METRES = 1;
// Depth bias, in metres, so that a point isn't hidden by a surface it is just in front of
const BIAS_METRES = 0.03;
const GROUND_REFLECTANCE = 0.2;
// How many times each point is averaged with those next to it
const SMOOTH_PASSES = 2;

// The six directions of an ambient cube, in the order stored: +x, -x, +y in one texture, and -y, +z, -z in the other
const AXES = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];

/** Directions spread evenly over the sphere. */
const sphereDirections = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / count;
    const radius = Math.sqrt(1 - y * y);
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  });

/**
 * Light from a direction, as a fraction of the sky's illuminance on level ground: an overcast sky (the CIE's standard
 * one), three times brighter overhead than at the horizon, or below the horizon the ground that it lights.
 */
const radiance = (direction: THREE.Vector3) =>
  direction.y > 0 ? (3 * (1 + 2 * direction.y)) / (7 * Math.PI) : GROUND_REFLECTANCE / Math.PI;

const weights = (direction: THREE.Vector3) => {
  const amount = radiance(direction) * ((4 * Math.PI) / DIRECTIONS);
  return AXES.map((axis) => amount * Math.max(0, axis.dot(direction)));
};

const accumulateShader = {
  vertexShader: `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`,
  fragmentShader: `
uniform sampler2D depth;
uniform mat4 lightMatrix;
uniform vec3 gridMin;
uniform float cell;
uniform float layer;
uniform float bias;
uniform vec3 weights;
void main() {
  // Each layer is across x and z, and the layers go up through y
  vec3 world = gridMin + vec3(gl_FragCoord.x, layer + 0.5, gl_FragCoord.y) * cell;
  vec4 clip = lightMatrix * vec4(world, 1.0);
  vec3 position = clip.xyz / clip.w * 0.5 + 0.5;
  float seen = 1.0;
  if (all(greaterThan(position.xy, vec2(0.0))) && all(lessThan(position.xy, vec2(1.0))))
    seen = position.z - bias <= texture2D(depth, position.xy).r ? 1.0 : 0.0;
  gl_FragColor = vec4(weights * seen, 0.0);
}`,
};

const smoothShader = {
  vertexShader: accumulateShader.vertexShader,
  fragmentShader: `
${ROOM_AT_GLSL}
uniform highp sampler3D sourceA;
uniform highp sampler3D sourceB;
uniform bool second;
uniform vec3 gridMin;
uniform float cell;
uniform int layer;
vec3 pointAt(ivec3 texel) {
  return gridMin + (vec3(texel.xzy) + 0.5) * cell;
}
void main() {
  ivec3 texel = ivec3(ivec2(gl_FragCoord.xy), layer);
  ivec3 last = textureSize(sourceA, 0) - 1;
  vec3 point = pointAt(texel);
  int room = bounceRoomAt(point);
  vec4 own = second ? texelFetch(sourceB, texel, 0) : texelFetch(sourceA, texel, 0);
  gl_FragColor = own;
  // Points outdoors see plenty of directions
  if (room == 0) return;
  bounceFindOpening(point);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = 0; i < 27; i++) {
    ivec3 offset = ivec3(i % 3, (i / 3) % 3, i / 9) - 1;
    ivec3 other = texel + offset;
    if (any(lessThan(other, ivec3(0))) || any(greaterThan(other, last))) continue;
    vec4 a = texelFetch(sourceA, other, 0);
    vec4 b = texelFetch(sourceB, other, 0);
    // Points that see nothing at all are inside walls, and would darken those beside them
    if (dot(a + b, vec4(1.0)) <= 0.0) continue;
    vec3 otherPoint = pointAt(other);
    // Half as much for each step away
    float weight = exp2(-float(abs(offset.x) + abs(offset.y) + abs(offset.z)));
    weight *= bounceWay(point, room, otherPoint, bounceRoomAt(otherPoint));
    sum += (second ? b : a) * weight;
    total += weight;
  }
  if (total > 0.0) gl_FragColor = sum / total;
}`,
};

/** `rooms` are the uniforms of `createBounce`, for which points light gets between. */
export const createSkyBake = (rooms: () => Record<string, THREE.IUniform>) => {
  const uniforms = {
    skyA: { value: null as THREE.Data3DTexture | null },
    skyB: { value: null as THREE.Data3DTexture | null },
    skyGridMin: { value: new THREE.Vector3() },
    // One over the grid's size, in metres
    skyGridScale: { value: new THREE.Vector3() },
    // The number of points across x, up y and across z, and the distance between them, in metres
    skySize: { value: new THREE.Vector3(1, 1, 1) },
    // Zero until there is a grid
    skyCell: { value: 0 },
    // The ambient cube of a point that sees all the sky and ground, outside the grid
    skyOpen: { value: new Float32Array(6) },
    // The sky's colour times its illuminance, or zero to leave it out
    skyLight: { value: new THREE.Color(0, 0, 0) },
    // Makes up for the directions not yet worked out
    skyScale: { value: 0 },
  };
  let targets: THREE.WebGL3DRenderTarget[] = [];

  const open = AXES.map(() => 0);
  for (const direction of sphereDirections(DIRECTIONS))
    weights(direction).forEach((value, axis) => (open[axis] += value));
  uniforms.skyOpen.value.set(open);

  const light: ExtraLight = {
    uniforms,
    declarations: `
uniform highp sampler3D skyA;
uniform highp sampler3D skyB;
uniform vec3 skyGridMin;
uniform vec3 skyGridScale;
uniform vec3 skySize;
uniform float skyCell;
uniform float skyOpen[6];
uniform vec3 skyLight;
uniform float skyScale;`,
    irradiance: `
  if (skyLight != vec3(0.0) && skyScale > 0.0) {
    // The textures go across x and z, and up through y
    vec3 skyUv = ((bounceProbe - skyGridMin) * skyGridScale).xzy;
    vec3 skyPositive = vec3(skyOpen[0], skyOpen[2], skyOpen[4]);
    vec3 skyNegative = vec3(skyOpen[1], skyOpen[3], skyOpen[5]);
    if (skyCell > 0.0 && all(greaterThanEqual(skyUv, vec3(0.0))) && all(lessThanEqual(skyUv, vec3(1.0)))) {
      // Blends the nearest points, like the texture's own filtering, but only those in the same room as the surface,
      // so that light from past a nearby wall, floor or ceiling doesn't leak in. Those in the next room count as much
      // as the way to them is open, so that the light changes smoothly through an opening.
      vec3 skyAt = (bounceProbe - skyGridMin) / skyCell - 0.5;
      ivec3 skyBase = ivec3(floor(skyAt));
      vec3 skyFraction = skyAt - vec3(skyBase);
      vec4 a = vec4(0.0);
      vec4 b = vec4(0.0);
      float skyWeight = 0.0;
      for (int corner = 0; corner < 8; corner++) {
        ivec3 offset = ivec3(corner & 1, (corner >> 1) & 1, (corner >> 2) & 1);
        ivec3 point = clamp(skyBase + offset, ivec3(0), ivec3(skySize) - 1);
        vec3 share = mix(1.0 - skyFraction, skyFraction, vec3(offset));
        vec3 pointAt = skyGridMin + (vec3(point) + 0.5) * skyCell;
        float weight = share.x * share.y * share.z;
        if (weight > 0.0) weight *= bounceWay(bounceProbe, bounceRoom, pointAt, bounceRoomAt(pointAt));
        if (weight <= 0.0) continue;
        a += texelFetch(skyA, point.xzy, 0) * weight;
        b += texelFetch(skyB, point.xzy, 0) * weight;
        skyWeight += weight;
      }
      if (skyWeight > 0.001) {
        a *= skyScale / skyWeight;
        b *= skyScale / skyWeight;
      } else {
        a = texture(skyA, skyUv) * skyScale;
        b = texture(skyB, skyUv) * skyScale;
      }
      skyPositive = vec3(a.r, a.b, b.g);
      skyNegative = vec3(a.g, b.r, b.b);
    }
    vec3 skyShare = bounceNormal * bounceNormal;
    vec3 skyFacing = mix(skyNegative, skyPositive, step(0.0, bounceNormal));
    irradiance += skyLight * dot(skyShare, skyFacing);
  }`,
  };

  type Job = {
    geometry: THREE.Object3D;
    size: THREE.Vector3;
    depthTarget: THREE.WebGLRenderTarget;
    depthScene: THREE.Scene;
    material: THREE.ShaderMaterial;
    quad: THREE.Mesh;
    camera: THREE.OrthographicCamera;
    corners: THREE.Vector3[];
    centre: THREE.Vector3;
    radius: number;
    done: number;
    started: number;
  };
  let job: Job | undefined;
  const quadCamera = new THREE.OrthographicCamera();
  // The directions in an order that spreads each part of it over the sphere, so that the light is roughly right early on
  const directions = sphereDirections(DIRECTIONS);
  const order = directions.map((_, index) => directions[(index * ORDER_STRIDE) % DIRECTIONS]);

  const endJob = () => {
    if (!job) return;
    job.depthTarget.depthTexture?.dispose();
    job.depthTarget.dispose();
    (job.depthScene.overrideMaterial as THREE.Material).dispose();
    job.material.dispose();
    job.quad.geometry.dispose();
    job = undefined;
  };

  const dispose = () => {
    endJob();
    targets.forEach((target) => target.dispose());
    targets = [];
    uniforms.skyA.value = null;
    uniforms.skyB.value = null;
    uniforms.skyScale.value = 0;
  };

  /** Draws the scene a few times with the renderer's state put back afterwards. */
  const drawing = (renderer: THREE.WebGLRenderer, draw: () => void) => {
    const previousTarget = renderer.getRenderTarget();
    const previousClear = renderer.getClearColor(new THREE.Color());
    const previousAlpha = renderer.getClearAlpha();
    const previousShadows = renderer.shadowMap.enabled;
    const previousAutoClear = renderer.autoClear;
    renderer.shadowMap.enabled = false;
    // The grid adds up each direction's light
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    try {
      draw();
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.setClearColor(previousClear, previousAlpha);
      renderer.shadowMap.enabled = previousShadows;
      renderer.autoClear = previousAutoClear;
    }
  };

  const gridTargets = (size: THREE.Vector3) =>
    [0, 1].map(() => {
      const target = new THREE.WebGL3DRenderTarget(size.x, size.z, size.y, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
      });
      target.texture.minFilter = THREE.LinearFilter;
      target.texture.magFilter = THREE.LinearFilter;
      return target;
    });

  const showTargets = () => {
    uniforms.skyA.value = targets[0].texture as THREE.Data3DTexture;
    uniforms.skyB.value = targets[1].texture as THREE.Data3DTexture;
  };

  /** Averages each point of the finished grid with those around it. */
  const smooth = (renderer: THREE.WebGLRenderer, size: THREE.Vector3) => {
    const material = new THREE.ShaderMaterial({
      ...smoothShader,
      uniforms: {
        ...rooms(),
        sourceA: { value: null },
        sourceB: { value: null },
        second: { value: false },
        gridMin: { value: uniforms.skyGridMin.value },
        cell: { value: uniforms.skyCell.value },
        layer: { value: 0 },
      },
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    drawing(renderer, () => {
      for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
        const from = targets;
        const to = gridTargets(size);
        material.uniforms.sourceA.value = from[0].texture;
        material.uniforms.sourceB.value = from[1].texture;
        to.forEach((target, index) => {
          material.uniforms.second.value = index === 1;
          for (let layer = 0; layer < size.y; layer++) {
            material.uniforms.layer.value = layer;
            renderer.setRenderTarget(target, layer);
            renderer.render(quad, quadCamera);
          }
        });
        targets = to;
        from.forEach((target) => target.dispose());
      }
    });
    material.dispose();
    quad.geometry.dispose();
    showTargets();
  };

  return {
    light,
    /** Starts working out the sky light for the plan's geometry, which is in the scene. */
    start(renderer: THREE.WebGLRenderer, geometry: THREE.Object3D) {
      dispose();
      const box = new THREE.Box3().setFromObject(geometry);
      if (box.isEmpty()) return;
      box.expandByScalar(MARGIN_METRES);
      const extent = box.getSize(new THREE.Vector3());
      const cell = Math.max(CELL_METRES, extent.x / MAX_CELLS, extent.z / MAX_CELLS, extent.y / MAX_LAYERS);
      const size = new THREE.Vector3(
        Math.ceil(extent.x / cell),
        Math.ceil(extent.y / cell),
        Math.ceil(extent.z / cell),
      );
      // The grid is drawn a layer at a time across x and z, with layers up through y
      targets = gridTargets(size);
      drawing(renderer, () => {
        for (const target of targets)
          for (let layer = 0; layer < size.y; layer++) {
            renderer.setRenderTarget(target, layer);
            renderer.clear(true, false, false);
          }
      });
      showTargets();
      uniforms.skyGridMin.value.copy(box.min);
      uniforms.skyGridScale.value.set(1 / (size.x * cell), 1 / (size.y * cell), 1 / (size.z * cell));
      uniforms.skySize.value.copy(size);
      uniforms.skyCell.value = cell;

      // The plan's depth from each direction, with only what casts shadows: not glass, nor the ground
      const depthTarget = new THREE.WebGLRenderTarget(DEPTH_SIZE, DEPTH_SIZE, {
        depthTexture: new THREE.DepthTexture(DEPTH_SIZE, DEPTH_SIZE),
      });
      depthTarget.depthTexture!.type = THREE.UnsignedIntType;
      const depthScene = new THREE.Scene();
      depthScene.overrideMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
      const material = new THREE.ShaderMaterial({
        ...accumulateShader,
        uniforms: {
          depth: { value: depthTarget.depthTexture },
          lightMatrix: { value: new THREE.Matrix4() },
          gridMin: { value: box.min.clone() },
          cell: { value: cell },
          layer: { value: 0 },
          bias: { value: 0 },
          weights: { value: new THREE.Vector3() },
        },
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
      });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      quad.frustumCulled = false;
      job = {
        geometry,
        size,
        depthTarget,
        depthScene,
        material,
        quad,
        camera: new THREE.OrthographicCamera(),
        corners: [box.min.x, box.max.x].flatMap((x) =>
          [box.min.y, box.max.y].flatMap((y) => [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, y, z))),
        ),
        centre: box.getCenter(new THREE.Vector3()),
        radius: box.getBoundingSphere(new THREE.Sphere()).radius,
        done: 0,
        started: performance.now(),
      };
    },
    /**
     * Works out more of the sky light, for about `budget` milliseconds. Returns how much of it is done, from 0 to 1,
     * and once it is, how long it took in all, in milliseconds, or undefined if there is nothing to do.
     */
    step(renderer: THREE.WebGLRenderer, budget: number) {
      if (!job) return undefined;
      const current = job;
      const { geometry, size, depthScene, depthTarget, material, quad, camera, corners, centre, radius } = current;
      const until = performance.now() + budget;
      const parent = geometry.parent;
      const hidden: THREE.Object3D[] = [];
      geometry.traverse((object) => {
        if (object instanceof THREE.Mesh && object.visible && !object.castShadow) {
          object.visible = false;
          hidden.push(object);
        }
      });
      depthScene.add(geometry);
      drawing(renderer, () => {
        do {
          const direction = order[current.done];
          camera.position.copy(centre).addScaledVector(direction, radius * 2);
          camera.up.set(0, 1, 0);
          if (Math.abs(direction.y) > 0.99) camera.up.set(0, 0, 1);
          camera.lookAt(centre);
          camera.updateMatrixWorld();
          const inverse = camera.matrixWorld.clone().invert();
          const seen = new THREE.Box3();
          for (const corner of corners) seen.expandByPoint(corner.clone().applyMatrix4(inverse));
          camera.left = seen.min.x;
          camera.right = seen.max.x;
          camera.bottom = seen.min.y;
          camera.top = seen.max.y;
          camera.near = -seen.max.z - 0.1;
          camera.far = -seen.min.z + 0.1;
          camera.updateProjectionMatrix();
          renderer.setRenderTarget(depthTarget);
          renderer.clear(true, true, false);
          renderer.render(depthScene, camera);

          material.uniforms.lightMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          material.uniforms.bias.value = BIAS_METRES / (camera.far - camera.near);
          const amounts = weights(direction);
          targets.forEach((target, index) => {
            material.uniforms.weights.value.fromArray(amounts, index * 3);
            for (let layer = 0; layer < size.y; layer++) {
              material.uniforms.layer.value = layer;
              renderer.setRenderTarget(target, layer);
              renderer.render(quad, quadCamera);
            }
          });
          current.done++;
        } while (current.done < DIRECTIONS && performance.now() < until);
      });
      parent?.add(geometry);
      hidden.forEach((object) => (object.visible = true));
      // Until all directions are in, the light so far stands for the whole sphere
      uniforms.skyScale.value = DIRECTIONS / current.done;
      if (current.done < DIRECTIONS) return { done: current.done / DIRECTIONS, milliseconds: 0 };
      smooth(renderer, size);
      const milliseconds = performance.now() - current.started;
      endJob();
      return { done: 1, milliseconds };
    },
    dispose,
  };
};
