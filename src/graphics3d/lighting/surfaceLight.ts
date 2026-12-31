import * as THREE from "three";
import { patchHighlight } from "./highlight";
import { spreadLight, type SpreadGrid } from "./bounceSpread";
import { MOUNTED_CLEARANCE_METRES } from "./planLights";
import type { RoomLightShadowLookup } from "./roomLightShadows";
import { MAX_LEVELS, MAX_ROOMS, mapRooms, type MappedOpening, type MappedRoom } from "./roomMap";
import { replaceInShader } from "../shaderPatch";

/**
 * The light that shaders add to each surface indoors: bounce light, spread through openings (`bounce.ts` estimates it,
 * and `bounceSpread.ts` spreads it), the sky's light (`skyLight.ts`), and the room lights, with their shadows
 * (`roomLightShadows.ts`). Each surface looks up which room it is in from maps of the rooms (`roomMap.ts`), so that
 * light doesn't leak through walls, but passes through openings.
 *
 * In shaders, a lamp is a room light.
 */

/**
 * A light that is on: where it is, how far it reaches, and how far until its shadows are worked out, when it would go
 * through walls, in metres, its intensity in candela, its colour, the way it faces if it lights only what is in front
 * of it, and whether it lights anything above it, which its shadows then need to cover.
 */
export type ShownRoomLight = {
  position: THREE.Vector3;
  reach: number;
  shadowlessReach: number;
  candela: number;
  colour: THREE.Color;
  facing?: THREE.Vector3;
  upward: boolean;
};

/** How many depth pictures a light's shadows take: one for each way it shines, of the six along the axes. */
export const shadowPictures = (light: ShownRoomLight) => (light.upward ? 6 : 5);

// Each room's light is looked up this far in front of a surface, so that a wall's face gets the room it faces
const PROBE_METRES = 0.15;
// Light also gets this far past an opening's sides and top, fading out, where a wall is solid and so hides where it ends
const OPEN_FADE_METRES = 0.05;
// How much further back than what a light is on counts as in front of it, for rounding
const FACING_MARGIN_METRES = 0.001;
const WHITE = new THREE.Color(1, 1, 1);
// Bounce light falls off over about this far through an opening
const SPREAD_METRES = 1.5;
// The rows of the texture of what shaders look up about rooms and lights
const INFO_ROWS = 6;

/**
 * GLSL for `roomAt(point)`, the room at a point in world space by its index from 1, or 0 outside any room, and
 * `roomWay(point, room, other, otherRoom)`, how open the way is between two nearby points, given the rooms they are
 * in, from 0 to 1, after `roomFindOpening(point)` for the first, with the uniforms they need, which are those of
 * `createSurfaceLight`. It is 1 in the same room, and otherwise depends on whether the line between them goes through an
 * opening. At an opening's wall that doesn't depend on which side the point is, so light there has no step.
 */
export const ROOM_AT_GLSL = `uniform highp sampler2DArray roomMap;
uniform highp sampler2DArray roomNearOpenings;
uniform highp sampler2D roomOpenings;
uniform vec4 roomGrid;
uniform float roomFloors[${MAX_LEVELS}];
uniform highp sampler2D roomInfo;
// The layer of the maps that a point is in
int roomLayerAt(vec3 point) {
  int level = -1;
  for (int i = 0; i < ${MAX_LEVELS}; i++) if (point.y > roomFloors[i]) level = i;
  return level;
}
int roomAt(vec3 point) {
  int level = roomLayerAt(point);
  if (level < 0) return 0;
  vec2 uv = (point.xz - roomGrid.xy) * roomGrid.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return 0;
  int room = int(texture(roomMap, vec3(uv, float(level))).r * 255.0 + 0.5);
  // Above the room's ceiling is outside it
  return room > 0 && point.y > texelFetch(roomInfo, ivec2(room, 0), 0).b ? 0 : room;
}
// The nearest opening: the ends of its line through its wall, and its top, how near its line rooms are mapped to,
// whether there is one, and its floor
vec4 roomOpeningLine = vec4(0.0);
vec4 roomOpeningInfo = vec4(0.0);
void roomFindOpening(vec3 point) {
  roomOpeningInfo = vec4(0.0);
  int level = roomLayerAt(point);
  if (level < 0) return;
  vec2 uv = (point.xz - roomGrid.xy) * roomGrid.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return;
  vec2 index = texture(roomNearOpenings, vec3(uv, float(level))).rg * 255.0;
  int opening = int(index.r + 0.5) + int(index.g + 0.5) * 256;
  if (opening == 0) return;
  roomOpeningLine = texelFetch(roomOpenings, ivec2(0, opening), 0);
  roomOpeningInfo = texelFetch(roomOpenings, ivec2(1, opening), 0);
}
float roomWay(vec3 point, int room, vec3 other, int otherRoom) {
  if (room == otherRoom) return 1.0;
  // An opening is no way to what is under the floor
  if (roomOpeningInfo.b == 0.0 || other.y < roomOpeningInfo.a) return 0.0;
  vec2 along = roomOpeningLine.zw - roomOpeningLine.xy;
  float size = length(along);
  along /= size;
  vec2 across = vec2(-along.y, along.x);
  float a = dot(point.xz - roomOpeningLine.xy, across);
  float b = dot(other.xz - roomOpeningLine.xy, across);
  float share;
  if (a * b < 0.0) share = a / (a - b);
  // Both on one side, so not through this opening, unless one is so near the line that its room was mapped as the
  // other side's
  else if (min(abs(a), abs(b)) > roomOpeningInfo.g) return 0.0;
  else share = abs(a) < abs(b) ? 0.0 : 1.0;
  vec3 crossing = mix(point, other, share);
  float u = dot(crossing.xz - roomOpeningLine.xy, along);
  float past = max(max(-u, u - size), crossing.y - roomOpeningInfo.r);
  return 1.0 - smoothstep(0.0, ${OPEN_FADE_METRES.toFixed(2)}, past);
}`;

/**
 * GLSL for `bounceSpreadAt(point, room, roomLight)`, the bounce light at a point in a room, blended from the nearest
 * cells of the grid it is spread over, like the texture's own filtering, but only those in the same room, so that light
 * from past a wall doesn't leak in, and those in the next room as much as the way to them is open. It needs
 * `roomFindOpening(point)` first.
 */
const SPREAD_AT_GLSL = `uniform highp sampler2DArray bounceSpread;
uniform vec4 bounceSpreadGrid;
// A room's bounce light from its lights, in lux, coloured by them, by its index from 1
vec3 roomLampBounce(int room) {
  vec4 lamps = texelFetch(roomInfo, ivec2(room, 5), 0);
  return lamps.rgb * lamps.a;
}
vec3 bounceSpreadAt(vec3 point, int room, float roomLight) {
  vec3 roomBounce = vec3(roomLight) + roomLampBounce(room);
  if (room == 0) return roomBounce;
  // As a room is also on the levels it reaches up to, a room with a lower floor is next to the rooms on those levels
  int level = roomLayerAt(point);
  if (level < 0) return roomBounce;
  ivec2 size = textureSize(bounceSpread, 0).xy;
  vec2 at = (point.xz - bounceSpreadGrid.xy) / bounceSpreadGrid.z - 0.5;
  ivec2 base = ivec2(floor(at));
  vec2 fraction = at - vec2(base);
  vec3 light = vec3(0.0);
  float weight = 0.0;
  for (int corner = 0; corner < 4; corner++) {
    ivec2 offset = ivec2(corner & 1, corner >> 1);
    ivec2 index = clamp(base + offset, ivec2(0), size - 1);
    // Bounce light from daylight, the room, and bounce light from lights, coloured by the cell's room's lights
    vec3 cell = texelFetch(bounceSpread, ivec3(index, level), 0).rgb;
    int cellRoom = int(cell.g + 0.5);
    vec2 share = mix(1.0 - fraction, fraction, vec2(offset));
    if (cellRoom == 0) continue;
    vec2 centre = bounceSpreadGrid.xy + (vec2(index) + 0.5) * bounceSpreadGrid.z;
    float cellWeight = share.x * share.y * roomWay(point, room, vec3(centre.x, point.y, centre.y), cellRoom);
    light += (cell.r + texelFetch(roomInfo, ivec2(cellRoom, 5), 0).rgb * cell.b) * cellWeight;
    weight += cellWeight;
  }
  // The room's light on average where none of the cells are in it, as in a narrow cupboard
  return (light + roomBounce * 0.01) / (weight + 0.01);
}`;

/** GLSL that adds the bounce light and the `extra` light at `surfaceProbe`, and sets `surfaceLift`. */
const ROOM_LIGHT_GLSL = (extra: string) => `
  int surfaceRoom = roomAt(surfaceProbe);
  roomFindOpening(surfaceProbe);
  vec4 surfaceRoomInfo = texelFetch(roomInfo, ivec2(surfaceRoom, 0), 0);
  // Points in and under the floor are lit differently, which would show along the bottom of walls and doors
  if (surfaceRoom > 0) surfaceProbe.y = max(surfaceProbe.y, surfaceRoomInfo.g + ${PROBE_METRES.toFixed(2)});
  irradiance += bounceSpreadAt(surfaceProbe, surfaceRoom, surfaceRoomInfo.r);
  surfaceLift = max(1.0, surfaceRoomInfo.a);
  ${extra}`;

/**
 * GLSL that adds the bounce light, the `extra` light and the room lights to a surface. Inside wall framing, where room
 * outlines meet along the wall's line, the light in front of each face of the wall is blended by how near the surface
 * is to it, as a surface across the wall would otherwise change abruptly from one room's light to the other's.
 */
const LIT_GLSL = (extra: string) => `{
  vec3 surfaceNormal = inverseTransformDirection(normal, viewMatrix);
#ifdef SURFACE_IN_WALL
  vec3 wallStart = irradiance;
  vec3 wallLight = vec3(0.0);
  float wallLift = 0.0;
  vec3 wallAcross = normalize(vWallToA - vWallToB);
  // All of face A's room's light at face A and beyond, as on a lining projecting past it, and none at face B
  float wallShareA = clamp(dot(-vWallToB, wallAcross) / max(length(vWallToA - vWallToB), 1e-6), 0.0, 1.0);
  for (int wallSide = 0; wallSide < 2; wallSide++) {
    float wallShare = wallSide == 0 ? wallShareA : 1.0 - wallShareA;
    if (wallShare <= 0.0) continue;
    irradiance = vec3(0.0);
    vec3 surfaceProbe = vSurfaceWorld + (wallSide == 0
      ? vWallToA + wallAcross * ${PROBE_METRES.toFixed(2)}
      : vWallToB - wallAcross * ${PROBE_METRES.toFixed(2)});
    ${ROOM_LIGHT_GLSL(extra)}
    wallLight += irradiance * wallShare;
    wallLift += surfaceLift * wallShare;
  }
  irradiance = wallStart + wallLight;
  surfaceLift = wallLift;
#else
  {
    vec3 surfaceProbe = vSurfaceWorld + surfaceNormal * ${PROBE_METRES.toFixed(2)};
    ${ROOM_LIGHT_GLSL(extra)}
  }
#endif
  // Every room light, rather than three's own lights, which each add work to every pixel however far away they are
  for (int i = 1; i <= lampCount; i++) {
    vec4 lamp = texelFetch(roomInfo, ivec2(i, 1), 0);
    vec3 toLamp = lamp.xyz - vSurfaceWorld;
    float lampSquared = dot(toLamp, toLamp);
    vec4 lampInfo = texelFetch(roomInfo, ivec2(i, 2), 0);
    bool lampShadowed = i <= lampShadowCount;
    float lampReach = lampShadowed ? lamp.w : lampInfo.g;
    if (lampSquared >= lampReach * lampReach || dot(toLamp, surfaceNormal) <= 0.0) continue;
    // A light on a ceiling or wall lights only what is in front of that. It shines from a little way off it, so the wall
    // itself is left out by facing the same way, as a wall it meets in a corner is lit right up to the corner.
    vec4 lampFacing = texelFetch(roomInfo, ivec2(i, 4), 0);
    float lampBehind = dot(surfaceNormal, lampFacing.xyz) > 0.9 ? 0.0 : lampFacing.w;
    if (lampFacing.w > 0.0 && dot(-toLamp, lampFacing.xyz) < -lampBehind) continue;
    float lampShare = 1.0;
    if (lampShadowed) {
      lampShare = lampSeen(int(lampInfo.b + 0.5), lampInfo.a > 0.5, -toLamp, surfaceNormal, lamp.w);
      if (lampShare <= 0.0) continue;
    }
    float lampFade = 1.0 - pow2(lampSquared / (lampReach * lampReach));
    IncidentLight lampLight;
    lampLight.color = texelFetch(roomInfo, ivec2(i, 3), 0).rgb * lampInfo.r * lampShare * lampFade *
      lampFade / max(lampSquared, 0.01);
    lampLight.direction = normalize((viewMatrix * vec4(toLamp, 0.0)).xyz);
    lampLight.visible = true;
    RE_Direct(
      lampLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight
    );
  }
}`;

/**
 * More light that shaders add to each surface from where it is: uniforms, their GLSL declarations, and GLSL that adds
 * to `irradiance` given `surfaceNormal`, the surface's normal in world space, `surfaceProbe`, a point in front of it, and
 * `surfaceRoom`, the room that point is in. Declarations can use `roomAt(point)`, the room at a point: an index
 * from 1, or 0 for none, and `roomWay(surfaceProbe, surfaceRoom, point, room)`, how open the way is to another point.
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
 * Has materials' shaders add the indoor light to each surface, and holds what they look up: maps of which room and
 * which opening is where, each room's bounce light, and the room lights.
 */
export const createSurfaceLight = (extra: ExtraLight, lampShadows: RoomLightShadowLookup) => {
  const uniforms = {
    roomMap: { value: null as THREE.DataArrayTexture | null },
    // Which opening is nearby, by its index from 1, in two bytes, and each opening by its index
    roomNearOpenings: { value: null as THREE.DataArrayTexture | null },
    roomOpenings: { value: null as THREE.DataTexture | null },
    // Each cell's bounce light in lux, and its room, of the grid the light is spread over
    bounceSpread: { value: null as THREE.DataArrayTexture | null },
    // Minimum x and z of the grid, and its cell size, in metres
    bounceSpreadGrid: { value: new THREE.Vector4() },
    // Minimum x and z of the map, and one over its size, in metres
    roomGrid: { value: new THREE.Vector4() },
    roomFloors: { value: new Float32Array(MAX_LEVELS).fill(1e6) },
    // Each room's bounce light from daylight in lux, its floor and ceiling heights, and how much brighter it is shown, by
    // its index from 1. The next four rows are the lights, by their index from 1: where each is and how far it reaches;
    // its intensity, its reach without shadows, its first shadow picture and whether it has one looking up; its colour;
    // and the way it faces and how far behind it what it is on is, or 0 if it shines all ways. The last row is each room's bounce light from its lights, as a colour
    // and lux. They share a texture as some devices only allow 16 in a shader
    roomInfo: {
      value: (() => {
        const texture = new THREE.DataTexture(
          new Float32Array((MAX_ROOMS + 1) * 4 * INFO_ROWS),
          MAX_ROOMS + 1,
          INFO_ROWS,
          THREE.RGBAFormat,
          THREE.FloatType,
        );
        texture.needsUpdate = true;
        return texture;
      })(),
    },
    lampCount: { value: 0 },
  };
  const info = uniforms.roomInfo.value.image.data as Float32Array;
  let rooms: MappedRoom[] = [];
  let spread: SpreadGrid | undefined;
  let enabled = false;
  let lifted = 1;
  let field = new Float32Array(0);
  let lampField = new Float32Array(0);

  const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    // Even while off, as three.js keeps a material's latest uniforms when it goes back to an earlier shader
    Object.assign(shader.uniforms, uniforms, extra.uniforms, lampShadows.uniforms);
    if (!enabled) return;
    const vertex = (part: string, replacement: string) =>
      (shader.vertexShader = replaceInShader(shader.vertexShader, part, replacement));
    const fragment = (part: string, replacement: string) =>
      (shader.fragmentShader = replaceInShader(shader.fragmentShader, part, replacement));
    vertex(
      "#include <common>",
      `#include <common>
varying vec3 vSurfaceWorld;
#ifdef SURFACE_IN_WALL
// Where the wall's faces A and B are across the object's local z
attribute vec2 wallFaces;
varying vec3 vWallToA;
varying vec3 vWallToB;
#endif`,
    );
    vertex(
      "#include <fog_vertex>",
      `#include <fog_vertex>
vSurfaceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
#ifdef SURFACE_IN_WALL
// The wall's faces are across its local z
vWallToA = mat3(modelMatrix) * vec3(0.0, 0.0, wallFaces.x - transformed.z);
vWallToB = mat3(modelMatrix) * vec3(0.0, 0.0, wallFaces.y - transformed.z);
#endif`,
    );
    fragment(
      "#include <common>",
      `#include <common>
varying vec3 vSurfaceWorld;
#ifdef SURFACE_IN_WALL
varying vec3 vWallToA;
varying vec3 vWallToB;
#endif
${ROOM_AT_GLSL}
${SPREAD_AT_GLSL}
uniform int lampCount;
float surfaceLift = 1.0;
${extra.declarations}
${lampShadows.declarations}`,
    );
    fragment("#include <lights_fragment_end>", `${LIT_GLSL(extra.irradiance)}\n#include <lights_fragment_end>`);
    fragment("#include <opaque_fragment>", "outgoingLight *= surfaceLift;\n#include <opaque_fragment>");
    patchHighlight(shader);
  };

  /**
   * Has a material add its room's light while that is on. A material marked `inWall` in its user data is for things
   * that span a wall, such as its framing and opening linings, whose geometry has a `wallFaces` attribute (see
   * `spansWall` in `planGeometry.ts`).
   */
  const apply = (material: THREE.Material) => {
    if (material.userData.surfaceLight) return;
    material.userData.surfaceLight = true;
    if (material.userData.inWall) material.defines = { ...material.defines, SURFACE_IN_WALL: "" };
    material.onBeforeCompile = patch;
    material.customProgramCacheKey = () => (enabled ? "surfaceLight" : "");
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
    /** Sets the rooms, and the openings down to their floors. */
    setPlan(nextRooms: MappedRoom[], openings: MappedOpening[] = []) {
      rooms = nextRooms.slice(0, MAX_ROOMS);
      const map = mapRooms(rooms, openings);
      uniforms.roomFloors.value.fill(1e6);
      uniforms.roomFloors.value.set(map.layerBottoms);
      info.fill(0);
      lifted = 0;
      rooms.forEach(({ floor, ceiling }, index) => info.set([0, floor, ceiling], (index + 1) * 4));
      uniforms.roomInfo.value.needsUpdate = true;
      const { min, cell, width, height } = map;
      const layers = map.spread.levels;
      uniforms.roomGrid.value.set(min.x, min.y, 1 / (width * cell), 1 / (height * cell));
      uniforms.roomMap.value?.dispose();
      uniforms.roomMap.value = lookupTexture(map.rooms, width, height, layers, THREE.RedFormat);
      uniforms.roomNearOpenings.value?.dispose();
      uniforms.roomNearOpenings.value = lookupTexture(map.nearestOpenings, width, height, layers, THREE.RGFormat);

      const lines = new Float32Array((openings.length + 1) * 8);
      openings.forEach(({ from, to, floor, top }, index) =>
        lines.set([from.x, from.y, to.x, to.y, top, cell, 1, floor], (index + 1) * 8),
      );
      uniforms.roomOpenings.value?.dispose();
      const linesTexture = new THREE.DataTexture(lines, 2, openings.length + 1, THREE.RGBAFormat, THREE.FloatType);
      linesTexture.needsUpdate = true;
      uniforms.roomOpenings.value = linesTexture;

      spread = map.spread;
      field = new Float32Array(spread.rooms.length);
      lampField = new Float32Array(spread.rooms.length);
      const spreadData = new Float32Array(spread.rooms.length * 4);
      spread.shown.rooms.forEach((room, index) => (spreadData[index * 4 + 1] = room));
      uniforms.bounceSpread.value?.dispose();
      uniforms.bounceSpread.value = lookupTexture(spreadData, spread.width, spread.height, layers, THREE.RGBAFormat);
      uniforms.bounceSpreadGrid.value.set(min.x, min.y, spread.cell, 0);
    },
    /**
     * Sets each room's bounce light in lux, from daylight and from its lights, with the colour of its lights, in the
     * order of the rooms, and spreads it through openings.
     */
    show(daylightLux: number[], lampLux: number[] = [], lampColours: THREE.Color[] = []) {
      for (let index = 0; index < rooms.length; index++) {
        info[(index + 1) * 4] = daylightLux[index] ?? 0;
        const colour = lampColours[index] ?? WHITE;
        info.set([colour.r, colour.g, colour.b, lampLux[index] ?? 0], ((MAX_ROOMS + 1) * 5 + index + 1) * 4);
      }
      uniforms.roomInfo.value.needsUpdate = true;
      const texture = uniforms.bounceSpread.value;
      if (!spread || !texture) return;
      spreadLight(spread, daylightLux, SPREAD_METRES, field);
      spreadLight(spread, lampLux, SPREAD_METRES, lampField);
      const spreadData = texture.image.data as Float32Array;
      // A room with a lower floor shows the same light on each level it reaches up to
      spread.shown.cells.forEach((from, index) => {
        spreadData[index * 4] = from < 0 ? 0 : field[from];
        spreadData[index * 4 + 2] = from < 0 ? 0 : lampField[from];
      });
      texture.needsUpdate = true;
    },
    /** Sets how much brighter to show every room than its light. */
    lift(factor: number) {
      if (factor === lifted) return;
      lifted = factor;
      for (let index = 0; index < rooms.length; index++) info[(index + 1) * 4 + 3] = factor;
      uniforms.roomInfo.value.needsUpdate = true;
    },
    /** Sets the room lights that are on. */
    setLamps(lamps: ShownRoomLight[]) {
      const shown = lamps.slice(0, MAX_ROOMS);
      let picture = 0;
      shown.forEach((lamp, index) => {
        const { position, reach, shadowlessReach, candela, colour, facing, upward } = lamp;
        const row = (number: number) => ((MAX_ROOMS + 1) * number + index + 1) * 4;
        info.set([position.x, position.y, position.z, reach], row(1));
        info.set([candela, shadowlessReach, picture, upward ? 1 : 0], row(2));
        info.set([colour.r, colour.g, colour.b, 0], row(3));
        info.set(
          facing ? [facing.x, facing.y, facing.z, MOUNTED_CLEARANCE_METRES + FACING_MARGIN_METRES] : [0, 0, 0, 0],
          row(4),
        );
        picture += shadowPictures(lamp);
      });
      uniforms.lampCount.value = shown.length;
      uniforms.roomInfo.value.needsUpdate = true;
    },
    /** The room at a point, by its index, or -1. */
    dispose() {
      uniforms.roomMap.value?.dispose();
      uniforms.roomNearOpenings.value?.dispose();
      uniforms.roomOpenings.value?.dispose();
      uniforms.bounceSpread.value?.dispose();
      uniforms.roomInfo.value.dispose();
    },
  };
};
