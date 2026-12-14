import * as THREE from "three";
import { pointInPolygon } from "../model/geom/roomPolygon";
import { patchHighlight } from "./highlight";
import type { LampShadowLookup } from "./lampShadows";
import { MAX_LEVELS, MAX_ROOMS, mapRooms, type BounceOpening, type BounceRoom } from "./roomMap";
import { replaceInShader } from "./shaderPatch";
import { spreadLight, type SpreadGrid } from "./spread";

/**
 * Light that has bounced around a room, estimated for each room as a whole, and then spread through openings into the
 * rooms next to it (see `spread.ts`), and the light of room lights.
 *
 * Daylight comes in through a room's glass and room lights add their own. Surfaces reflect about half of what reaches
 * them, again and again, so the light that is reflected at least once spreads fairly evenly over the room: about the
 * light that comes in, times the reflectance of what it first falls on, over one minus the room's reflectance, over
 * the area of the room's surfaces (the split-flux method of lighting design). It lights each surface from all
 * directions, without shadows.
 */

/**
 * A room light: where it is, how far it reaches, and how far until its shadows are worked out, when it would go through
 * walls, in metres, and its intensity in candela.
 */
export type BounceLamp = { position: THREE.Vector3; reach: number; shadowlessReach: number; candela: number };

/** A pane of glass between a room and outside. Its normal points outwards. */
export type Pane = {
  room: number;
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  area: number;
  samples: THREE.Vector3[];
};

// The fraction of light that room surfaces reflect, the floor, the ground outside, and that gets through glass and its
// dirt
const ROOM_REFLECTANCE = 0.5;
// Daylight mostly falls on the floor first, which is often darker than the walls and ceiling
const FLOOR_REFLECTANCE = 0.3;
const GROUND_REFLECTANCE = 0.2;
const GLASS_TRANSMISSION = 0.8;
// Each room's light is looked up this far in front of a surface, so that a wall's face gets the room it faces
const PROBE_METRES = 0.15;
const LAMP_COLOUR = new THREE.Color(0xffe2b8);
// Light also gets this far past an opening's sides and top, fading out, where a wall is solid and so hides where it ends
const OPEN_FADE_METRES = 0.05;
// Bounce light falls off over about this far through an opening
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
// The layer of the maps that a point is in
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
  if (room == 0) return roomLight;
  // A room is only on the layer that its floor is on
  int level = int(texelFetch(bounceInfo, ivec2(room, 2), 0).b + 0.5);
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

/** GLSL that adds the bounce light, the `extra` light and the room lights to a surface. */
const LIT_GLSL = (extra: string) => `{
  vec3 bounceNormal = inverseTransformDirection(normal, viewMatrix);
  vec3 bounceProbe = vBounceWorld + bounceNormal * ${PROBE_METRES.toFixed(2)};
  int bounceRoom = bounceRoomAt(bounceProbe);
  bounceFindOpening(bounceProbe);
  vec4 bounceRoomInfo = texelFetch(bounceInfo, ivec2(bounceRoom, 0), 0);
  // Points in and under the floor are lit differently, which would show along the bottom of walls and doors
  if (bounceRoom > 0) bounceProbe.y = max(bounceProbe.y, bounceRoomInfo.g + ${PROBE_METRES.toFixed(2)});
  irradiance += vec3(bounceSpreadAt(bounceProbe, bounceRoom, bounceRoomInfo.r));
  bounceLift = max(1.0, bounceRoomInfo.a);
  ${extra}
  // Every room light, rather than three's own lights, which each add work to every pixel however far away they are
  for (int i = 1; i <= bounceLampCount; i++) {
    vec4 lamp = texelFetch(bounceInfo, ivec2(i, 1), 0);
    vec3 toLamp = lamp.xyz - vBounceWorld;
    float lampSquared = dot(toLamp, toLamp);
    vec2 lampInfo = texelFetch(bounceInfo, ivec2(i, 2), 0).rg;
    bool lampShadowed = i <= lampShadowCount;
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
    RE_Direct(
      lampLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight
    );
  }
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

/** A texture of values by layer, then row, then column, for shaders to look up without blending. */
const lookupTexture = (
  data: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>,
  width: number,
  height: number,
  layers: number,
  format: THREE.PixelFormat,
) => {
  const texture = new THREE.DataArrayTexture(data, width, height, layers);
  texture.format = format;
  texture.type = data instanceof Float32Array ? THREE.FloatType : THREE.UnsignedByteType;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
};

/**
 * A map of which room is where on each level, which shaders look up to light each surface with its room's bounce
 * light, and the uniforms that hold each room's.
 */
export const createBounce = (extra: ExtraLight, lampShadows: LampShadowLookup) => {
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
    // from 1. The rows after that are the room lights: where each is and how far it reaches, and its intensity, its reach
    // without shadows, and the layer its room's floor is on. They share a texture as some devices only allow 16 in a
    // shader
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
  let enabled = false;
  let lifted = 1;
  let field = new Float32Array(0);
  const raycaster = new THREE.Raycaster();
  // How much of each pane the sun reaches, by the sun's direction, as finding it is slow enough to stutter the time
  // slider on a phone
  const sunlit = new Map<string, number[]>();

  const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    // Even while off, as three.js keeps a material's latest uniforms when it goes back to an earlier shader
    Object.assign(shader.uniforms, uniforms, extra.uniforms, lampShadows.uniforms);
    if (!enabled) return;
    const vertex = (part: string, replacement: string) =>
      (shader.vertexShader = replaceInShader(shader.vertexShader, part, replacement));
    const fragment = (part: string, replacement: string) =>
      (shader.fragmentShader = replaceInShader(shader.fragmentShader, part, replacement));
    vertex("#include <common>", "#include <common>\nvarying vec3 vBounceWorld;");
    vertex(
      "#include <fog_vertex>",
      "#include <fog_vertex>\nvBounceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
    );
    fragment(
      "#include <common>",
      `#include <common>
varying vec3 vBounceWorld;
${ROOM_AT_GLSL}
${SPREAD_AT_GLSL}
uniform int bounceLampCount;
float bounceLift = 1.0;
${extra.declarations}
${lampShadows.declarations}`,
    );
    fragment("#include <lights_fragment_end>", `${LIT_GLSL(extra.irradiance)}\n#include <lights_fragment_end>`);
    fragment("#include <opaque_fragment>", "outgoingLight *= bounceLift;\n#include <opaque_fragment>");
    patchHighlight(shader);
  };

  /** Has a material add its room's light while that is on. */
  const apply = (material: THREE.Material) => {
    if (material.userData.bounce) return;
    material.userData.bounce = true;
    material.onBeforeCompile = patch;
    material.customProgramCacheKey = () => (enabled ? "bounce" : "");
    material.needsUpdate = true;
  };

  return {
    uniforms,
    apply,
    /**
     * Turns the light on or off. While it is off, materials have their ordinary shaders, as these are slower to draw.
     * Materials need updating afterwards.
     */
    enable(on: boolean) {
      enabled = on;
    },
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
      const map = mapRooms(rooms, openings);
      uniforms.bounceFloors.value.fill(1e6);
      uniforms.bounceFloors.value.set(map.layerBottoms);
      info.fill(0);
      lifted = 0;
      rooms.forEach(({ floor, ceiling }, index) => {
        info.set([0, floor, ceiling], (index + 1) * 4);
        info[((MAX_ROOMS + 1) * 2 + index + 1) * 4 + 2] = Math.max(0, map.roomLayers[index]);
      });
      uniforms.bounceInfo.value.needsUpdate = true;
      const { min, cell, width, height } = map;
      const layers = map.spread.levels;
      uniforms.bounceGrid.value.set(min.x, min.y, 1 / (width * cell), 1 / (height * cell));
      uniforms.bounceRooms.value?.dispose();
      uniforms.bounceRooms.value = lookupTexture(map.rooms, width, height, layers, THREE.RedFormat);
      uniforms.bounceOpen.value?.dispose();
      uniforms.bounceOpen.value = lookupTexture(map.nearestOpenings, width, height, layers, THREE.RGFormat);

      const lines = new Float32Array((openings.length + 1) * 8);
      openings.forEach(({ from, to, floor, top }, index) =>
        lines.set([from.x, from.y, to.x, to.y, top, cell, 1, floor], (index + 1) * 8),
      );
      uniforms.bounceOpenings.value?.dispose();
      const linesTexture = new THREE.DataTexture(lines, 2, openings.length + 1, THREE.RGBAFormat, THREE.FloatType);
      linesTexture.needsUpdate = true;
      uniforms.bounceOpenings.value = linesTexture;

      spread = map.spread;
      field = new Float32Array(spread.rooms.length);
      const spreadData = new Float32Array(spread.rooms.length * 2);
      spread.rooms.forEach((room, index) => (spreadData[index * 2 + 1] = room));
      uniforms.bounceSpread.value?.dispose();
      uniforms.bounceSpread.value = lookupTexture(spreadData, spread.width, spread.height, layers, THREE.RGFormat);
      uniforms.bounceSpreadGrid.value.set(min.x, min.y, spread.cell, 0);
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
    /** Sets how much brighter to show every room than its light. */
    lift(factor: number) {
      if (factor === lifted) return;
      lifted = factor;
      for (let index = 0; index < rooms.length; index++) info[(index + 1) * 4 + 3] = factor;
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
