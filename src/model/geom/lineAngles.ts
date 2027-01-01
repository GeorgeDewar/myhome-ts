import type { LineItem } from "./lineMove";

type Point = { x: number; y: number };
type Side = {
  /** A unit vector along the line, away from where the lines meet. */
  direction: Point;
  length: number;
  halfWidth: number;
};

/** An angle between two lines that meet, of less than 180°. */
export type LineAngle = {
  /** Where their centrelines meet, in plan metres. */
  at: Point;
  /** The lines either side, the second clockwise from the first on the plan. */
  from: Side;
  to: Side;
  degrees: number;
  /** Whether it is a right angle, as nearly as positions in whole millimetres allow. */
  right: boolean;
};

// How near, in metres, a line's end must be to another to count as meeting it, as plans drawn by hand can miss slightly
const MEETS = 0.01;
// Angles that read the same to a tenth of a degree
const SAME_DEGREES = 0.05;
// How far rounding to whole millimetres can move a position, in metres
const ROUNDING = Math.SQRT1_2 / 1000;

const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** How far out an angle between two lines can be from their ends being whole millimetres, in degrees. */
const slack = (a: Side, b: Side) =>
  Math.max(SAME_DEGREES, ((ROUNDING / a.length + ROUNDING / b.length) * 180) / Math.PI);

/**
 * The angles between walls and fences wherever they meet, whether at their ends, where one ends partway along another
 * or where they cross. Only those under 180° are given, so a corner has one, for its inside, and lines that carry
 * straight on have none.
 */
export const lineAngles = (lines: readonly LineItem[]): LineAngle[] => {
  const segments = lines.map((line) => {
    const from = { x: line.from.x.metres, y: line.from.y.metres };
    const to = { x: line.to.x.metres, y: line.to.y.metres };
    const length = distance(from, to);
    const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    return { from, to, length, direction, halfWidth: line.width.metres / 2 };
  });
  const places: Point[] = [];
  const addPlace = (point: Point) => {
    if (!places.some((place) => distance(place, point) <= MEETS)) places.push(point);
  };
  for (const { from, to } of segments) {
    addPlace(from);
    addPlace(to);
  }
  segments.forEach((a, index) => {
    for (const b of segments.slice(index + 1)) {
      const turn = cross(a.direction, b.direction);
      if (Math.abs(turn) < 1e-6) continue;
      const offset = subtract(b.from, a.from);
      const alongA = cross(offset, b.direction) / turn;
      const alongB = cross(offset, a.direction) / turn;
      if (alongA < 0 || alongA > a.length || alongB < 0 || alongB > b.length) continue;
      addPlace({ x: a.from.x + a.direction.x * alongA, y: a.from.y + a.direction.y * alongA });
    }
  });

  return places.flatMap((at) => {
    const meeting = segments.flatMap((segment) => {
      const offset = subtract(at, segment.from);
      const along = dot(offset, segment.direction);
      const near =
        along >= -MEETS && along <= segment.length + MEETS && Math.abs(cross(segment.direction, offset)) <= MEETS;
      return near ? [{ ...segment, along }] : [];
    });
    const sides = meeting
      .flatMap((segment) => {
        const { along, length, direction, halfWidth } = segment;
        // A line that only reaches past another within its thickness ends there, as far as can be seen
        const hidden = Math.max(
          MEETS,
          ...meeting
            .filter((other) => other !== segment && Math.abs(cross(direction, other.direction)) > 0.5)
            .map((other) => other.halfWidth),
        );
        const back = { x: -direction.x, y: -direction.y };
        return [
          ...(length - along > hidden ? [{ direction, length, halfWidth }] : []),
          ...(along > hidden ? [{ direction: back, length, halfWidth }] : []),
        ];
      })
      .map((side) => ({ side, bearing: Math.atan2(side.direction.y, side.direction.x) }))
      .toSorted((a, b) => a.bearing - b.bearing);
    return sides.flatMap(({ side: from, bearing }, index): LineAngle[] => {
      const next = sides[(index + 1) % sides.length];
      const turn = next.bearing - bearing + (index === sides.length - 1 ? Math.PI * 2 : 0);
      const degrees = (turn * 180) / Math.PI;
      const tolerance = slack(from, next.side);
      // Lines over each other have no angle, and those that carry straight on, or the outside of a corner, aren't given
      if (degrees <= tolerance || degrees >= 180 - tolerance) return [];
      return [{ at, from, to: next.side, degrees, right: Math.abs(degrees - 90) <= tolerance }];
    });
  });
};
