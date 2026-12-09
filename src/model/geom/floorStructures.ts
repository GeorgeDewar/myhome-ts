import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { JsonColourRef } from "../json/Document";
import type { Level } from "../Level";
import type { FloorStructure } from "../levelStructure";
import type { Room } from "../Room";
import { roomPolygon } from "./roomPolygon";
import { framingOutline } from "./wallLinings";

/**
 * A room's floor structure, laid out in plan metres. Heights are in metres relative to the level's structural floor
 * surface, so they are negative: the decking reaches down from 0, and the joists hang below it.
 */
export type FloorStructurePiece = {
  room: Room;
  /** What the decking covers: the room's outline, and the wall framing it reaches under. */
  decking?: { outline: Polygon[]; bottom: number; colour: JsonColourRef };
  joists: { polygons: Polygon[]; top: number; bottom: number; colour: JsonColourRef };
};

const toPolygon = (corners: readonly { x: number; y: number }[]): Polygon => [
  [...corners.map(({ x, y }): [number, number] => [x, y]), [corners[0].x, corners[0].y]],
];

/**
 * Joists under an outline, as rectangles cut to it. They run in the structure's direction, measured anticlockwise on
 * screen from the plan's x axis, with their centres on lines spaced from the plan's origin, so that rooms with the same
 * settings line up.
 */
export const joistPolygons = (outline: Polygon, structure: FloorStructure): Polygon[] => {
  const angle = (structure.direction * Math.PI) / 180;
  // Plan y increases downwards on screen, so anticlockwise turns towards negative y
  const along = { x: Math.cos(angle), y: -Math.sin(angle) };
  const across = { x: Math.sin(angle), y: Math.cos(angle) };
  const points = outline[0];
  const project = (axis: { x: number; y: number }) => points.map(([x, y]) => x * axis.x + y * axis.y);
  const alongValues = project(along);
  const acrossValues = project(across);
  const start = Math.min(...alongValues) - 1;
  const end = Math.max(...alongValues) + 1;
  const spacing = structure.centreSpacing.metres;
  const half = structure.width.metres / 2;
  const first = Math.ceil((Math.min(...acrossValues) - half) / spacing);
  const last = Math.floor((Math.max(...acrossValues) + half) / spacing);
  const corner = (a: number, c: number): [number, number] => [a * along.x + c * across.x, a * along.y + c * across.y];
  const joists: Polygon[] = [];
  for (let index = first; index <= last; index++) {
    const centre = index * spacing;
    const rectangle: Ring = [
      corner(start, centre - half),
      corner(end, centre - half),
      corner(end, centre + half),
      corner(start, centre + half),
      corner(start, centre - half),
    ];
    joists.push(...intersection([rectangle], outline));
  }
  return joists;
};

type Point = { x: number; y: number };

/**
 * Where a room's floor can reach under its walls: a band outwards from each edge of its outline, which runs along a
 * wall's line, to that wall's far face. At the room's outside corners the bands reach past the corner to the far face
 * of the wall they meet, to fill the corner of the framing. `widths` are the widths of the walls along the edges, each
 * edge running from a corner to the next.
 */
const reach = (corners: readonly Point[], widths: readonly number[]): Polygon[] => {
  const count = corners.length;
  // Positive for corners anticlockwise in plan coordinates
  const turning = corners.reduce((sum, a, index) => {
    const b = corners[(index + 1) % count];
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  const sign = Math.sign(turning);
  const convex = (index: number) => {
    const before = corners[(index + count - 1) % count];
    const at = corners[index];
    const after = corners[(index + 1) % count];
    const cross = (at.x - before.x) * (after.y - at.y) - (at.y - before.y) * (after.x - at.x);
    return cross * sign > 1e-9;
  };
  return corners.map((a, index) => {
    const b = corners[(index + 1) % count];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    // Outwards, away from the room
    const out = { x: direction.y * sign, y: -direction.x * sign };
    const width = widths[index] / 2;
    const start = convex(index) ? widths[(index + count - 1) % count] / 2 : 0;
    const end = convex((index + 1) % count) ? widths[(index + 1) % count] / 2 : 0;
    const point = (along: number, across: number): [number, number] => [
      a.x + direction.x * along + out.x * across,
      a.y + direction.y * along + out.y * across,
    ];
    return [
      [point(-start, 0), point(length + end, 0), point(length + end, width), point(-start, width), point(-start, 0)],
    ];
  });
};

// Clipping fails on edges that nearly but don't quite meet, as where walls are worked out from different corners, so
// outlines are snapped to the nearest micrometre
const snap = (polygon: Polygon): Polygon =>
  polygon.map((ring) => ring.map(([x, y]): [number, number] => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));

const unionAll = (polygons: readonly Polygon[]) =>
  polygons.length === 0 ? [] : union(polygons[0], ...polygons.slice(1));

/**
 * Takes for each room in turn the part of the framing within its reach, if no other room has it, and returns what each
 * room took. The framing starts less the outlines of all the rooms in `rooms`, so that what is taken is under walls
 * with none of them on the far side.
 */
const claimFraming = (
  rooms: readonly { room: Room; outline: Polygon; reach: Polygon[] }[],
  framing: ReturnType<typeof framingOutline>,
) => {
  const claims = new Map<Room, Polygon[]>();
  if (!framing || rooms.length === 0) return claims;
  let spare = difference(framing.map(snap), ...rooms.map(({ outline }) => outline)).map(snap);
  for (const { room, reach: band } of rooms) {
    if (spare.length === 0) break;
    const taken = intersection(spare, unionAll(band.map(snap))).map(snap);
    if (taken.length === 0) continue;
    claims.set(room, taken);
    spare = difference(spare, taken).map(snap);
  }
  return claims;
};

/**
 * The floor structures of a level's rooms: decking from 0 down, and joists below it. A room's floor covers its outline,
 * which meets other rooms at the middle of the walls between them. Where a wall has no floor on its far side, the
 * floor runs under the whole wall to its far face: decking where the far side has no decking, such as outside or an
 * attic space, and joists where the far side has no floor structure. Joists that would rise into another room's
 * decking there, as an attic's without decking do, are cut back from it.
 */
export const floorStructurePieces = (level: Level): FloorStructurePiece[] => {
  try {
    return layOutFloors(level, framingOutline(level.walls));
  } catch {
    // If clipping fails all the same, floors cover their rooms' outlines alone, rather than not being drawn
    return layOutFloors(level, undefined);
  }
};

const layOutFloors = (level: Level, framing: ReturnType<typeof framingOutline>): FloorStructurePiece[] => {
  const widest = Math.max(0, ...level.walls.filter((wall) => !wall.virtual).map((wall) => wall.width.metres));
  const rooms = level.rooms.flatMap((room) => {
    const structure = room.floorStructure;
    if (!structure) return [];
    const corners = roomPolygon(room);
    if (corners.length < 3 || corners.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return [];
    // Each corner is where a wall meets the next, so the edge from it runs along the next wall; if any walls didn't
    // meet, the widest wall's width stands in for them all
    const { walls } = room;
    const widths =
      corners.length === walls.length
        ? corners.map((_, index) => walls[(index + 1) % walls.length].width.metres)
        : corners.map(() => widest);
    return [{ room, structure, outline: snap(toPolygon(corners)), reach: reach(corners, widths) }];
  });
  const deckingClaims = claimFraming(
    rooms.filter(({ structure }) => structure.decking),
    framing,
  );
  const joistClaims = claimFraming(rooms, framing);
  const bottoms = new Map(
    rooms.map(({ room, structure }) => [room, structure.decking ? -structure.decking.thickness.metres : 0]),
  );
  // Other rooms' decking reaching under a wall lower than the top of a room's joists
  const deckingAgainst = (room: Room, top: number) =>
    [...deckingClaims].flatMap(([other, claim]) =>
      other !== room && (bottoms.get(other) ?? 0) < top - 1e-9 ? claim : [],
    );
  return rooms.map(({ room, structure, outline }) => {
    const top = structure.decking ? -structure.decking.thickness.metres : 0;
    const decking = unionAll([outline, ...(deckingClaims.get(room) ?? [])]);
    // Where another room's decking reaches under a wall, it takes the place of the top of this room's joists, which
    // are cut back from there
    const others = deckingAgainst(room, top);
    const joisted = unionAll([outline, ...(joistClaims.get(room) ?? [])]);
    const joistOutline = others.length > 0 ? difference(joisted, ...others) : joisted;
    return {
      room,
      ...(structure.decking ? { decking: { outline: decking, bottom: top, colour: structure.decking.colour } } : {}),
      joists: {
        polygons: joistOutline.flatMap((polygon) => joistPolygons(polygon, structure)),
        top,
        bottom: top - structure.depth.metres,
        colour: structure.colour,
      },
    };
  });
};
