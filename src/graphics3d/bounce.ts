import * as THREE from "three";
import { pointInPolygon } from "../model/geom/roomPolygon";

/**
 * Proof of concept: light that has bounced around a room, estimated for each room as a whole.
 *
 * Daylight comes in through a room's glass and room lights add their own. Surfaces reflect about half of what reaches
 * them, again and again, so the light that is reflected at least once spreads fairly evenly over the room: about the
 * light that comes in, times the reflectance of what it first falls on, over one minus the room's reflectance, over
 * the area of the room's surfaces (the split-flux method of lighting design). It lights each surface from all directions, without shadows.
 */

/** A room for bounce light: its outline in plan, and its floor and ceiling heights, in metres. */
export type BounceRoom = { polygon: { x: number; y: number }[]; floor: number; ceiling: number; lumens: number };

/** A pane of glass between a room and outside. Its normal points outwards. */
export type Pane = {
  room: number;
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  area: number;
  samples: THREE.Vector3[];
};

// The fraction of light that room surfaces reflect, the floor, the ground outside, and that gets through glass and its dirt
const ROOM_REFLECTANCE = 0.5;
// Daylight mostly falls on the floor first, which is often darker than the walls and ceiling
const FLOOR_REFLECTANCE = 0.3;
const GROUND_REFLECTANCE = 0.2;
const GLASS_TRANSMISSION = 0.8;
// Each room's light is looked up this far in front of a surface, so that a wall's face gets the room it faces
const PROBE_METRES = 0.15;
const CELL_METRES = 0.05;
const MAX_CELLS = 1024;
const MAX_ROOMS = 255;
const MAX_LEVELS = 8;

const roomArea = ({ polygon, floor, ceiling }: BounceRoom) => {
  let area = 0;
  let perimeter = 0;
  polygon.forEach((point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    area += point.x * next.y - next.x * point.y;
    perimeter += Math.hypot(next.x - point.x, next.y - point.y);
  });
  // Floor, ceiling and walls
  return Math.abs(area) + perimeter * (ceiling - floor);
};

const roomAt = (rooms: BounceRoom[], point: THREE.Vector3) =>
  rooms.findIndex(
    ({ polygon, floor, ceiling }) =>
      point.y > floor && point.y < ceiling && pointInPolygon({ x: point.x, y: point.z }, polygon),
  );

/** The panes of glass between a room and outside, from the glass in the plan's geometry. */
export const findPanes = (geometry: THREE.Object3D, rooms: BounceRoom[]): Pane[] => {
  geometry.updateMatrixWorld(true);
  const panes: Pane[] = [];
  geometry.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material) || !object.material.userData.glass) return;
    const mesh = object as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    const scale = new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld);
    size.multiply(scale);
    // The glass is thinnest across its pane
    const axis = size.x <= size.y && size.x <= size.z ? 0 : size.y <= size.z ? 1 : 2;
    const local = new THREE.Vector3().setComponent(axis, 1);
    const normal = local.transformDirection(mesh.matrixWorld);
    const [u, v] = [0, 1, 2].filter((index) => index !== axis);
    const area = size.getComponent(u) * size.getComponent(v);
    const centre = box.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
    const front = roomAt(rooms, centre.clone().addScaledVector(normal, 0.3));
    const back = roomAt(rooms, centre.clone().addScaledVector(normal, -0.3));
    // Glass between two rooms, or outside both, passes no daylight in
    if (front < 0 === back < 0) return;
    // Points over the pane, for how much of it the sun reaches
    const samples = [
      [0.5, 0.5],
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
      [0.8, 0.8],
    ].map(([a, b]) => {
      const point = box.getCenter(new THREE.Vector3());
      point.setComponent(u, box.min.getComponent(u) + (box.max.getComponent(u) - box.min.getComponent(u)) * a);
      point.setComponent(v, box.min.getComponent(v) + (box.max.getComponent(v) - box.min.getComponent(v)) * b);
      return point.applyMatrix4(mesh.matrixWorld);
    });
    panes.push({ room: front < 0 ? back : front, centre, normal: front < 0 ? normal : normal.negate(), area, samples });
  });
  return panes;
};

/**
 * More light that shaders add to each surface from where it is: uniforms, their GLSL declarations, and GLSL that adds
 * to `irradiance` given `bounceNormal`, the surface's normal in world space, `bounceProbe`, a point in front of it, and
 * `bounceRoom`, the room that point is in. Declarations can use `bounceRoomAt(point)`, the room at a point: an index
 * from 1, or 0 for none.
 */
export type ExtraLight = { uniforms: Record<string, THREE.IUniform>; declarations: string; irradiance: string };

/**
 * A map of which room is where on each level, which shaders look up to light each surface with its room's bounce
 * light, and the uniforms that hold each room's.
 */
export const createBounce = (extra?: ExtraLight) => {
  const uniforms = {
    bounceRooms: { value: null as THREE.DataArrayTexture | null },
    // Minimum x and z of the map, and one over its size, in metres
    bounceGrid: { value: new THREE.Vector4() },
    bounceFloors: { value: new Float32Array(MAX_LEVELS).fill(1e6) },
    // Each room's bounce light in lux, its floor and ceiling heights, and how much brighter it is shown, by its index
    // from 1
    bounceInfo: {
      value: (() => {
        const texture = new THREE.DataTexture(
          new Float32Array((MAX_ROOMS + 1) * 4),
          MAX_ROOMS + 1,
          1,
          THREE.RGBAFormat,
          THREE.FloatType,
        );
        texture.needsUpdate = true;
        return texture;
      })(),
    },
  };
  const info = uniforms.bounceInfo.value.image.data as Float32Array;
  let rooms: BounceRoom[] = [];
  let panes: Pane[] = [];
  let areas: number[] = [];
  let occluders: THREE.Object3D[] = [];
  const raycaster = new THREE.Raycaster();
  // How much of each pane the sun reaches, by the sun's direction, as finding it is slow enough to stutter the time
  // slider on a phone
  const sunlit = new Map<string, number[]>();

  const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms, extra?.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBounceWorld;")
      .replace(
        "#include <fog_vertex>",
        "#include <fog_vertex>\nvBounceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vBounceWorld;
uniform highp sampler2DArray bounceRooms;
uniform vec4 bounceGrid;
uniform float bounceFloors[${MAX_LEVELS}];
uniform highp sampler2D bounceInfo;
int bounceRoomAt(vec3 point) {
  int level = -1;
  for (int i = 0; i < ${MAX_LEVELS}; i++) if (point.y > bounceFloors[i]) level = i;
  if (level < 0) return 0;
  vec2 uv = (point.xz - bounceGrid.xy) * bounceGrid.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return 0;
  int room = int(texture(bounceRooms, vec3(uv, float(level))).r * 255.0 + 0.5);
  // Above the room's ceiling is outside it
  return room > 0 && point.y > texelFetch(bounceInfo, ivec2(room, 0), 0).b ? 0 : room;
}
float bounceLift = 1.0;
${extra?.declarations ?? ""}`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `{
  vec3 bounceNormal = inverseTransformDirection(normal, viewMatrix);
  vec3 bounceProbe = vBounceWorld + bounceNormal * ${PROBE_METRES.toFixed(2)};
  int bounceRoom = bounceRoomAt(bounceProbe);
  vec4 bounceRoomInfo = texelFetch(bounceInfo, ivec2(bounceRoom, 0), 0);
  irradiance += vec3(bounceRoomInfo.r);
  bounceLift = max(1.0, bounceRoomInfo.a);
  ${extra?.irradiance ?? ""}
}
#include <lights_fragment_end>`,
      )
      .replace("#include <opaque_fragment>", "outgoingLight *= bounceLift;\n#include <opaque_fragment>");
  };

  /** Has a material add its room's bounce light, if it is lit. */
  const apply = (material: THREE.Material) => {
    if (material.userData.bounce) return;
    material.userData.bounce = true;
    material.onBeforeCompile = patch;
    material.customProgramCacheKey = () => "bounce";
    material.needsUpdate = true;
  };

  return {
    uniforms,
    apply,
    /** Sets the rooms and the plan's geometry, which is in the scene. */
    setPlan(nextRooms: BounceRoom[], geometry: THREE.Object3D) {
      rooms = nextRooms.slice(0, MAX_ROOMS);
      areas = rooms.map(roomArea);
      panes = findPanes(geometry, rooms);
      occluders = [];
      sunlit.clear();
      geometry.traverse((object) => {
        if (object instanceof THREE.Mesh && object.castShadow) occluders.push(object);
      });
      const floors = [...new Set(rooms.map(({ floor }) => floor))].sort((a, b) => a - b).slice(0, MAX_LEVELS);
      uniforms.bounceFloors.value.fill(1e6);
      info.fill(0);
      rooms.forEach(({ floor, ceiling }, index) => {
        info[(index + 1) * 4 + 1] = floor;
        info[(index + 1) * 4 + 2] = ceiling;
      });
      uniforms.bounceInfo.value.needsUpdate = true;
      floors.forEach((floor, index) => (uniforms.bounceFloors.value[index] = floor - 0.05));
      const min = new THREE.Vector2(Infinity, Infinity);
      const max = new THREE.Vector2(-Infinity, -Infinity);
      for (const { polygon } of rooms)
        for (const { x, y } of polygon) {
          min.min(new THREE.Vector2(x, y));
          max.max(new THREE.Vector2(x, y));
        }
      if (rooms.length === 0) {
        min.set(0, 0);
        max.set(1, 1);
      }
      min.subScalar(0.5);
      max.addScalar(0.5);
      const cell = Math.max(CELL_METRES, (max.x - min.x) / MAX_CELLS, (max.y - min.y) / MAX_CELLS);
      const width = Math.ceil((max.x - min.x) / cell);
      const height = Math.ceil((max.y - min.y) / cell);
      const data = new Uint8Array(width * height * Math.max(1, floors.length));
      rooms.forEach(({ polygon, floor }, index) => {
        const layer = floors.indexOf(floor);
        if (layer < 0) return;
        const xs = polygon.map(({ x }) => x);
        const ys = polygon.map(({ y }) => y);
        const fromI = Math.max(0, Math.floor((Math.min(...xs) - min.x) / cell));
        const toI = Math.min(width - 1, Math.ceil((Math.max(...xs) - min.x) / cell));
        const fromJ = Math.max(0, Math.floor((Math.min(...ys) - min.y) / cell));
        const toJ = Math.min(height - 1, Math.ceil((Math.max(...ys) - min.y) / cell));
        for (let j = fromJ; j <= toJ; j++)
          for (let i = fromI; i <= toI; i++)
            if (pointInPolygon({ x: min.x + (i + 0.5) * cell, y: min.y + (j + 0.5) * cell }, polygon))
              data[layer * width * height + j * width + i] = index + 1;
      });
      uniforms.bounceRooms.value?.dispose();
      const texture = new THREE.DataArrayTexture(data, width, height, Math.max(1, floors.length));
      texture.format = THREE.RedFormat;
      texture.type = THREE.UnsignedByteType;
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
      texture.needsUpdate = true;
      uniforms.bounceRooms.value = texture;
      uniforms.bounceGrid.value.set(min.x, min.y, 1 / (width * cell), 1 / (height * cell));
    },
    /**
     * Each room's bounce light in lux from the sun, from the sky and from its room light, given the daylight in lux,
     * and the daylight that falls straight on its surfaces, on average. `sunDirection` points towards the sun.
     */
    measure(sunDirection: THREE.Vector3, sunLux: number, skyLux: number) {
      const sun = rooms.map(() => 0);
      const sky = rooms.map(() => 0);
      const key = sunDirection
        .toArray()
        .map((value) => value.toFixed(3))
        .join();
      const reached =
        sunlit.get(key) ??
        panes.map((pane) => {
          if (pane.normal.dot(sunDirection) <= 0) return 0;
          // Past the house and anything else in the way
          const lit = pane.samples.filter((sample) => {
            raycaster.set(sample.clone().addScaledVector(pane.normal, 0.05), sunDirection);
            return raycaster.intersectObjects(occluders, false).length === 0;
          }).length;
          return lit / pane.samples.length;
        });
      sunlit.set(key, reached);
      panes.forEach((pane, index) => {
        // A window sees half the sky, and below it the ground, lit by the sun and sky
        let fromSun = (GROUND_REFLECTANCE * sunLux * Math.max(0, sunDirection.y)) / 2;
        const fromSky = skyLux / 2 + (GROUND_REFLECTANCE * skyLux) / 2;
        fromSun += sunLux * Math.max(0, pane.normal.dot(sunDirection)) * reached[index];
        sun[pane.room] += fromSun * pane.area * GLASS_TRANSMISSION;
        sky[pane.room] += fromSky * pane.area * GLASS_TRANSMISSION;
      });
      // Reflected first by what the light falls on, and then again and again by the room's surfaces
      const spread = (first: number) => (flux: number, index: number) =>
        (flux * first) / ((1 - ROOM_REFLECTANCE) * areas[index]);
      return {
        sun: sun.map(spread(FLOOR_REFLECTANCE)),
        sky: sky.map(spread(FLOOR_REFLECTANCE)),
        lamps: rooms.map(({ lumens }, index) => spread(ROOM_REFLECTANCE)(lumens, index)),
        direct: sun.map((flux, index) => (flux + sky[index]) / areas[index]),
      };
    },
    /** Sets each room's bounce light in lux, in the order of the rooms. */
    show(lux: number[]) {
      for (let index = 0; index < rooms.length; index++) info[(index + 1) * 4] = lux[index] ?? 0;
      uniforms.bounceInfo.value.needsUpdate = true;
    },
    /**
     * Sets how much brighter to show each room than its light, in the order of the rooms, like an eye adapting to the
     * part of the view it looks at.
     */
    lift(factors: number[]) {
      for (let index = 0; index < rooms.length; index++) info[(index + 1) * 4 + 3] = factors[index] ?? 1;
      uniforms.bounceInfo.value.needsUpdate = true;
    },
    /** The room at a point, by its index, or -1. */
    roomAt: (point: THREE.Vector3) => roomAt(rooms, point),
    dispose() {
      uniforms.bounceRooms.value?.dispose();
      uniforms.bounceInfo.value.dispose();
    },
  };
};
