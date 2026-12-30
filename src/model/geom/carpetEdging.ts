import { intersection, type Polygon } from "polygon-clipping";
import type { Room } from "../Room";
import type { CoveringEnd, FloorCoveringPiece } from "./floorCoverings";
import { pointInPolygon, roomPolygon } from "./roomPolygon";

/**
 * A strip of the metal edging that holds down the edge of a carpet where it meets a bare floor or another covering. It
 * runs from `from` to `to` in plan metres, along the line where they meet, with the carpet on its left if `carpetLeft`,
 * as seen going along it with x to the right and y up. The heights are in metres above the level's.
 */
export type CarpetEdging = {
  /** The room with the carpet. */
  room: Room;
  from: Point;
  to: Point;
  carpetLeft: boolean;
  carpetTop: number;
  /** The top of the floor beyond the carpet. */
  floorTop: number;
};

type Point = [number, number];

/** A part of an edge of a room's outline, as distances along it, and where a carpet ends if not on it. */
type Run = { from: number; to: number; end?: CoveringEnd };

/** How far the edging reaches over the carpet, and over the floor beyond it, in metres. */
export const EDGING_OVER_CARPET = 0.012;
export const EDGING_OVER_FLOOR = 0.026;
// How thick the metal is over the carpet, and at its far edge
const LIP = 0.002;
const FAR_EDGE = 0.001;

// How far to either side of the line to look for what is there, in metres
const PROBE = 0.005;
const EPSILON = 1e-6;

/** The edging's section: how far each corner is from the line, positive away from the carpet, and its height. */
export const edgingProfile = ({ carpetTop, floorTop }: Pick<CarpetEdging, "carpetTop" | "floorTop">): Point[] => [
  [-EDGING_OVER_CARPET, carpetTop],
  [-EDGING_OVER_CARPET + LIP, carpetTop + LIP],
  [0, carpetTop + LIP],
  [EDGING_OVER_FLOOR, floorTop + FAR_EDGE],
  [EDGING_OVER_FLOOR, floorTop],
  [0, floorTop],
  [0, carpetTop],
];

/** The edging's outline from above. */
export const edgingOutline = ({ from, to, carpetLeft }: CarpetEdging): Polygon => {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const side = carpetLeft ? 1 : -1;
  const across: Point = [(-(to[1] - from[1]) / length) * side, ((to[0] - from[0]) / length) * side];
  const at = ([x, y]: Point, by: number): Point => [x + across[0] * by, y + across[1] * by];
  const first = at(from, EDGING_OVER_CARPET);
  return [[first, at(to, EDGING_OVER_CARPET), at(to, -EDGING_OVER_FLOOR), at(from, -EDGING_OVER_FLOOR), first]];
};

/**
 * The edging of a level's carpets, from its floor coverings. A covering reaches its room's outline only in doorways and
 * along virtual walls, so where a carpet does, it meets what is in the room beyond. In a doorway where the covering ends
 * before or past the outline, the edging is moved there. Two carpets are joined with no
 * edging. Nor is there any against an outdoor room, an attic space or no room at all, where the carpet ends at a door's
 * sill, or at a step down, along a virtual wall or at the far face of a doorway.
 */
export const carpetEdgings = (pieces: readonly FloorCoveringPiece[]): CarpetEdging[] => {
  const carpets = pieces.filter(({ covering }) => covering.type === "carpet");
  const rooms = (carpets[0]?.room.level?.rooms ?? []).map((room) => ({ room, corners: roomPolygon(room) }));
  return carpets.flatMap((carpet) => {
    const { room, bottom, top } = carpet;
    const corners = roomPolygon(room);
    return corners.flatMap((start, index): CarpetEdging[] => {
      const end = corners[(index + 1) % corners.length];
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      if (length < EPSILON) return [];
      const along: Point = [(end.x - start.x) / length, (end.y - start.y) / length];
      const at = (distance: number, left: number): Point => [
        start.x + along[0] * distance - along[1] * left,
        start.y + along[1] * distance + along[0] * left,
      ];
      const [middleX, middleY] = at(length / 2, PROBE);
      const carpetLeft = pointInPolygon({ x: middleX, y: middleY }, corners);
      const inside = carpetLeft ? 1 : -1;
      const distanceTo = ([x, y]: Point) => (x - start.x) * along[0] + (y - start.y) * along[1];

      // Where the carpet reaches the line, from a narrow band just inside it
      const band: Polygon = [[at(0, 0), at(length, 0), at(length, inside * PROBE), at(0, inside * PROBE), at(0, 0)]];
      let reached: Polygon[];
      try {
        reached = intersection([band], carpet.polygons);
      } catch {
        return [];
      }
      const isOnLine = ([x, y]: Point) => Math.abs((x - start.x) * -along[1] + (y - start.y) * along[0]) < PROBE / 10;
      // The doorways along the line where the carpet ends elsewhere
      const moved = carpet.ends.flatMap((end): Run[] => {
        if (!isOnLine(end.from) || !isOnLine(end.to)) return [];
        const [a, b] = [distanceTo(end.from), distanceTo(end.to)];
        const [from, to] = [Math.max(0, Math.min(a, b)), Math.min(length, Math.max(a, b))];
        return to - from < EPSILON ? [] : [{ from, to, end }];
      });
      const runs = reached.flatMap(([outer]): Run[] => {
        const onLine = outer.filter(isOnLine).map(distanceTo);
        return onLine.length < 2 ? [] : [{ from: Math.min(...onLine), to: Math.max(...onLine) }];
      });
      return [...runs, ...moved].flatMap(({ from, to, end: movedTo }) => {
        // The room beyond can change along the line, at one of its corners
        const changes = [
          ...rooms.flatMap((other) => other.corners.map(({ x, y }) => distanceTo([x, y]))),
          ...moved.flatMap((run) => [run.from, run.to]),
        ].filter((distance) => distance > from + EPSILON && distance < to - EPSILON);
        const stops = [from, ...changes.sort((a, b) => a - b), to];
        const spans: { from: number; to: number; floorTop: number }[] = [];
        for (let stop = 1; stop < stops.length; stop++) {
          const [near, far] = [stops[stop - 1], stops[stop]];
          if (far - near < EPSILON) continue;
          const middle = (near + far) / 2;
          if (!movedTo && moved.some((run) => middle > run.from && middle < run.to)) continue;
          const [x, y] = at(middle, -inside * PROBE);
          const beyond = rooms.find((other) => other.room !== room && pointInPolygon({ x, y }, other.corners))?.room;
          if (!beyond || beyond.makesFacesExterior || beyond.floorCovering?.type === "carpet") continue;
          const isLevel = Math.abs(beyond.floorOffset.metres + bottom) < EPSILON;
          // In a doorway to a lower room, the carpet's own floor carries on to the wall's far face
          if (!isLevel && isAlongVirtualWall(room, at(middle, 0))) continue;
          if (!isLevel && movedTo && movedTo.floorBeyond < EDGING_OVER_FLOOR) continue;
          const floorTop = bottom + (isLevel ? (beyond.floorCovering?.thickness.metres ?? 0) : 0);
          const last = spans.at(-1);
          if (last && near - last.to < EPSILON && Math.abs(last.floorTop - floorTop) < EPSILON) last.to = far;
          else spans.push({ from: near, to: far, floorTop });
        }
        const [shiftX, shiftY] = movedTo?.shift ?? [0, 0];
        const place = (distance: number): Point => {
          const [x, y] = at(distance, 0);
          return [x + shiftX, y + shiftY];
        };
        return spans.map((span) => ({
          room,
          from: place(span.from),
          to: place(span.to),
          carpetLeft,
          carpetTop: top,
          floorTop: span.floorTop,
        }));
      });
    });
  });
};

const isAlongVirtualWall = (room: Room, [x, y]: Point) =>
  room.walls.some((wall) => {
    if (!wall.virtual) return false;
    const [fromX, fromY, toX, toY] = [wall.from.x, wall.from.y, wall.to.x, wall.to.y].map(({ metres }) => metres);
    const length = Math.hypot(toX - fromX, toY - fromY);
    const along = ((x - fromX) * (toX - fromX) + (y - fromY) * (toY - fromY)) / length;
    const off = Math.abs((x - fromX) * (toY - fromY) - (y - fromY) * (toX - fromX)) / length;
    return off < PROBE && along > 0 && along < length;
  });
