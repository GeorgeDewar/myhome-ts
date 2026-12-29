import type { Fence } from "../Fence";
import type { JsonPosition } from "../json/Document";
import type { Opening } from "../Opening";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { Distance } from "./Distance";
import { resizeOpening } from "./openingFit";
import { Point2D } from "./Point2D";
import { roomPolygon } from "./roomPolygon";

/** A wall or fence: anything with a straight centreline between two endpoints. */
export type LineItem = Wall | Fence;
export type LineEnd = "start" | "end";

export type LineMove =
  /** Moves one end to a position, in millimetres. */
  | { kind: "end"; item: LineItem; end: LineEnd; position: JsonPosition }
  /**
   * Moves the whole line by an offset, in millimetres. With `perpendicular`, joined lines keep their directions where
   * they can, their ends sliding to meet the line's new position. One at an angle turns instead, where another joined
   * there is square to the line, as sliding would take it away from both.
   */
  | { kind: "translate"; item: LineItem; delta: JsonPosition; perpendicular?: boolean };

export type LineMoveOptions = {
  /** Leaves joined ends behind instead of moving them with the line. */
  detach?: boolean;
};

export type LineChange = {
  item: LineItem;
  start: JsonPosition;
  end: JsonPosition;
  /** New distances along the wall for its openings, in millimetres, keeping them clear of the end that moves, and new widths. */
  openings: { opening: Opening; distanceAlongWall: number; width?: number }[];
};

type Point = { x: number; y: number };

// Adding zero turns -0 into 0
const millimetres = (point: Point2D): JsonPosition => [
  Math.round(point.x.metres * 1000) + 0,
  Math.round(point.y.metres * 1000) + 0,
];
const same = (a: JsonPosition, b: JsonPosition) => a[0] === b[0] && a[1] === b[1];
const length = (start: JsonPosition, end: JsonPosition) => Math.hypot(end[0] - start[0], end[1] - start[1]);
const isWall = (item: LineItem): item is Wall => "openings" in item;

// How far from square two lines can be, as one drawn slightly out of square still counts
const SQUARE_COSINE = Math.sin((2 * Math.PI) / 180);

/** Whether two directions are about square to each other. */
export const isSquare = (a: Point, b: Point) =>
  Math.abs(a.x * b.x + a.y * b.y) <= SQUARE_COSINE * Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);

// Where the infinite lines through two segments cross, or undefined when they are parallel.
const lineIntersection = (a: Point, b: Point, c: Point, d: Point): Point | undefined => {
  const denominator = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(denominator) < 1e-9 * Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(c.x - d.x, c.y - d.y)) {
    return undefined;
  }
  const determinantA = a.x * b.y - a.y * b.x;
  const determinantB = c.x * d.y - c.y * d.x;
  return {
    x: (determinantA * (c.x - d.x) - (a.x - b.x) * determinantB) / denominator,
    y: (determinantA * (c.y - d.y) - (a.y - b.y) * determinantB) / denominator,
  };
};

const toPoint = ([x, y]: JsonPosition): Point => ({ x, y });

/**
 * Works out the new endpoints of a line and of the lines joined to it, and where the openings of affected walls go.
 * Lines are joined where their endpoints are at exactly the same position; `candidates` are the lines that may be
 * joined (the walls on the same level, or the fences). Openings keep their distances from the end of their wall that
 * isn't moving.
 */
export const planLineMove = (
  candidates: readonly LineItem[],
  move: LineMove,
  options: LineMoveOptions = {},
): LineChange[] => {
  const ends = new Map<LineItem, { start: JsonPosition; end: JsonPosition }>();
  const current = (item: LineItem) => ends.get(item) ?? { start: millimetres(item.from), end: millimetres(item.to) };
  const setEnd = (item: LineItem, end: LineEnd, position: JsonPosition) => {
    const next = { ...current(item) };
    next[end] = position;
    ends.set(item, next);
  };
  // Every end of another line at the given position
  const joinedAt = (position: JsonPosition) =>
    options.detach
      ? []
      : candidates.flatMap((other) =>
          other === move.item
            ? []
            : (["start", "end"] as const)
                .filter((end) => same(current(other)[end], position))
                .map((end) => ({ item: other, end })),
        );

  const original = current(move.item);
  if (move.kind === "end") {
    const joined = joinedAt(original[move.end]);
    setEnd(move.item, move.end, move.position);
    joined.forEach(({ item, end }) => setEnd(item, end, move.position));
  } else {
    const shift = (position: JsonPosition): JsonPosition => [position[0] + move.delta[0], position[1] + move.delta[1]];
    const joined = (["start", "end"] as const).map((end) => joinedAt(original[end]));
    const moved = { start: shift(original.start), end: shift(original.end) };
    ends.set(move.item, moved);
    const squareToMoved = (item: LineItem) => {
      const [line, other] = [original, current(item)].map(({ start, end }) => ({
        x: end[0] - start[0],
        y: end[1] - start[1],
      }));
      return isSquare(line, other);
    };
    const turning = joined.flatMap((atEnd) => {
      const square = atEnd.filter(({ item }) => squareToMoved(item));
      return square.length === 0 ? [] : atEnd.filter((other) => !square.includes(other));
    });
    joined.flat().forEach((join) => {
      const { item, end } = join;
      const other = current(item);
      const fixed = other[end === "start" ? "end" : "start"];
      const crossing =
        move.perpendicular &&
        !turning.includes(join) &&
        lineIntersection(toPoint(other.start), toPoint(other.end), toPoint(moved.start), toPoint(moved.end));
      const position: JsonPosition = crossing
        ? [Math.round(crossing.x) + 0, Math.round(crossing.y) + 0]
        : shift(other[end]);
      // Sliding to the crossing would turn the joined line back on itself, so move its end with the line instead
      const reversed =
        crossing &&
        (other[end][0] - fixed[0]) * (position[0] - fixed[0]) + (other[end][1] - fixed[1]) * (position[1] - fixed[1]) <=
          0;
      setEnd(item, end, reversed ? shift(other[end]) : position);
    });
  }

  return [...ends].map(([item, next]) => {
    const before = { start: millimetres(item.from), end: millimetres(item.to) };
    const startMoved = !same(before.start, next.start);
    const endMoved = !same(before.end, next.end);
    const oldLength = length(before.start, before.end);
    const newLength = length(next.start, next.end);
    const openings = isWall(item)
      ? item.openings.flatMap((opening) => {
          const distance = opening.distanceAlongWall.toJson();
          // Only the start moved, so keep the distance from the end
          const distanceAlongWall = startMoved && !endMoved ? Math.round(newLength - (oldLength - distance)) : distance;
          return distanceAlongWall === distance ? [] : [{ opening, distanceAlongWall }];
        })
      : [];
    return { item, ...next, openings };
  });
};

const fitsWall = (wallLength: number, distanceAlongWall: number, width: number) =>
  distanceAlongWall - width / 2 >= -0.5 && distanceAlongWall + width / 2 <= wallLength + 0.5;

/** Why the changes can't be made, or undefined if they can. */
export const lineChangesError = (changes: readonly LineChange[], rooms: readonly Room[]): string | undefined => {
  for (const change of changes) {
    if (length(change.start, change.end) === 0) return "A wall or fence can't be shortened to nothing.";
    if (!isWall(change.item)) continue;
    const wall = change.item;
    const oldLength = length(millimetres(wall.from), millimetres(wall.to));
    const newLength = length(change.start, change.end);
    for (const opening of wall.openings) {
      const width = opening.width.toJson();
      const before = opening.distanceAlongWall.toJson();
      const changed = change.openings.find((candidate) => candidate.opening === opening);
      const after = changed?.distanceAlongWall ?? before;
      // Openings that already overhang their wall are left alone
      if (fitsWall(oldLength, before, width) && !fitsWall(newLength, after, changed?.width ?? width)) {
        return "An opening would no longer fit on its wall.";
      }
    }
  }
  const changed = new Set(changes.map((change) => change.item));
  const affected = rooms.filter((room) => room.walls.some((wall) => changed.has(wall)));
  const cornersBefore = affected.map((room) => roomPolygon(room).length);
  const restore = applyLineChanges(changes);
  try {
    const index = affected.findIndex((room, i) => roomPolygon(room).length < cornersBefore[i]);
    if (index >= 0) {
      return `Room '${affected[index].name}' would lose a corner where two of its walls became parallel.`;
    }
  } finally {
    restore();
  }
  return undefined;
};

/**
 * Where the measurements taken from a wall are along it after a change. Like openings, they keep their distance from the
 * end that isn't moving.
 */
const movedMeasurements = (change: LineChange) => {
  const { item } = change;
  if (!isWall(item)) return [];
  const before = { start: millimetres(item.from), end: millimetres(item.to) };
  if (same(before.start, change.start) || !same(before.end, change.end)) return [];
  const lengthened = length(change.start, change.end) - length(before.start, before.end);
  return (item.level?.measurements ?? []).flatMap((measurement) => {
    const along = measurement.distanceAlongWall;
    return measurement.from.wall !== item || along === undefined
      ? []
      : [
          {
            measurement,
            before: along,
            distanceAlongWall: Math.max(Math.min(0, along), Math.round(along + lengthened)),
          },
        ];
  });
};

/** Applies the changes to the model, without notifying anything, and returns a function that undoes them. */
export const applyLineChanges = (changes: readonly LineChange[]) => {
  const measurements = changes.flatMap(movedMeasurements);
  const previous = changes.map((change) => ({
    item: change.item,
    from: change.item.from,
    to: change.item.to,
    openings: change.openings.map(({ opening }) => ({ opening, distanceAlongWall: opening.distanceAlongWall })),
  }));
  const resized: (() => void)[] = [];
  for (const change of changes) {
    change.item.from = Point2D.fromJson(change.start);
    change.item.to = Point2D.fromJson(change.end);
    for (const { opening, distanceAlongWall, width } of change.openings) {
      if (width !== undefined) resized.push(resizeOpening(opening, width));
      opening.distanceAlongWall = Distance.fromJson(distanceAlongWall);
    }
  }
  for (const { measurement, distanceAlongWall } of measurements) measurement.distanceAlongWall = distanceAlongWall;
  return () => {
    for (const restore of resized) restore();
    for (const { measurement, before } of measurements) measurement.distanceAlongWall = before;
    for (const { item, from, to, openings } of previous) {
      item.from = from;
      item.to = to;
      for (const { opening, distanceAlongWall } of openings) opening.distanceAlongWall = distanceAlongWall;
    }
  };
};
