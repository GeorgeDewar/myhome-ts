import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { Level } from "../Level";
import type { FloorCovering } from "../levelStructure";
import type { Opening } from "../Opening";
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
  /** Where it ends in doorways, other than on the wall's line. */
  ends: CoveringEnd[];
};

/** Where a covering ends in a doorway, before or past the wall's line. */
export type CoveringEnd = {
  /** The part of the wall's line across the doorway, in plan metres. */
  from: Point;
  to: Point;
  /** From there to where the covering ends. */
  shift: Point;
  /** How much further the doorway's floor goes, to the wall's far face, in metres. */
  floorBeyond: number;
};

type Point = [number, number];

// How far a doorway's part reaches past the wall's finished face, so that it joins the rest
const OVERLAP = 1e-3;
const EPSILON = 1e-6;

// As for floors, outlines are snapped to the nearest micrometre so that clipping doesn't fail on edges that nearly meet
const snap = (polygon: Polygon): Polygon =>
  polygon.map((ring) => ring.map(([x, y]): Point => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));

/** A doorway's extent along its wall, with `at` giving plan points from a distance along it and an offset to its left. */
type Doorway = { opening: Opening; from: number; to: number; at: (distance: number, offset: number) => Point };

/** A wall's openings that come down below a height. */
const doorways = (wall: Wall, below: number): Doorway[] => {
  const fromX = wall.from.x.metres;
  const fromY = wall.from.y.metres;
  const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
  if (wall.virtual || length === 0) return [];
  const along: Point = [(wall.to.x.metres - fromX) / length, (wall.to.y.metres - fromY) / length];
  const at = (distance: number, offset: number): Point => [
    fromX + along[0] * distance - along[1] * offset,
    fromY + along[1] * distance + along[0] * offset,
  ];
  return wall.openings.flatMap((opening): Doorway[] => {
    const { left, right, bottom } = openingRectangle(opening);
    const from = Math.max(0, left);
    const to = Math.min(length, right);
    if (bottom > below - EPSILON || to - from < EPSILON) return [];
    return [{ opening, from, to, at }];
  });
};

/** The strip across a doorway between two offsets from its wall's line. */
const strip = ({ at }: Doorway, from: number, to: number, near: number, far: number): Polygon => {
  const ring: Ring = [at(from, near), at(to, near), at(to, far), at(from, far), at(from, near)];
  return snap([ring]);
};

/**
 * A room's covering in a doorway: as far as the wall's line, which is the room's outline, or else short of it or past
 * it to where the opening has its floor covering boundary.
 */
const inDoorway = (room: Room, outline: Polygon, doorway: Doorway, reach: number) => {
  const { opening, from, to, at } = doorway;
  const upToLine = intersection(outline, strip(doorway, from, to, -reach, reach)).map(snap);
  const boundary = opening.floorBoundaryOffset();
  const face = (["A", "B"] as const).find(
    (candidate) => opening.wall?.roomAgainst(candidate, opening.distanceAlongWall.metres) === room,
  );
  if (Math.abs(boundary) < EPSILON || !face || upToLine.length === 0) return { polygons: upToLine, ends: [] };
  // Positive towards the room
  const side = face === "A" ? 1 : -1;
  const [origin, unit] = [at(0, 0), at(1, 0)];
  const along: Point = [unit[0] - origin[0], unit[1] - origin[1]];
  const onLine = upToLine
    .flat(2)
    .map(([x, y]) => [x - origin[0], y - origin[1]])
    .filter(([x, y]) => Math.abs(x * along[1] - y * along[0]) < 10 * EPSILON)
    .map(([x, y]) => x * along[0] + y * along[1]);
  if (onLine.length < 2) return { polygons: upToLine, ends: [] };
  const [near, far] = [Math.min(...onLine), Math.max(...onLine)];
  const polygons =
    boundary * side > 0
      ? intersection(upToLine, strip(doorway, from, to, boundary, side * reach))
      : union(upToLine, strip(doorway, near, far, 0, boundary));
  const [shiftedX, shiftedY] = at(0, boundary);
  const end: CoveringEnd = {
    from: at(near, 0),
    to: at(far, 0),
    shift: [shiftedX - origin[0], shiftedY - origin[1]],
    floorBeyond: opening.faceOffset(face === "A" ? "B" : "A") + side * boundary,
  };
  return { polygons: polygons.map(snap), ends: [end] };
};

/**
 * The floor coverings of a level's indoor rooms. Each covers the room inside the wall framing and its own wall linings,
 * running under the skirting, and carries on through doorways to where it meets the next room's: the opening's floor
 * covering boundary, or the line of the wall. A doorway is any opening that comes down below the covering's top.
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
    let ends: CoveringEnd[] = [];
    // If clipping fails, the covering is as far as it got
    try {
      const own = liningPieces.filter((piece) => piece.room === room);
      if (own.length > 0) polygons = difference(polygons, ...own.map((piece) => snap(piece.polygon)));
      const lined = Math.max(0, ...own.map(({ lining }) => lining.thickness.metres));
      const corners = roomPolygon(room).map(({ x, y }): Point => [x, y]);
      const outline = snap([[...corners, corners[0]]]);
      const parts = [...new Set(room.walls)].flatMap((wall) =>
        doorways(wall, top).map((doorway) =>
          inDoorway(room, outline, doorway, wall.width.metres / 2 + lined + OVERLAP),
        ),
      );
      if (parts.length > 0) {
        polygons = union(polygons, ...parts.flatMap((part) => part.polygons));
        ends = parts.flatMap((part) => part.ends);
      }
    } catch {
      // Kept as it is
    }
    return polygons.length > 0 ? [{ room, covering, polygons, bottom, top, ends }] : [];
  });
};
