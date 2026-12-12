import * as THREE from "three";
import type { ExtraLight } from "./bounce";
import { createGridBounce, type Grid } from "./gridBounce";

/**
 * Proof of concept: light straight from the sky, worked out once for a plan rather than each frame.
 *
 * The sky is a huge, soft light, so each point in a room is lit by all the sky it can see through the windows. That is
 * found for points on a grid through the plan: the plan is drawn from many directions over the sky and the ground,
 * as depth pictures like shadow maps, and each point adds up the directions it can see. It does so for each of the six
 * directions a surface can face (an "ambient cube"), and a surface blends those of the point just in front of it,
 * by its normal.
 *
 * Values are a fraction of the sky's illuminance on open level ground, so the time of day only scales them.
 *
 * Once the sky light is in, the same grid works out light bounced off the plan's surfaces (see gridBounce).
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

export const createSkyBake = () => {
  const gridBounce = createGridBounce();
  // The bounce light's colour times its illuminance, before making up for directions not yet worked out
  const bounceSky = new THREE.Color(0, 0, 0);
  const bounceSun = new THREE.Color(0, 0, 0);
  const showBounce = () => {
    const scales = gridBounce.scales();
    gridBounce.uniforms.bounceSkyLight.value.copy(bounceSky).multiplyScalar(scales.sky);
    gridBounce.uniforms.bounceSunLight.value.copy(bounceSun).multiplyScalar(scales.sun);
  };
  const uniforms = {
    ...gridBounce.uniforms,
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
uniform float skyScale;
uniform highp sampler3D bounceSkyGrid;
uniform highp sampler3D bounceSunGrid;
uniform vec3 bounceSkyLight;
uniform vec3 bounceSunLight;`,
    irradiance: `
  if ((skyLight != vec3(0.0) && skyScale > 0.0) || bounceSkyLight != vec3(0.0) || bounceSunLight != vec3(0.0) ||
      bounceRoomLight > 0.0) {
    // The textures go across x and z, and up through y
    vec3 skyUv = ((bounceProbe - skyGridMin) * skyGridScale).xzy;
    vec3 skyPositive = vec3(skyOpen[0], skyOpen[2], skyOpen[4]);
    vec3 skyNegative = vec3(skyOpen[1], skyOpen[3], skyOpen[5]);
    // Bounce light in spherical harmonics: from all directions, and which way more comes from
    vec4 bounceFromSky = vec4(0.0);
    vec4 bounceFromSun = vec4(0.0);
    if (skyCell > 0.0 && all(greaterThanEqual(skyUv, vec3(0.0))) && all(lessThanEqual(skyUv, vec3(1.0)))) {
      // Blends the nearest points, like the texture's own filtering, but only those in the same room as the surface,
      // so that light from past a nearby wall, floor or ceiling doesn't leak in. Those in the next room count as much
      // as the way to it is open, so that the light changes smoothly through an opening.
      vec3 skyAt = (bounceProbe - skyGridMin) / skyCell - 0.5;
      ivec3 skyBase = ivec3(floor(skyAt));
      vec3 skyFraction = skyAt - vec3(skyBase);
      float skyOpenWay = bounceOpenAt(bounceProbe);
      vec4 a = vec4(0.0);
      vec4 b = vec4(0.0);
      float roomLight = 0.0;
      float skyWeight = 0.0;
      for (int corner = 0; corner < 8; corner++) {
        ivec3 offset = ivec3(corner & 1, (corner >> 1) & 1, (corner >> 2) & 1);
        ivec3 point = clamp(skyBase + offset, ivec3(0), ivec3(skySize) - 1);
        vec3 share = mix(1.0 - skyFraction, skyFraction, vec3(offset));
        int pointRoom = bounceRoomAt(skyGridMin + (vec3(point) + 0.5) * skyCell);
        float weight = share.x * share.y * share.z * (pointRoom == bounceRoom ? 1.0 : skyOpenWay);
        if (weight <= 0.0) continue;
        a += texelFetch(skyA, point.xzy, 0) * weight;
        b += texelFetch(skyB, point.xzy, 0) * weight;
        bounceFromSky += texelFetch(bounceSkyGrid, point.xzy, 0) * weight;
        bounceFromSun += texelFetch(bounceSunGrid, point.xzy, 0) * weight;
        roomLight += texelFetch(bounceInfo, ivec2(pointRoom, 0), 0).r * weight;
        skyWeight += weight;
      }
      if (skyWeight > 0.001) {
        a *= skyScale / skyWeight;
        b *= skyScale / skyWeight;
        bounceFromSky /= skyWeight;
        bounceFromSun /= skyWeight;
        bounceRoomLight = roomLight / skyWeight;
      } else {
        a = texture(skyA, skyUv) * skyScale;
        b = texture(skyB, skyUv) * skyScale;
        bounceFromSky = texture(bounceSkyGrid, skyUv);
        bounceFromSun = texture(bounceSunGrid, skyUv);
      }
      skyPositive = vec3(a.r, a.b, b.g);
      skyNegative = vec3(a.g, b.r, b.b);
    }
    vec3 skyShare = bounceNormal * bounceNormal;
    vec3 skyFacing = mix(skyNegative, skyPositive, step(0.0, bounceNormal));
    irradiance += skyLight * dot(skyShare, skyFacing);
    irradiance += bounceSkyLight * max(0.0, bounceFromSky.a / 4.0 + dot(bounceFromSky.rgb, bounceNormal) / 2.0);
    irradiance += bounceSunLight * max(0.0, bounceFromSun.a / 4.0 + dot(bounceFromSun.rgb, bounceNormal) / 2.0);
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
    grid: Grid;
    rooms: Record<string, THREE.IUniform>;
    groundY: number;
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

  // How long the sky took, once it is worked out, while its bounce is
  let skyMilliseconds = 0;
  let bounceStarted = 0;
  // How long the first bounce light took in all, once it is in
  let bounceMilliseconds = 0;
  let bouncing = false;

  const dispose = () => {
    endJob();
    gridBounce.dispose();
    bouncing = false;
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

  return {
    light,
    /**
     * Starts working out the sky light for the plan's geometry, which is in the scene, and then its bounce light.
     * `rooms` are the uniforms for finding the room at a point, and `groundY` the ground's height.
     */
    start(
      renderer: THREE.WebGLRenderer,
      geometry: THREE.Object3D,
      rooms: Record<string, THREE.IUniform>,
      groundY: number,
    ) {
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
      targets = [0, 1].map(() => {
        const target = new THREE.WebGL3DRenderTarget(size.x, size.z, size.y, {
          type: THREE.HalfFloatType,
          format: THREE.RGBAFormat,
          depthBuffer: false,
        });
        target.texture.minFilter = THREE.LinearFilter;
        target.texture.magFilter = THREE.LinearFilter;
        return target;
      });
      drawing(renderer, () => {
        for (const target of targets)
          for (let layer = 0; layer < size.y; layer++) {
            renderer.setRenderTarget(target, layer);
            renderer.clear(true, false, false);
          }
      });
      uniforms.skyA.value = targets[0].texture as THREE.Data3DTexture;
      uniforms.skyB.value = targets[1].texture as THREE.Data3DTexture;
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
        grid: { min: box.min.clone(), size: size.clone(), cell },
        rooms,
        groundY,
      };
    },
    /** Sets where the sun is, which points towards it, or undefined below the horizon. */
    setSun: (direction: THREE.Vector3 | undefined) => gridBounce.setSun(direction),
    /** Sets the bounce light's colours times their illuminance in lux, from the sky and the sun. */
    setBounceLight(sky: THREE.Color, sun: THREE.Color) {
      bounceSky.copy(sky);
      bounceSun.copy(sun);
      showBounce();
    },
    /**
     * Works out more of the sky light and then its bounce, for about `budget` milliseconds. Returns how much of each is
     * done, from 0 to 1, and once each is, how long it took in all, in milliseconds, or undefined if there is nothing
     * to do.
     */
    step(renderer: THREE.WebGLRenderer, budget: number) {
      if (!job) {
        if (!bouncing) return undefined;
        const until = performance.now() + budget;
        let bounce: number | undefined;
        drawing(renderer, () => (bounce = gridBounce.step(renderer, until)));
        showBounce();
        if (bounce === undefined) return undefined;
        if (bounce === 1 && bounceMilliseconds === 0) bounceMilliseconds = performance.now() - bounceStarted;
        return { done: 1, milliseconds: skyMilliseconds, bounce, bounceMilliseconds };
      }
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
      if (current.done < DIRECTIONS)
        return { done: current.done / DIRECTIONS, milliseconds: 0, bounce: 0, bounceMilliseconds: 0 };
      skyMilliseconds = performance.now() - current.started;
      const { grid, rooms, groundY } = current;
      endJob();
      // Its light is in the grid's textures, which the bounce reads
      drawing(renderer, () =>
        gridBounce.start(
          renderer,
          geometry,
          grid,
          { skyA: targets[0].texture, skyB: targets[1].texture },
          rooms,
          groundY,
        ),
      );
      bouncing = true;
      bounceStarted = performance.now();
      bounceMilliseconds = 0;
      return { done: 1, milliseconds: skyMilliseconds, bounce: 0, bounceMilliseconds: 0 };
    },
    dispose,
  };
};
