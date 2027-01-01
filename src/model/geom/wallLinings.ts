import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { Room } from "../Room";
import { resolveWallLining, type Wall, type WallFace, type WallLining } from "../Wall";
import { openingRectangle } from "./openingLining";
import { exposedEnds } from "./wallFraming";
import { roomPolygon } from "./roomPolygon";

/**
 * A stretch of wall lining: where one room lines one face of a wall. Its outline is in plan metres. `from` and `to`
 * are how far along the wall it reaches, in metres from the wall's start, and `near` and `far` how far its faces are
 * from the wall's line.
 */
export type WallLiningPiece = {
  wall: Wall;
  /** The face it lines, or the free end of the wall it covers, across the wall's whole width and its linings. */
  face: WallFace | "start" | "end";
  room: Room;
  lining: WallLining;
  polygon: Polygon;
  from: number;
  to: number;
  near: number;
  far: number;
};

export const frame = (wall: Wall) => {
  const fromX = wall.from.x.metres;
  const fromY = wall.from.y.metres;
  const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
  const direction = { x: (wall.to.x.metres - fromX) / length, y: (wall.to.y.metres - fromY) / length };
  // Face A is on the side of the normal
  const normal = { x: -direction.y, y: direction.x };
  const at = (along: number, across: number): [number, number] => [
    fromX + direction.x * along + normal.x * across,
    fromY + direction.y * along + normal.y * across,
  ];
  return { length, direction, at, fromX, fromY };
};

/** A rectangle beside a wall, from `near` to `far` across it (positive towards face A), and `extension` past its ends. */
export const strip = (wall: Wall, near: number, far: number, extension: number, from?: number, to?: number): Ring => {
  const { length, at } = frame(wall);
  const start = from ?? -extension;
  const end = to ?? length + extension;
  return [at(start, near), at(end, near), at(end, far), at(start, far), at(start, near)];
};

const area = (ring: Ring) =>
  Math.abs(ring.reduce((sum, [x, y], index) => sum + x * (ring[(index + 1) % ring.length][1] - y), 0)) / 2;

// Slivers left by rounding where pieces meet, in square metres
export const MIN_AREA = 1e-7;

/**
 * The linings of a level's walls. Each room that has a lining lines the faces of its walls that are against it, out
 * from the framing by the lining's thickness. Every stretch is clipped to the room, less the framing of every wall on
 * the level, so that linings meet at corners and stop at other walls, and a face against several rooms takes each
 * room's lining where that room is. With `cutOpenings`, the openings are cut out of the outlines, as in plan.
 */
/** The plan area covered by the framing of a level's walls, other than virtual walls, or undefined if there are none. */
export const framingOutline = (walls: readonly Wall[]) => {
  const framed = walls.filter((wall) => !wall.virtual);
  if (framed.length === 0) return undefined;
  return union(
    [strip(framed[0], -framed[0].width.metres / 2, framed[0].width.metres / 2, framed[0].width.metres / 2)],
    ...framed
      .slice(1)
      .map((wall): Polygon => [strip(wall, -wall.width.metres / 2, wall.width.metres / 2, wall.width.metres / 2)]),
  );
};

/** The part of a room's area inside the faces of its wall framing, in plan metres. */
export const roomInterior = (room: Room, framing: ReturnType<typeof framingOutline>) => {
  const corners = roomPolygon(room);
  if (corners.length < 3) return [];
  const outline: Polygon = [[...corners.map(({ x, y }): [number, number] => [x, y]), [corners[0].x, corners[0].y]]];
  return framing ? difference(outline, framing) : [outline];
};

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export const boundsOf = (polygons: Polygon[]): Bounds => {
  const points = polygons.flat(2);
  return {
    minX: Math.min(...points.map(([x]) => x)),
    minY: Math.min(...points.map(([, y]) => y)),
    maxX: Math.max(...points.map(([x]) => x)),
    maxY: Math.max(...points.map(([, y]) => y)),
  };
};

export const overlaps = (a: Bounds, b: Bounds) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

/** `polygons` less those of `cuts` near them. */
const minus = (polygons: Polygon[], cuts: Polygon[]) => {
  if (polygons.length === 0) return polygons;
  const bounds = boundsOf(polygons);
  const near = cuts.filter((cut) => overlaps(boundsOf([cut]), bounds));
  return near.length > 0 ? difference(polygons, ...near) : polygons;
};

/** Lining or cladding worked out without `cutOpenings`, with its wall's openings as they are now cut out of it. */
export const cutPieceOpenings = <T extends Pick<WallLiningPiece, "wall" | "face" | "polygon" | "near" | "far">>(
  piece: T,
): T[] => {
  const { wall, face, polygon, near, far } = piece;
  if (face === "start" || face === "end" || wall.openings.length === 0) return [piece];
  const holes = wall.openings.map((opening): Polygon => {
    const { left, right } = openingRectangle(opening);
    return [strip(wall, Math.min(near, far) - 0.001, Math.max(near, far) + 0.001, 0, left, right)];
  });
  return difference(polygon, ...holes).map((part) => ({ ...piece, polygon: part }));
};

export const wallLiningPieces = (
  level: { walls: readonly Wall[]; rooms: readonly Room[] },
  { cutOpenings = false } = {},
): WallLiningPiece[] => {
  const framing = framingOutline(level.walls);
  if (!framing) return [];
  const pieces: WallLiningPiece[] = [];
  const framed = level.walls.filter((wall) => !wall.virtual);
  const exposed = new Map(framed.map((wall) => [wall, exposedEnds(wall, framed)]));
  for (const room of level.rooms) {
    if (room.outdoor) continue;
    const lining = resolveWallLining(room.defaultsScopes());
    if (!lining) continue;
    const inside = roomInterior(room, framing);
    if (inside.length === 0) continue;
    const thickness = lining.thickness.metres;
    // Its own walls, and those of other rooms that it is against, as where a virtual wall meets an outside corner
    const bounds = boundsOf(inside);
    // Once each, though an outline that runs along a wall and back lists it twice
    // Glazed walls aren't lined
    const own = [...new Set(room.walls)].filter((wall) => !wall.virtual && !wall.glazed);
    const others = level.walls.filter(
      (wall) =>
        !wall.virtual && !wall.glazed && !own.includes(wall) && overlaps(boundsOf([[strip(wall, -1, 1, 1)]]), bounds),
    );
    const walls = [...own, ...others];
    // The linings so far, starting with its own walls', which other walls' linings and ends only fill in around
    const lined: Polygon[] = [];
    // Far enough past a wall's ends to reach the lining of the walls it meets
    const extension = Math.max(...walls.map((wall) => wall.width.metres / 2)) + thickness;
    const add = (wall: Wall, face: WallLiningPiece["face"], found: Polygon[], near: number, far: number) => {
      const { direction, fromX, fromY } = frame(wall);
      for (const polygon of found) {
        if (area(polygon[0]) < MIN_AREA) continue;
        const along = polygon[0].map(([x, y]) => (x - fromX) * direction.x + (y - fromY) * direction.y);
        pieces.push({ wall, face, room, lining, polygon, from: Math.min(...along), to: Math.max(...along), near, far });
      }
    };
    for (const wall of walls) {
      const half = wall.width.metres / 2;
      for (const face of ["A", "B"] as const) {
        const sign = face === "A" ? 1 : -1;
        const near = sign * half;
        const far = sign * (half + thickness);
        let found = intersection([strip(wall, near, far, extension)], inside);
        if (!own.includes(wall)) found = minus(found, lined);
        lined.push(...found);
        if (cutOpenings && wall.openings.length > 0) {
          const holes = wall.openings.map((opening): Polygon => {
            const { left, right } = openingRectangle(opening);
            return [strip(wall, near - sign * 0.001, far + sign * 0.001, 0, left, right)];
          });
          found = difference(found, ...holes);
        }
        add(wall, face, found, near, far);
      }
    }
    // A wall's end that can show (see `exposedEnds`), past its outline in plan, is lined across where it faces into
    // the room and the faces' linings don't already cover it
    for (const wall of walls) {
      const half = wall.width.metres / 2;
      const across = half + thickness;
      const { length } = frame(wall);
      for (const [face, from, to] of [
        ["start", -half - thickness, -half],
        ["end", length + half, length + half + thickness],
      ] as const) {
        if (!exposed.get(wall)?.[face]) continue;
        let found = intersection([strip(wall, -across, across, 0, from, to)], inside);
        found = minus(found, lined);
        lined.push(...found);
        add(wall, face, found, -across, across);
      }
    }
  }
  return pieces;
};
