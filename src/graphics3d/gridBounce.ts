import * as THREE from "three";
import { ROOM_AT_GLSL } from "./bounce";

/**
 * Proof of concept: light that has bounced off the plan's surfaces, worked out on the same grid of points as the sky
 * light.
 *
 * The plan is first made into blocks the size of the grid's cells (voxels), each either empty or holding a surface and
 * how much light it reflects. Each point in a room then looks out in many directions, stepping through the blocks to
 * the first surface it meets. That surface is lit by the sky, which the grid already holds, or by the sun, if a second
 * walk through the blocks towards the sun gets out. What it reflects back is the point's first bounce. Doing it again,
 * with surfaces lit by the first bounce, gives the second.
 *
 * Each point holds its bounce light as four numbers: the light from all directions, and which way more of it comes
 * from (spherical harmonics of the first order). A surface facing a direction gets, in lux, a quarter of the first
 * plus half the second along its normal. The sky's bounce is a fraction of the sky's illuminance on open level ground,
 * and the sun's of the sun's on a surface facing it, so the time of day only scales the sky's, and the sun's is worked
 * out again when the sun moves.
 */

/** A grid of points, `size` across x, up y and across z, `cell` metres apart, with the first cell's corner at `min`. */
export type Grid = { min: THREE.Vector3; size: THREE.Vector3; cell: number };

// The number of directions each point looks in, in batches drawn at once
const DIRECTIONS = 1024;
const BATCH = 8;
// The farthest, in cells, that a point looks, and that a surface looks for the sun
const MAX_STEPS = 64;
const SUN_STEPS = 128;
const GROUND_REFLECTANCE = 0.2;
// The sun's bounce is worked out again once the sun has moved this far, in radians
const SUN_MOVED = 0.005;

/** Directions spread evenly over the sphere. */
const sphereDirections = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / count;
    const radius = Math.sqrt(1 - y * y);
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  });

/** The index of a cell in a grid's textures, which go across x and z, and up through y. */
const cellIndex = (grid: Grid, x: number, y: number, z: number) => x + grid.size.x * (z + grid.size.z * y);

/**
 * The plan's surfaces as blocks the size of the grid's cells: for each cell, by `cellIndex`, 0 if it is empty, or how
 * much light its surfaces reflect, from 1 to 255. Only meshes that cast shadows count, so not glass.
 */
export const voxelize = (geometry: THREE.Object3D, grid: Grid) => {
  const count = grid.size.x * grid.size.y * grid.size.z;
  const reflectance = new Float32Array(count);
  const samples = new Uint16Array(count);
  const spacing = grid.cell / 2;
  const [a, b, c, point] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const mark = (albedo: number) => {
    const x = Math.floor((point.x - grid.min.x) / grid.cell);
    const y = Math.floor((point.y - grid.min.y) / grid.cell);
    const z = Math.floor((point.z - grid.min.z) / grid.cell);
    if (x < 0 || y < 0 || z < 0 || x >= grid.size.x || y >= grid.size.y || z >= grid.size.z) return;
    const index = cellIndex(grid, x, y, z);
    reflectance[index] += albedo;
    samples[index] = Math.min(samples[index] + 1, 65535);
  };
  geometry.updateWorldMatrix(true, true);
  geometry.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.visible || !object.castShadow) return;
    const position = object.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!position) return;
    const index = object.geometry.getIndex();
    const vertexCount = index ? index.count : position.count;
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    const groups = Array.isArray(object.material)
      ? object.geometry.groups
      : [{ start: 0, count: vertexCount, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex ?? 0] as THREE.Material & { color?: THREE.Color };
      if (!material || material.transparent) continue;
      const colour = material.color ?? new THREE.Color(0.5, 0.5, 0.5);
      const albedo = THREE.MathUtils.clamp(0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b, 0.02, 0.95);
      const end = Math.min(group.start + group.count, vertexCount);
      for (let corner = group.start; corner + 2 < end; corner += 3) {
        [a, b, c].forEach((vertex, offset) =>
          vertex.fromBufferAttribute(position, index ? index.getX(corner + offset) : corner + offset),
        );
        a.applyMatrix4(object.matrixWorld);
        b.applyMatrix4(object.matrixWorld);
        c.applyMatrix4(object.matrixWorld);
        ab.subVectors(b, a);
        ac.subVectors(c, a);
        const steps = Math.max(1, Math.ceil(Math.max(ab.length(), ac.length(), b.distanceTo(c)) / spacing));
        for (let i = 0; i <= steps; i++)
          for (let j = 0; i + j <= steps; j++) {
            point
              .copy(a)
              .addScaledVector(ab, i / steps)
              .addScaledVector(ac, j / steps);
            mark(albedo);
          }
      }
    }
  });
  const cells = new Uint8Array(count);
  for (let index = 0; index < count; index++)
    if (samples[index] > 0) cells[index] = Math.max(1, Math.round((reflectance[index] / samples[index]) * 255));
  return cells;
};

const quadVertexShader = `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Copies one layer of a grid's texture
const copyFragmentShader = `
uniform highp sampler3D source;
uniform float layer;
void main() {
  gl_FragColor = texelFetch(source, ivec3(ivec2(gl_FragCoord.xy), int(layer)), 0);
}`;

// Adds a batch of directions' bounce light for one layer of points
const gatherFragmentShader = `
${ROOM_AT_GLSL}
uniform highp sampler3D cells;
uniform vec3 gridMin;
uniform float cell;
uniform vec3 size;
uniform float layer;
uniform float groundY;
// What lights the surfaces that points see: 0 the sky, from its ambient cubes; 1 an earlier bounce; 2 the sun
uniform int source;
uniform highp sampler3D skyA;
uniform highp sampler3D skyB;
uniform highp sampler3D previous;
uniform vec3 sunDirection;
uniform vec3 directions[${BATCH}];
uniform float weight;

uint hash(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float reflectanceAt(ivec3 voxel) {
  return texelFetch(cells, voxel.xzy, 0).r;
}

bool inGrid(ivec3 voxel) {
  return all(greaterThanEqual(voxel, ivec3(0))) && all(lessThan(voxel, ivec3(size)));
}

// Steps from a point through the cells along a direction. Returns 1 at a surface, with the cell it is in, the empty
// cell before it, and the surface's normal; 2 at the ground, with where on it; or 0 out of the grid or too far.
int walk(vec3 origin, vec3 direction, int steps, out ivec3 hit, out ivec3 before, out vec3 normal, out vec3 point) {
  vec3 start = (origin - gridMin) / cell;
  ivec3 voxel = ivec3(floor(start));
  ivec3 stepping = ivec3(sign(direction));
  vec3 safe = mix(direction, vec3(1e-6), lessThan(abs(direction), vec3(1e-6)));
  vec3 delta = abs(1.0 / safe);
  vec3 next = (vec3(voxel) + max(vec3(stepping), 0.0) - start) / safe;
  before = voxel;
  hit = voxel;
  normal = vec3(0.0);
  point = origin;
  // How far, in cells, to the ground
  float ground = direction.y < 0.0 ? (groundY - origin.y) / (direction.y * cell) : 1e9;
  for (int i = 0; i < steps; i++) {
    float travelled;
    if (next.x < next.y && next.x < next.z) {
      travelled = next.x;
      voxel.x += stepping.x;
      next.x += delta.x;
      normal = vec3(-float(stepping.x), 0.0, 0.0);
    } else if (next.y < next.z) {
      travelled = next.y;
      voxel.y += stepping.y;
      next.y += delta.y;
      normal = vec3(0.0, -float(stepping.y), 0.0);
    } else {
      travelled = next.z;
      voxel.z += stepping.z;
      next.z += delta.z;
      normal = vec3(0.0, 0.0, -float(stepping.z));
    }
    if (travelled > ground) {
      point = origin + direction * ground * cell;
      normal = vec3(0.0, 1.0, 0.0);
      return 2;
    }
    if (!inGrid(voxel)) return 0;
    if (reflectanceAt(voxel) > 0.0) {
      hit = voxel;
      return 1;
    }
    before = voxel;
  }
  return 0;
}

// Whether the sun reaches a point
float sunlit(vec3 origin) {
  ivec3 hit;
  ivec3 before;
  vec3 normal;
  vec3 point;
  return walk(origin, sunDirection, ${SUN_STEPS}, hit, before, normal, point) == 1 ? 0.0 : 1.0;
}

vec3 centre(ivec3 voxel) {
  return gridMin + (vec3(voxel) + 0.5) * cell;
}

// The light falling on a surface facing along normal, just in front of it in an empty cell
float lightOn(ivec3 voxel, vec3 normal) {
  if (source == 0) {
    vec4 a = texelFetch(skyA, voxel.xzy, 0);
    vec4 b = texelFetch(skyB, voxel.xzy, 0);
    vec3 positive = vec3(a.r, a.b, b.g);
    vec3 negative = vec3(a.g, b.r, b.b);
    return dot(normal * normal, mix(negative, positive, step(0.0, normal)));
  }
  if (source == 1) {
    vec4 earlier = texelFetch(previous, voxel.xzy, 0);
    return max(0.0, earlier.a / 4.0 + dot(earlier.rgb, normal) / 2.0);
  }
  float facing = dot(normal, sunDirection);
  return facing > 0.0 ? facing * sunlit(centre(voxel)) : 0.0;
}

void main() {
  ivec3 voxel = ivec3(int(gl_FragCoord.x), int(layer), int(gl_FragCoord.y));
  vec3 origin = centre(voxel);
  // Only points in rooms light anything
  if (bounceRoomAt(origin) == 0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  // Each point turns the directions its own way, so that their pattern shows as fine noise rather than bands
  uint seed = hash(uint(voxel.x) + hash(uint(voxel.y) + hash(uint(voxel.z))));
  vec3 u = vec3(float(seed & 1023u), float((seed >> 10) & 1023u), float((seed >> 20) & 1023u)) / 1024.0;
  vec4 turn = vec4(sqrt(1.0 - u.x) * sin(6.2831853 * u.y), sqrt(1.0 - u.x) * cos(6.2831853 * u.y),
    sqrt(u.x) * sin(6.2831853 * u.z), sqrt(u.x) * cos(6.2831853 * u.z));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < ${BATCH}; i++) {
    vec3 direction = directions[i];
    direction += 2.0 * cross(turn.xyz, cross(turn.xyz, direction) + turn.w * direction);
    ivec3 hit;
    ivec3 before;
    vec3 normal;
    vec3 point;
    int met = walk(origin, direction, ${MAX_STEPS}, hit, before, normal, point);
    float reflected = 0.0;
    if (met == 1) reflected = reflectanceAt(hit) / 3.14159265 * lightOn(before, normal);
    // The sky's light on the ground outside is already in the sky light, but not the sun's
    else if (met == 2 && source == 2)
      reflected = ${GROUND_REFLECTANCE.toFixed(2)} / 3.14159265 * max(0.0, sunDirection.y) * sunlit(point + vec3(0.0, 0.05, 0.0));
    sum += vec4(direction, 1.0) * reflected * weight;
  }
  gl_FragColor = sum;
}`;

type Source = "sky" | "previous" | "sun";
// A pass over the whole grid: gathering a bounce into `target` from `source`, or copying `from` into it. A bounce
// gathered from an earlier one reads it from `from`.
type Pass = { target: THREE.WebGL3DRenderTarget; source?: Source; from?: THREE.WebGL3DRenderTarget; done: number };
type Job = {
  first: THREE.WebGL3DRenderTarget;
  second: THREE.WebGL3DRenderTarget;
  passes: Pass[];
  done: number;
  total: number;
};

/**
 * Works out the grid's bounce light, a little at a time. `uniforms` are those that shaders use to light surfaces with
 * it, which `start` and `step` keep up to date.
 */
export const createGridBounce = () => {
  const uniforms = {
    bounceSkyGrid: { value: null as THREE.Data3DTexture | null },
    bounceSunGrid: { value: null as THREE.Data3DTexture | null },
    // Scales each to lux, with its colour, or zero to leave it out
    bounceSkyLight: { value: new THREE.Color(0, 0, 0) },
    bounceSunLight: { value: new THREE.Color(0, 0, 0) },
  };
  // Scales that make up for directions not yet worked out, which the lights are multiplied by
  let skyScale = 0;
  let sunScale = 0;
  let grid: Grid | undefined;
  let cells: THREE.Data3DTexture | undefined;
  let skyTargets: THREE.WebGL3DRenderTarget[] = [];
  let sunTargets: THREE.WebGL3DRenderTarget[] = [];
  let skyJob: Job | undefined;
  let sunJob: Job | undefined;
  let sunShown: THREE.WebGL3DRenderTarget | undefined;
  let sunFor: THREE.Vector3 | undefined;
  let wantedSun: THREE.Vector3 | undefined;
  const directions = sphereDirections(DIRECTIONS);
  const quadCamera = new THREE.OrthographicCamera();
  const gather = new THREE.ShaderMaterial({
    vertexShader: quadVertexShader,
    fragmentShader: gatherFragmentShader,
    uniforms: {
      cells: { value: null },
      gridMin: { value: new THREE.Vector3() },
      cell: { value: 1 },
      size: { value: new THREE.Vector3() },
      layer: { value: 0 },
      groundY: { value: 0 },
      source: { value: 0 },
      skyA: { value: null },
      skyB: { value: null },
      previous: { value: null },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) },
      directions: { value: directions.slice(0, BATCH) },
      weight: { value: (4 * Math.PI) / DIRECTIONS },
    },
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    depthTest: false,
    depthWrite: false,
  });
  const copy = new THREE.ShaderMaterial({
    vertexShader: quadVertexShader,
    fragmentShader: copyFragmentShader,
    uniforms: { source: { value: null }, layer: { value: 0 } },
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), gather);
  quad.frustumCulled = false;
  const batches = DIRECTIONS / BATCH;

  const makeTarget = (size: THREE.Vector3) => {
    const target = new THREE.WebGL3DRenderTarget(size.x, size.z, size.y, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
    });
    target.texture.minFilter = THREE.LinearFilter;
    target.texture.magFilter = THREE.LinearFilter;
    return target;
  };

  const clear = (renderer: THREE.WebGLRenderer, target: THREE.WebGL3DRenderTarget) => {
    for (let layer = 0; layer < target.depth; layer++) {
      renderer.setRenderTarget(target, layer);
      renderer.clear(true, false, false);
    }
  };

  // Gathers one bounce into a target, copies it into a second, and gathers the next bounce into that from the first
  const twoBounces = (source: Source, first: THREE.WebGL3DRenderTarget, second: THREE.WebGL3DRenderTarget): Job => {
    const layers = grid?.size.y ?? 0;
    return {
      first,
      second,
      passes: [
        { target: first, source, done: 0 },
        { target: second, from: first, done: 0 },
        { target: second, source: "previous", from: first, done: 0 },
      ],
      total: layers * (batches * 2 + 1),
      done: 0,
    };
  };
  // Draws in the first pass, after which the first bounce is all in
  const firstDraws = () => (grid?.size.y ?? 0) * batches;

  /** Does a job's draws until the time is up. Returns whether it is finished. */
  const run = (renderer: THREE.WebGLRenderer, job: Job, until: number) => {
    const size = grid!.size;
    while (job.passes.length > 0) {
      const pass = job.passes[0];
      const copying = !pass.source;
      const draws = copying ? size.y : size.y * batches;
      while (pass.done < draws) {
        if (performance.now() > until) return false;
        const layer = pass.done % size.y;
        if (copying) {
          quad.material = copy;
          copy.uniforms.source.value = pass.from?.texture ?? null;
          copy.uniforms.layer.value = layer;
        } else {
          quad.material = gather;
          const batch = Math.floor(pass.done / size.y);
          // Every so many directions, so that each batch is spread over the sphere
          gather.uniforms.directions.value = Array.from(
            { length: BATCH },
            (_, index) => directions[index * batches + batch],
          );
          gather.uniforms.layer.value = layer;
          gather.uniforms.source.value = pass.source === "sky" ? 0 : pass.source === "previous" ? 1 : 2;
          gather.uniforms.previous.value = pass.from?.texture ?? null;
        }
        renderer.setRenderTarget(pass.target, layer);
        renderer.render(quad, quadCamera);
        pass.done++;
        job.done++;
      }
      job.passes.shift();
    }
    return true;
  };

  const startSun = (renderer: THREE.WebGLRenderer, direction: THREE.Vector3) => {
    sunFor = direction.clone();
    gather.uniforms.sunDirection.value.copy(direction);
    // Two of the three targets, keeping the one shown until these are ready
    const [first, second] = sunTargets.filter((target) => target !== sunShown);
    clear(renderer, first);
    clear(renderer, second);
    sunJob = twoBounces("sun", first, second);
  };

  const dispose = () => {
    [...skyTargets, ...sunTargets].forEach((target) => target.dispose());
    skyTargets = [];
    sunTargets = [];
    cells?.dispose();
    cells = undefined;
    grid = undefined;
    skyJob = undefined;
    sunJob = undefined;
    sunShown = undefined;
    sunFor = undefined;
    skyScale = 0;
    sunScale = 0;
    uniforms.bounceSkyGrid.value = null;
    uniforms.bounceSunGrid.value = null;
  };

  return {
    uniforms,
    /**
     * Starts working out bounce light on a grid, once its sky light is worked out, in `skyA` and `skyB`. `rooms` are
     * the uniforms for finding the room at a point.
     */
    start(
      renderer: THREE.WebGLRenderer,
      geometry: THREE.Object3D,
      nextGrid: Grid,
      sky: { skyA: THREE.Texture; skyB: THREE.Texture },
      rooms: Record<string, THREE.IUniform>,
      groundY: number,
    ) {
      dispose();
      grid = { min: nextGrid.min.clone(), size: nextGrid.size.clone(), cell: nextGrid.cell };
      cells = new THREE.Data3DTexture(voxelize(geometry, grid), grid.size.x, grid.size.z, grid.size.y);
      cells.format = THREE.RedFormat;
      cells.type = THREE.UnsignedByteType;
      cells.unpackAlignment = 1;
      cells.needsUpdate = true;
      Object.assign(gather.uniforms, rooms);
      gather.uniforms.cells.value = cells;
      gather.uniforms.gridMin.value.copy(grid.min);
      gather.uniforms.cell.value = grid.cell;
      gather.uniforms.size.value.copy(grid.size);
      gather.uniforms.groundY.value = groundY;
      gather.uniforms.skyA.value = sky.skyA;
      gather.uniforms.skyB.value = sky.skyB;
      skyTargets = [0, 1].map(() => makeTarget(grid!.size));
      sunTargets = [0, 1, 2].map(() => makeTarget(grid!.size));
      const previousTarget = renderer.getRenderTarget();
      skyTargets.forEach((target) => clear(renderer, target));
      renderer.setRenderTarget(previousTarget);
      const [first, second] = skyTargets;
      uniforms.bounceSkyGrid.value = first.texture as THREE.Data3DTexture;
      skyJob = twoBounces("sky", first, second);
    },
    /** Sets where the sun is, which points towards it, or undefined below the horizon. */
    setSun(direction: THREE.Vector3 | undefined) {
      wantedSun = direction?.clone();
    },
    /**
     * Works out more, until `until` from `performance.now()`. The renderer's state must be saved and restored around
     * it. Returns how much is done, from 0 to 1, or undefined if there is nothing to do.
     */
    step(renderer: THREE.WebGLRenderer, until: number) {
      if (!grid) return undefined;
      if (skyJob) {
        const job = skyJob;
        const finished = run(renderer, job, until);
        // Until the first bounce is in, the light so far stands for all of it
        uniforms.bounceSkyGrid.value = (finished ? job.second : job.first).texture as THREE.Data3DTexture;
        skyScale = job.done > 0 ? firstDraws() / Math.min(job.done, firstDraws()) : 0;
        if (!finished) return job.done / job.total;
        skyJob = undefined;
      }
      if (wantedSun && (!sunFor || wantedSun.angleTo(sunFor) > SUN_MOVED)) startSun(renderer, wantedSun);
      if (!sunJob) return undefined;
      const job = sunJob;
      const finished = run(renderer, job, until);
      // Shows the first bounce once it is all in, or as it comes in if there is nothing else to show yet
      if (finished) sunShown = job.second;
      else if (job.done >= firstDraws() || !sunShown) sunShown = job.first;
      uniforms.bounceSunGrid.value = sunShown.texture as THREE.Data3DTexture;
      sunScale = sunShown === job.first ? firstDraws() / Math.max(1, Math.min(job.done, firstDraws())) : 1;
      if (!finished) return job.done / job.total;
      sunJob = undefined;
      return 1;
    },
    /** Scales for the sky's and the sun's bounce light, which make up for directions not yet worked out. */
    scales: () => ({ sky: skyScale, sun: sunScale }),
    dispose() {
      dispose();
      gather.dispose();
      copy.dispose();
      quad.geometry.dispose();
    },
  };
};
