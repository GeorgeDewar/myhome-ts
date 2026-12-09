import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { Room } from "../Room";
import { resolveWallLining, type Wall, type WallFace, type WallLining } from "../Wall";
import { openingRectangle } from "./openingLining";
import { roomPolygon } from "./roomPolygon";

/**
 * A stretch of wall lining: where one room lines one face of a wall. Its outline is in plan metres. `from` and `to`
 * are how far along the wall it reaches, in metres from the wall's start, and `near` and `far` how far its faces are
 * from the wall's line.
 */
export type WallLiningPiece = {
  wall: Wall;
  face: WallFace;
  room: Room;
  lining: WallLining;
  polygon: Polygon;
  from: number;
  to: number;
  near: number;
  far: number;
};

const frame = (wall: Wall) => {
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
const strip = (wall: Wall, near: number, far: number, extension: number, from?: number, to?: number): Ring => {
  const { length, at } = frame(wall);
  const start = from ?? -extension;
  const end = to ?? length + extension;
  return [at(start, near), at(end, near), at(end, far), at(start, far), at(start, near)];
};

const area = (ring: Ring) =>
  Math.abs(ring.reduce((sum, [x, y], index) => sum + x * (ring[(index + 1) % ring.length][1] - y), 0)) / 2;

// Slivers left by rounding where pieces meet, in square metres
const MIN_AREA = 1e-7;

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

export const wallLiningPieces = (
  level: { walls: readonly Wall[]; rooms: readonly Room[] },
  { cutOpenings = false } = {},
): WallLiningPiece[] => {
  const framing = framingOutline(level.walls);
  if (!framing) return [];
  const pieces: WallLiningPiece[] = [];
  for (const room of level.rooms) {
    if (room.outdoor) continue;
    const lining = resolveWallLining(room.defaultsScopes());
    if (!lining) continue;
    const inside = roomInterior(room, framing);
    if (inside.length === 0) continue;
    const thickness = lining.thickness.metres;
    const walls = room.walls.filter((wall) => !wall.virtual);
    // Far enough past a wall's ends to reach the lining of the walls it meets
    const extension = Math.max(...walls.map((wall) => wall.width.metres / 2)) + thickness;
    for (const wall of walls) {
      const { direction, fromX, fromY } = frame(wall);
      const half = wall.width.metres / 2;
      for (const face of ["A", "B"] as const) {
        const sign = face === "A" ? 1 : -1;
        const near = sign * half;
        const far = sign * (half + thickness);
        let found = intersection([strip(wall, near, far, extension)], inside);
        if (cutOpenings && wall.openings.length > 0) {
          const holes = wall.openings.map((opening): Polygon => {
            const { left, right } = openingRectangle(opening);
            return [strip(wall, near - sign * 0.001, far + sign * 0.001, 0, left, right)];
          });
          found = difference(found, ...holes);
        }
        for (const polygon of found) {
          if (area(polygon[0]) < MIN_AREA) continue;
          const along = polygon[0].map(([x, y]) => (x - fromX) * direction.x + (y - fromY) * direction.y);
          pieces.push({
            wall,
            face,
            room,
            lining,
            polygon,
            from: Math.min(...along),
            to: Math.max(...along),
            near,
            far,
          });
        }
      }
    }
  }
  return pieces;
};
