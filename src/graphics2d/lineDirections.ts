import type { LineItem } from "../model/geom/lineMove";
import { itemPhrase } from "../model/itemNames";
import { toPoint } from "./renderPolygons";

type Point = { x: number; y: number };

/** What shows why a line went the way it did: the line it is parallel or square to, and where they meet squarely. */
export type DirectionGuide =
  { kind: "reference"; from: Point; to: Point } | { kind: "square"; at: Point; along: Point; across: Point };

/** A way for a line to go from a fixed point so that it is parallel or square to another line. */
type Direction = {
  /** The end that stays where it is. */
  pivot: Point;
  /** A unit vector from the pivot. */
  direction: Point;
  relation: "parallel" | "square";
  line: LineItem;
  /** Whether the other line passes through the pivot. */
  meets: boolean;
};

export type DirectionSnap = {
  pivot: Point;
  direction: Point;
  /** How far along the direction the end goes, when that is settled too; otherwise it can snap along it. */
  along?: number;
  guides: DirectionGuide[];
  /** What it snapped to, such as "Parallel to South fence". */
  note: string;
};

/** How far away, in metres, a line can be and still be snapped parallel or square to. */
const NEARBY = 3;
// Ends are whole millimetres, so lines that meet or agree may be out by about this much, in metres
const ROUNDING = 0.0015;
// For the same reason, short walls that are meant to be square can be out by about this much
const SQUARE_TOLERANCE = Math.sin((0.15 * Math.PI) / 180);
const ROUGHLY_PARALLEL = Math.sin((5 * Math.PI) / 180);
const ANGLE_STEP = Math.PI / 12;
// Of directions this close together at the end being dragged, as a share of the snapping distance, the likeliest is used
const TOO_CLOSE = 0.3;

const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Point) => {
  const length = Math.hypot(a.x, a.y);
  return { x: a.x / length, y: a.y / length };
};

const ends = (line: LineItem) => ({ from: toPoint(line.from), to: toPoint(line.to) });

const distanceToSegment = (point: Point, { from, to }: { from: Point; to: Point }) => {
  const span = subtract(to, from);
  const t = Math.max(0, Math.min(1, dot(subtract(point, from), span) / dot(span, span)));
  return distance(point, { x: from.x + span.x * t, y: from.y + span.y * t });
};

/** The building a line is part of, or undefined for a fence. */
const structure = (line: LineItem) => ("openings" in line ? line.level?.building : undefined);

/**
 * The lines of other buildings, and fences, that a line from `from` to `to` runs beside, with nothing else parallel in
 * between. It is likelier to be meant parallel to these than square to the rest of its own building.
 */
const besideOther = (item: LineItem, from: Point, to: Point, lines: readonly LineItem[]) => {
  const direction = unit(subtract(to, from));
  const length = distance(from, to);
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const beside = lines.flatMap((line) => {
    const segment = ends(line);
    const along = unit(subtract(segment.to, segment.from));
    if (Math.abs(cross(direction, along)) > ROUGHLY_PARALLEL) return [];
    const [a, b] = [segment.from, segment.to].map((point) => dot(subtract(point, from), direction));
    if (Math.max(a, b) <= 0 || Math.min(a, b) >= length) return [];
    // Measured the same way whichever way the other line runs
    const offset = cross(subtract(segment.from, middle), along) * Math.sign(dot(along, direction));
    return [{ line, offset }];
  });
  return new Set(
    beside
      .filter(
        ({ line, offset }) =>
          structure(line) !== structure(item) &&
          !beside.some(
            (other) =>
              Math.sign(other.offset) === Math.sign(offset) &&
              Math.abs(other.offset) < Math.abs(offset) &&
              structure(other.line) === structure(item),
          ),
      )
      .map(({ line }) => line),
  );
};

/** The ways from `pivot` towards `end` that are parallel or square to the given lines, likeliest first. */
const directionsTowards = (pivot: Point, end: Point, lines: readonly LineItem[], item?: LineItem): Direction[] => {
  const towards = subtract(end, pivot);
  const beside = item ? besideOther(item, pivot, end, lines) : new Set<LineItem>();
  return lines
    .flatMap((line) => {
      const segment = ends(line);
      const meets = distanceToSegment(pivot, segment) <= ROUNDING;
      const away = meets
        ? 0
        : Math.min(
            distanceToSegment(pivot, segment),
            distanceToSegment(end, segment),
            distanceToSegment(segment.from, { from: pivot, to: end }),
            distanceToSegment(segment.to, { from: pivot, to: end }),
          );
      if (away > NEARBY) return [];
      const along = unit(subtract(segment.to, segment.from));
      return (["parallel", "square"] as const).map((relation) => {
        const axis = relation === "parallel" ? along : { x: -along.y, y: along.x };
        const sign = dot(towards, axis) < 0 ? -1 : 1;
        const rank =
          relation === "parallel" && beside.has(line) ? 0 : meets && relation === "square" ? 1 : meets ? 2 : 3;
        const direction = { x: axis.x * sign, y: axis.y * sign };
        return { pivot, direction, relation, line, meets, rank, away };
      });
    })
    .toSorted((a, b) => a.rank - b.rank || a.away - b.away);
};

/** How far a point is to the side of a direction, or infinitely far when it is behind it or too close to its start. */
const offDirection = (point: Point, { pivot, direction }: { pivot: Point; direction: Point }, tolerance: number) => {
  const offset = subtract(point, pivot);
  return dot(offset, direction) <= tolerance ? Infinity : Math.abs(cross(direction, offset));
};

/**
 * The direction that the cursor is within reach of. Of those too close together to choose between, the likeliest is
 * used. Undefined when a multiple of 15° is clearly nearer.
 */
const chooseDirection = (directions: readonly Direction[], pivot: Point, cursor: Point, tolerance: number) => {
  const reachable = directions
    .map((direction) => ({ direction, off: offDirection(cursor, direction, tolerance) }))
    .filter(({ off }) => off <= tolerance);
  const offset = subtract(cursor, pivot);
  const angle = Math.round(Math.atan2(offset.y, offset.x) / ANGLE_STEP) * ANGLE_STEP;
  const step = { pivot, direction: { x: Math.cos(angle), y: Math.sin(angle) } };
  const nearest = Math.min(offDirection(cursor, step, tolerance), ...reachable.map(({ off }) => off));
  return reachable.find(({ off }) => off <= nearest + tolerance * TOO_CLOSE)?.direction;
};

const squareMark = ({ pivot, direction, line }: Direction): DirectionGuide => {
  const { from, to } = ends(line);
  const far = distance(pivot, from) > distance(pivot, to) ? from : to;
  return { kind: "square", at: pivot, along: direction, across: unit(subtract(far, pivot)) };
};

const guidesFor = (direction: Direction): DirectionGuide[] => [
  { kind: "reference", ...ends(direction.line) },
  ...(direction.meets && direction.relation === "square" ? [squareMark(direction)] : []),
];

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const describe = ({ relation, line }: Direction) => `${relation} to ${itemPhrase(line)}`;

/** The length to keep when a line turns to a direction, if the cursor is within reach of it. */
const keptLength = ({ pivot, direction }: Direction, end: Point, cursor: Point, tolerance: number) => {
  const turns = Math.abs(cross(direction, subtract(end, pivot))) > ROUNDING;
  const length = distance(pivot, end);
  return turns && Math.abs(dot(subtract(cursor, pivot), direction) - length) <= tolerance ? length : undefined;
};

/** The way a line being drawn from `start` goes, if towards the cursor is parallel or square to another line nearby. */
export const drawnDirectionSnap = (
  start: Point,
  cursor: Point,
  lines: readonly LineItem[],
  tolerance: number,
): DirectionSnap | undefined => {
  const chosen = chooseDirection(directionsTowards(start, cursor, lines), start, cursor, tolerance);
  return chosen && { ...chosen, guides: guidesFor(chosen), note: capitalise(describe(chosen)) };
};

/**
 * Where an end of a line that is dragged to `cursor` goes so that the line is parallel or square to another: one that
 * it meets at its other end, or one nearby. Where the corner it makes with a line joined to the moving end can be made
 * square as well, as at the last corner of a rectangle, that settles how far along it goes; otherwise a line that turns
 * keeps its length if the cursor is near enough. Failing that, a line joined to the moving end is made square to what
 * it meets at its own other end. `others` are the other lines shown, and `joined` those of them joined to the end.
 */
export const draggedDirectionSnap = (
  item: LineItem,
  pivot: Point,
  end: Point,
  cursor: Point,
  others: readonly LineItem[],
  joined: readonly LineItem[],
  tolerance: number,
): DirectionSnap | undefined => {
  const still = others.filter((line) => !joined.includes(line));
  const own = chooseDirection(directionsTowards(pivot, cursor, still, item), pivot, cursor, tolerance);
  const squareJoins = joined.flatMap((line) => {
    const { from, to } = ends(line);
    return directionsTowards(distance(from, end) < distance(to, end) ? to : from, cursor, still)
      .filter(({ meets, relation }) => meets && relation === "square")
      .map((direction) => ({ line, direction }));
  });
  if (!own) {
    const join = squareJoins.find(({ direction }) => offDirection(cursor, direction, tolerance) <= tolerance);
    if (!join) return undefined;
    const { direction } = join;
    return {
      ...direction,
      along: keptLength(direction, end, cursor, tolerance),
      guides: guidesFor(direction),
      note: capitalise(`${itemPhrase(join.line)} ${describe(direction)}`),
    };
  }
  for (const { direction: join } of squareJoins) {
    if (Math.abs(dot(own.direction, join.direction)) > SQUARE_TOLERANCE) continue;
    const along = cross(subtract(join.pivot, own.pivot), join.direction) / cross(own.direction, join.direction);
    const corner = { x: pivot.x + own.direction.x * along, y: pivot.y + own.direction.y * along };
    if (along <= 0 || distance(corner, cursor) > tolerance) continue;
    const back = (direction: Point) => ({ x: -direction.x, y: -direction.y });
    return {
      ...own,
      along,
      guides: [
        ...guidesFor(own),
        squareMark(join),
        { kind: "square", at: corner, along: back(own.direction), across: back(join.direction) },
      ],
      note: `${capitalise(describe(own))} · square corner`,
    };
  }
  return {
    ...own,
    along: keptLength(own, end, cursor, tolerance),
    guides: guidesFor(own),
    note: capitalise(describe(own)),
  };
};
