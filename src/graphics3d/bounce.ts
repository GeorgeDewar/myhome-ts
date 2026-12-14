import * as THREE from "three";
import { pointInPolygon } from "../model/geom/roomPolygon";
import { patchHighlight } from "./highlight";
import type { LampShadowLookup } from "./lampShadows";
import { spreadGrid, spreadLight, type SpreadGrid } from "./spread";

/**
 * Proof of concept: light that has bounced around a room, estimated for each room as a whole, and then spread through
 * openings into the rooms next to it (see `spread.ts`).
 *
 * Daylight comes in through a room's glass and room lights add their own. Surfaces reflect about half of what reaches
 * them, again and again, so the light that is reflected at least once spreads fairly evenly over the room: about the
 * light that comes in, times the reflectance of what it first falls on, over one minus the room's reflectance, over
 * the area of the room's surfaces (the split-flux method of lighting design). It lights each surface from all directions, without shadows.
 */

/** A room for bounce light: its outline in plan, and its floor and ceiling heights, in metres. */
export type BounceRoom = { polygon: { x: number; y: number }[]; floor: number; ceiling: number; lumens: number };

/**
 * A room light: where it is, how far it reaches, and how far until its shadows are worked out, when it would go through
 * walls, in metres, and its intensity in candela.
 */
export type BounceLamp = { position: THREE.Vector3; reach: number; shadowlessReach: number; candela: number };

/**
 * A doorway or other opening down to the floor between rooms, or between a room and outside: where its wall's centre
 * line crosses it, from one side to the other, its wall's thickness, and the heights of its floor and its top, in
 * metres.
 */
export type BounceOpening = {
  from: { x: number; y: number };
  to: { x: number; y: number };
  thickness: number;
  floor: number;
  top: number;
};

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
export const MAX_ROOMS = 255;
const MAX_LEVELS = 8;
const LAMP_COLOUR = new THREE.Color(0xffe2b8);
// Light is blended through an opening from points up to a cell of the sky's grid, or of the grid bounce light is spread
// over, past its wall, so openings are looked up this far around them, which is more
const OPEN_REACH_METRES = 0.3;
// Light also gets this far past an opening's sides and top, fading out, where a wall is solid and so hides where it ends
const OPEN_FADE_METRES = 0.05;
// Bounce light is spread over a grid of cells this size, and falls off over about this far through an opening
const SPREAD_CELL_METRES = 0.2;
const SPREAD_METRES = 1.5;

/**
 * GLSL for `bounceRoomAt(point)`, the room at a point in world space by its index from 1, or 0 outside any room, and
 * `bounceWay(point, room, other, otherRoom)`, how open the way is between two nearby points, given the rooms they are
 * in, from 0 to 1, after `bounceFindOpening(point)` for the first, with the uniforms they need, which are those of
 * `createBounce`. It is 1 in the same room, and otherwise depends on whether the line between them goes through an
 * opening. At an opening's wall that doesn't depend on which side the point is, so light there has no step.
 */
export const ROOM_AT_GLSL = `uniform highp sampler2DArray bounceRooms;
uniform highp sampler2DArray bounceOpen;
uniform highp sampler2D bounceOpenings;
uniform vec4 bounceGrid;
uniform float bounceFloors[${MAX_LEVELS}];
uniform highp sampler2D bounceInfo;
int bounceLevelAt(vec3 point) {
  int level = -1;
  for (int i = 0; i < ${MAX_LEVELS}; i++) if (point.y > bounceFloors[i]) level = i;
  return level;
}
int bounceRoomAt(vec3 point) {
  int level = bounceLevelAt(point);
  if (level < 0) return 0;
  vec2 uv = (point.xz - bounceGrid.xy) * bounceGrid.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return 0;
  int room = int(texture(bounceRooms, vec3(uv, float(level))).r * 255.0 + 0.5);
  // Above the room's ceiling is outside it
  return room > 0 && point.y > texelFetch(bounceInfo, ivec2(room, 0), 0).b ? 0 : room;
}
// The nearest opening: the ends of its line through its wall, and its top, how near its line rooms are mapped to,
// whether there is one, and its floor
vec4 bounceOpeningLine = vec4(0.0);
vec4 bounceOpeningInfo = vec4(0.0);
void bounceFindOpening(vec3 point) {
  bounceOpeningInfo = vec4(0.0);
  int level = bounceLevelAt(point);
  if (level < 0) return;
  vec2 uv = (point.xz - bounceGrid.xy) * bounceGrid.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return;
  vec2 index = texture(bounceOpen, vec3(uv, float(level))).rg * 255.0;
  int opening = int(index.r + 0.5) + int(index.g + 0.5) * 256;
  if (opening == 0) return;
  bounceOpeningLine = texelFetch(bounceOpenings, ivec2(0, opening), 0);
  bounceOpeningInfo = texelFetch(bounceOpenings, ivec2(1, opening), 0);
}
float bounceWay(vec3 point, int room, vec3 other, int otherRoom) {
  if (room == otherRoom) return 1.0;
  // An opening is no way to what is under the floor
  if (bounceOpeningInfo.b == 0.0 || other.y < bounceOpeningInfo.a) return 0.0;
  vec2 along = bounceOpeningLine.zw - bounceOpeningLine.xy;
  float size = length(along);
  along /= size;
  vec2 across = vec2(-along.y, along.x);
  float a = dot(point.xz - bounceOpeningLine.xy, across);
  float b = dot(other.xz - bounceOpeningLine.xy, across);
  float share;
  if (a * b < 0.0) share = a / (a - b);
  // Both on one side, so not through this opening, unless one is so near the line that its room was mapped as the
  // other side's
  else if (min(abs(a), abs(b)) > bounceOpeningInfo.g) return 0.0;
  else share = abs(a) < abs(b) ? 0.0 : 1.0;
  vec3 crossing = mix(point, other, share);
  float u = dot(crossing.xz - bounceOpeningLine.xy, along);
  float past = max(max(-u, u - size), crossing.y - bounceOpeningInfo.r);
  return 1.0 - smoothstep(0.0, ${OPEN_FADE_METRES.toFixed(2)}, past);
}`;

/**
 * GLSL for `bounceSpreadAt(point, room, roomLight)`, the bounce light at a point in a room, blended from the nearest
 * cells of the grid it is spread over, like the texture's own filtering, but only those in the same room, so that light
 * from past a wall doesn't leak in, and those in the next room as much as the way to them is open. It needs
 * `bounceFindOpening(point)` first.
 */
const SPREAD_AT_GLSL = `uniform highp sampler2DArray bounceSpread;
uniform vec4 bounceSpreadGrid;
float bounceSpreadAt(vec3 point, int room, float roomLight) {
  int level = bounceLevelAt(point);
  if (room == 0 || level < 0) return roomLight;
  ivec2 size = textureSize(bounceSpread, 0).xy;
  vec2 at = (point.xz - bounceSpreadGrid.xy) / bounceSpreadGrid.z - 0.5;
  ivec2 base = ivec2(floor(at));
  vec2 fraction = at - vec2(base);
  float light = 0.0;
  float weight = 0.0;
  for (int corner = 0; corner < 4; corner++) {
    ivec2 offset = ivec2(corner & 1, corner >> 1);
    ivec2 index = clamp(base + offset, ivec2(0), size - 1);
    vec2 cell = texelFetch(bounceSpread, ivec3(index, level), 0).rg;
    int cellRoom = int(cell.g + 0.5);
    vec2 share = mix(1.0 - fraction, fraction, vec2(offset));
    if (cellRoom == 0) continue;
    vec2 centre = bounceSpreadGrid.xy + (vec2(index) + 0.5) * bounceSpreadGrid.z;
    float cellWeight = share.x * share.y * bounceWay(point, room, vec3(centre.x, point.y, centre.y), cellRoom);
    light += cell.r * cellWeight;
    weight += cellWeight;
  }
  // The room's light on average where none of the cells are in it, as in a narrow cupboard
  return (light + roomLight * 0.01) / (weight + 0.01);
}`;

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
 * from 1, or 0 for none, and `bounceWay(bounceProbe, bounceRoom, point, room)`, how open the way is to another point.
 */
export type ExtraLight = { uniforms: Record<string, THREE.IUniform>; declarations: string; irradiance: string };

/**
 * A map of which room is where on each level, which shaders look up to light each surface with its room's bounce
 * light, and the uniforms that hold each room's.
 */
export const createBounce = (extra?: ExtraLight, lampShadows?: LampShadowLookup) => {
  const uniforms = {
    bounceRooms: { value: null as THREE.DataArrayTexture | null },
    // Which opening is nearby, by its index from 1, in two bytes, and each opening by its index
    bounceOpen: { value: null as THREE.DataArrayTexture | null },
    bounceOpenings: { value: null as THREE.DataTexture | null },
    // Each cell's bounce light in lux, and its room, of the grid the light is spread over
    bounceSpread: { value: null as THREE.DataArrayTexture | null },
    // Minimum x and z of the grid, and its cell size, in metres
    bounceSpreadGrid: { value: new THREE.Vector4() },
    // Minimum x and z of the map, and one over its size, in metres
    bounceGrid: { value: new THREE.Vector4() },
    bounceFloors: { value: new Float32Array(MAX_LEVELS).fill(1e6) },
    // Each room's bounce light in lux, its floor and ceiling heights, and how much brighter it is shown, by its index
    // from 1. The rows after that are the room lights: where each is and how far it reaches, and its intensity and reach without shadows. They
    // share a texture as some devices only allow 16 in a shader
    bounceInfo: {
      value: (() => {
        const texture = new THREE.DataTexture(
          new Float32Array((MAX_ROOMS + 1) * 4 * 3),
          MAX_ROOMS + 1,
          3,
          THREE.RGBAFormat,
          THREE.FloatType,
        );
        texture.needsUpdate = true;
        return texture;
      })(),
    },
    bounceLampCount: { value: 0 },
  };
  const info = uniforms.bounceInfo.value.image.data as Float32Array;
  let rooms: BounceRoom[] = [];
  let panes: Pane[] = [];
  let areas: number[] = [];
  let occluders: THREE.Object3D[] = [];
  let spread: SpreadGrid | undefined;
  let field = new Float32Array(0);
  const raycaster = new THREE.Raycaster();
  // How much of each pane the sun reaches, by the sun's direction, as finding it is slow enough to stutter the time
  // slider on a phone
  const sunlit = new Map<string, number[]>();

  const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms, extra?.uniforms, lampShadows?.uniforms);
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
${ROOM_AT_GLSL}
${SPREAD_AT_GLSL}
uniform int bounceLampCount;
float bounceLift = 1.0;
${extra?.declarations ?? ""}
${
  lampShadows?.declarations ??
  `const int lampShadowCount = 0;
float lampSeen(int lamp, vec3 from, vec3 normal, float ceiling, float reach) { return 1.0; }`
}`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `{
  vec3 bounceNormal = inverseTransformDirection(normal, viewMatrix);
  vec3 bounceProbe = vBounceWorld + bounceNormal * ${PROBE_METRES.toFixed(2)};
  int bounceRoom = bounceRoomAt(bounceProbe);
  bounceFindOpening(bounceProbe);
  vec4 bounceRoomInfo = texelFetch(bounceInfo, ivec2(bounceRoom, 0), 0);
  // Points in and under the floor are lit differently, which would show along the bottom of walls and doors
  if (bounceRoom > 0) bounceProbe.y = max(bounceProbe.y, bounceRoomInfo.g + ${PROBE_METRES.toFixed(2)});
  irradiance += vec3(bounceSpreadAt(bounceProbe, bounceRoom, bounceRoomInfo.r));
  bounceLift = max(1.0, bounceRoomInfo.a);
  ${extra?.irradiance ?? ""}
  // Every room light, rather than three's own lights, which each add work to every pixel however far away they are
  for (int i = 1; i <= bounceLampCount; i++) {
    vec4 lamp = texelFetch(bounceInfo, ivec2(i, 1), 0);
    vec3 toLamp = lamp.xyz - vBounceWorld;
    float lampSquared = dot(toLamp, toLamp);
    vec2 lampInfo = texelFetch(bounceInfo, ivec2(i, 2), 0).rg;
    bool lampShadowed = false;
#ifdef LAMP_SHADOWS
    lampShadowed = i <= lampShadowCount;
#endif
    float lampReach = lampShadowed ? lamp.w : lampInfo.g;
    if (lampSquared >= lampReach * lampReach || dot(toLamp, bounceNormal) <= 0.0) continue;
    float lampShare = 1.0;
    if (lampShadowed) {
      float lampCeiling = texelFetch(bounceInfo, ivec2(i, 0), 0).b - lamp.y;
      lampShare = lampSeen(i, -toLamp, bounceNormal, lampCeiling, lamp.w);
      if (lampShare <= 0.0) continue;
    }
    float lampFade = 1.0 - pow2(lampSquared / (lampReach * lampReach));
    IncidentLight lampLight;
    lampLight.color = vec3(${LAMP_COLOUR.toArray()
      .map((value) => value.toFixed(4))
      .join(", ")}) * lampInfo.r * lampShare * lampFade * lampFade / max(lampSquared, 0.01);
    lampLight.direction = normalize((viewMatrix * vec4(toLamp, 0.0)).xyz);
    lampLight.visible = true;
    RE_Direct(lampLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}
#include <lights_fragment_end>`,
      )
      .replace("#include <opaque_fragment>", "outgoingLight *= bounceLift;\n#include <opaque_fragment>");
    patchHighlight(shader);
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
    /** Sets the rooms, the openings down to their floors, and the plan's geometry, which is in the scene. */
    setPlan(nextRooms: BounceRoom[], geometry: THREE.Object3D, openings: BounceOpening[] = []) {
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
      // The nearest opening to each cell near one, for blending light through openings
      const open = new Uint8Array(width * height * Math.max(1, floors.length) * 2);
      const nearest = new Float32Array(width * height * Math.max(1, floors.length)).fill(Infinity);
      const lines = new Float32Array((openings.length + 1) * 8);
      openings.forEach(({ from, to, floor, top }, openingIndex) => {
        const layer = floors.indexOf(floor);
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (layer < 0 || length <= 0) return;
        lines.set([from.x, from.y, to.x, to.y, top, cell, 1, floor], (openingIndex + 1) * 8);
        const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
        const fromI = Math.max(0, Math.floor((Math.min(from.x, to.x) - OPEN_REACH_METRES - min.x) / cell));
        const toI = Math.min(width - 1, Math.ceil((Math.max(from.x, to.x) + OPEN_REACH_METRES - min.x) / cell));
        const fromJ = Math.max(0, Math.floor((Math.min(from.y, to.y) - OPEN_REACH_METRES - min.y) / cell));
        const toJ = Math.min(height - 1, Math.ceil((Math.max(from.y, to.y) + OPEN_REACH_METRES - min.y) / cell));
        for (let j = fromJ; j <= toJ; j++)
          for (let i = fromI; i <= toI; i++) {
            const x = min.x + (i + 0.5) * cell - from.x;
            const y = min.y + (j + 0.5) * cell - from.y;
            const u = x * along.x + y * along.y;
            const distance = Math.hypot(Math.max(0, -u, u - length), x * along.y - y * along.x);
            const index = layer * width * height + j * width + i;
            if (distance > OPEN_REACH_METRES || distance >= nearest[index]) continue;
            nearest[index] = distance;
            open[index * 2] = (openingIndex + 1) & 255;
            open[index * 2 + 1] = (openingIndex + 1) >> 8;
          }
      });
      uniforms.bounceOpenings.value?.dispose();
      const linesTexture = new THREE.DataTexture(lines, 2, openings.length + 1, THREE.RGBAFormat, THREE.FloatType);
      linesTexture.needsUpdate = true;
      uniforms.bounceOpenings.value = linesTexture;
      uniforms.bounceOpen.value?.dispose();
      const openTexture = new THREE.DataArrayTexture(open, width, height, Math.max(1, floors.length));
      openTexture.format = THREE.RGFormat;
      openTexture.type = THREE.UnsignedByteType;
      openTexture.minFilter = THREE.NearestFilter;
      openTexture.magFilter = THREE.NearestFilter;
      openTexture.needsUpdate = true;
      uniforms.bounceOpen.value = openTexture;
      // The grid that bounce light is spread over, and which room each of its cells is in
      const levels = Math.max(1, floors.length);
      const spreadWidth = Math.ceil((max.x - min.x) / SPREAD_CELL_METRES);
      const spreadHeight = Math.ceil((max.y - min.y) / SPREAD_CELL_METRES);
      const spreadRooms = new Uint8Array(spreadWidth * spreadHeight * levels);
      for (let layer = 0; layer < levels; layer++)
        for (let j = 0; j < spreadHeight; j++)
          for (let i = 0; i < spreadWidth; i++) {
            const fineI = Math.min(width - 1, Math.floor(((i + 0.5) * SPREAD_CELL_METRES) / cell));
            const fineJ = Math.min(height - 1, Math.floor(((j + 0.5) * SPREAD_CELL_METRES) / cell));
            spreadRooms[(layer * spreadHeight + j) * spreadWidth + i] =
              data[layer * width * height + fineJ * width + fineI];
          }
      const toGrid = ({ x, y }: { x: number; y: number }) => ({
        x: (x - min.x) / SPREAD_CELL_METRES,
        y: (y - min.y) / SPREAD_CELL_METRES,
      });
      spread = spreadGrid(
        spreadRooms,
        spreadWidth,
        spreadHeight,
        levels,
        SPREAD_CELL_METRES,
        openings
          .filter(({ floor }) => floors.includes(floor))
          .map(({ from, to, thickness, floor }) => ({
            level: floors.indexOf(floor),
            from: toGrid(from),
            to: toGrid(to),
            across: thickness / 2 / SPREAD_CELL_METRES + 1,
          })),
      );
      field = new Float32Array(spreadRooms.length);
      uniforms.bounceSpread.value?.dispose();
      const spreadData = new Float32Array(spreadRooms.length * 2);
      spreadRooms.forEach((room, index) => (spreadData[index * 2 + 1] = room));
      const spreadTexture = new THREE.DataArrayTexture(spreadData, spreadWidth, spreadHeight, levels);
      spreadTexture.format = THREE.RGFormat;
      spreadTexture.type = THREE.FloatType;
      spreadTexture.minFilter = THREE.NearestFilter;
      spreadTexture.magFilter = THREE.NearestFilter;
      spreadTexture.needsUpdate = true;
      uniforms.bounceSpread.value = spreadTexture;
      uniforms.bounceSpreadGrid.value.set(min.x, min.y, SPREAD_CELL_METRES, 0);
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
    /** Sets each room's bounce light in lux, in the order of the rooms, and spreads it through openings. */
    show(lux: number[]) {
      for (let index = 0; index < rooms.length; index++) info[(index + 1) * 4] = lux[index] ?? 0;
      uniforms.bounceInfo.value.needsUpdate = true;
      const texture = uniforms.bounceSpread.value;
      if (!spread || !texture) return;
      spreadLight(spread, lux, SPREAD_METRES, field);
      const spreadData = texture.image.data as Float32Array;
      field.forEach((value, index) => (spreadData[index * 2] = value));
      texture.needsUpdate = true;
    },
    /**
     * Sets how much brighter to show each room than its light, in the order of the rooms, like an eye adapting to the
     * part of the view it looks at.
     */
    lift(factors: number[]) {
      for (let index = 0; index < rooms.length; index++) info[(index + 1) * 4 + 3] = factors[index] ?? 1;
      uniforms.bounceInfo.value.needsUpdate = true;
    },
    /** Sets the room lights that are on. */
    setLamps(lamps: BounceLamp[]) {
      const shown = lamps.slice(0, MAX_ROOMS);
      shown.forEach(({ position, reach, shadowlessReach, candela }, index) => {
        info.set([position.x, position.y, position.z, reach], (MAX_ROOMS + 1 + index + 1) * 4);
        info.set([candela, shadowlessReach], ((MAX_ROOMS + 1) * 2 + index + 1) * 4);
      });
      uniforms.bounceLampCount.value = shown.length;
      uniforms.bounceInfo.value.needsUpdate = true;
    },
    /** The room at a point, by its index, or -1. */
    roomAt: (point: THREE.Vector3) => roomAt(rooms, point),
    dispose() {
      uniforms.bounceRooms.value?.dispose();
      uniforms.bounceOpen.value?.dispose();
      uniforms.bounceOpenings.value?.dispose();
      uniforms.bounceSpread.value?.dispose();
      uniforms.bounceInfo.value.dispose();
    },
  };
};
