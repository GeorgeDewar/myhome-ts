import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { Level } from "../Level";
import type { FloorCovering } from "../levelStructure";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { openingRectangle } from "./openingLining";
import { roomPolygon } from "./roomPolygon";
import { framingOutline, roomInterior, wallLiningPieces, type WallLiningPiece } from "./wallLinings";

/**
 * A room's floor covering: its outline in plan metres, and its bottom, the room's structural floor surface, and top, in
 * metres above the level's.
 */
export type FloorCoveringPiece = {
  room: Room;
  covering: FloorCovering;
  polygons: Polygon[];
  bottom: number;
  top: number;
};

type Point = [number, number];

// How far a doorway's part reaches past the wall's finished face, so that it joins the rest
const OVERLAP = 1e-3;
const EPSILON = 1e-6;

// As for floors, outlines are snapped to the nearest micrometre so that clipping doesn't fail on edges that nearly meet
const snap = (polygon: Polygon): Polygon =>
  polygon.map((ring) => ring.map(([x, y]): Point => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));

/** The strips across a wall, `reach` either side of its line, of its openings that come down below a height. */
const doorways = (wall: Wall, below: number, reach: number): Polygon[] => {
  const fromX = wall.from.x.metres;
  const fromY = wall.from.y.metres;
  const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
  if (wall.virtual || length === 0) return [];
  const along: Point = [(wall.to.x.metres - fromX) / length, (wall.to.y.metres - fromY) / length];
  const at = (distance: number, offset: number): Point => [
    fromX + along[0] * distance - along[1] * offset,
    fromY + along[1] * distance + along[0] * offset,
  ];
  return wall.openings.flatMap((opening): Polygon[] => {
    const { left, right, bottom } = openingRectangle(opening);
    const from = Math.max(0, left);
    const to = Math.min(length, right);
    if (bottom > below - EPSILON || to - from < EPSILON) return [];
    const ring: Ring = [at(from, -reach), at(to, -reach), at(to, reach), at(from, reach), at(from, -reach)];
    return [[ring]];
  });
};

/**
 * The floor coverings of a level's indoor rooms. Each covers the room inside the wall framing and its own wall linings,
 * running under the skirting, and carries on through doorways to the room's outline, which is the line of the wall, where
 * it meets the next room's. A doorway is any opening that comes down below the covering's top.
 * The level's wall linings can be passed in if they have been worked out already.
 */
export const floorCoveringPieces = (level: Level, linings?: readonly WallLiningPiece[]): FloorCoveringPiece[] => {
  const covered = level.rooms.flatMap((room) => {
    const covering = room.floorCovering;
    return covering ? [{ room, covering }] : [];
  });
  if (covered.length === 0) return [];
  const framing = framingOutline(level.walls);
  const liningPieces = linings ?? wallLiningPieces(level);
  return covered.flatMap(({ room, covering }) => {
    const bottom = 0 - room.floorOffset.metres;
    const top = bottom + covering.thickness.metres;
    let polygons = roomInterior(room, framing).map(snap);
    if (polygons.length === 0) return [];
    // If clipping fails, the covering is as far as it got
    try {
      const own = liningPieces.filter((piece) => piece.room === room);
      if (own.length > 0) polygons = difference(polygons, ...own.map((piece) => snap(piece.polygon)));
      const lined = Math.max(0, ...own.map(({ lining }) => lining.thickness.metres));
      const strips = [...new Set(room.walls)].flatMap((wall) =>
        doorways(wall, top, wall.width.metres / 2 + lined + OVERLAP),
      );
      if (strips.length > 0) {
        const corners = roomPolygon(room).map(({ x, y }): Point => [x, y]);
        const outline = snap([[...corners, corners[0]]]);
        polygons = union(polygons, ...strips.flatMap((strip) => intersection(outline, snap(strip))).map(snap));
      }
    } catch {
      // Kept as it is
    }
    return polygons.length > 0 ? [{ room, covering, polygons, bottom, top }] : [];
  });
};
