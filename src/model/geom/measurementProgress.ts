import type { Level } from "../Level";
import type { MeasuredSpan } from "../Measurement";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { suggestCheck, type SuggestedCheck } from "./checkSuggestions";
import { areasWithoutRooms, wallAreas } from "./enclosedSpaces";
import {
  alongWall,
  canMeasureBetween,
  dot,
  lineOf,
  linkedWalls,
  measurementHolds,
  spanAlongSwipe,
  spanEnds,
  startCorner,
  type StartCorner,
} from "./measurements";
import { pointInPolygon, roomPolygon } from "./roomPolygon";

type Point = { x: number; y: number };

/** A measurement to take next. `key` stays the same while its walls and room do, for skipping it. */
export type SuggestedSpan = { key: string; span: MeasuredSpan; room?: Room; check?: SuggestedCheck["check"] };

export type MeasurementProgress = {
  corner: StartCorner;
  /** The lines of walls to be placed from the corner, and how many of them are. */
  total: number;
  done: number;
  /** Walls that measurements link to the corner, and those still to be. Walls that aren't counted are in neither. */
  confirmed: Wall[];
  remaining: Wall[];
  /** Lines of walls at an angle to the corner's, which can't be measured to yet and aren't counted. */
  angled: number;
  /** Measurements that the plan doesn't agree with, which confirm nothing. */
  broken: number;
  next?: SuggestedSpan;
};

// Spots to measure at narrower than this, in metres, aren't suggested
const MIN_WIDTH = 0.05;
// How far from the middle of a wall beside it a suggestion is kept, in metres, so that it can be seen apart from the wall
const FROM_SIDE = 0.5;

type Area = { key: string; polygon: Point[]; room?: Room };
type Strip = { low: number; high: number };
/** `strayed` is how far into an opening it is, in metres, and `width` how much room there is clear of openings. */
type Candidate = { area: Area; from: Wall; to: Wall; span: MeasuredSpan; strayed: number; width: number };

/** Whether a wall has an opening at a point beside it, where there may be no face to measure to. */
const hasOpeningAt = (wall: Wall, point: Point) => {
  const along = alongWall(wall, point) / 1000;
  return wall.openings.some(
    (opening) => Math.abs(opening.distanceAlongWall.metres - along) < opening.width.metres / 2 + 1e-3,
  );
};

/**
 * What can be measured straight across an area in one direction. Everything that could change what is measured, such as
 * the end of a wall or the side of a doorway, divides the area into strips, and strips that measure the same are joined.
 * Each is measured clear of openings, but not right beside a wall, where it is hard to see: it goes a little way into an
 * opening instead, as most don't reach the ceiling.
 */
const spansAcross = (area: Area, walls: readonly Wall[], towards: Point): Candidate[] => {
  const beside = { x: -towards.y, y: towards.x };
  const { polygon } = area;
  const sides = polygon.map((point) => dot(point, beside));
  const [low, high] = [Math.min(...sides), Math.max(...sides)];
  const edges = walls.flatMap((wall) => {
    const { origin, along, length } = lineOf(wall);
    const step = dot(along, beside);
    return [
      0,
      length,
      ...wall.openings.flatMap(({ distanceAlongWall, width }) =>
        [-1, 1].map((side) => distanceAlongWall.metres + (side * width.metres) / 2),
      ),
    ].map((distance) => dot(origin, beside) + step * distance);
  });
  const stops = [...sides, ...edges.filter((edge) => edge > low && edge < high)].sort((a, b) => a - b);
  const found: (Strip & { from: Wall; to: Wall; clear: Strip[]; span: MeasuredSpan; at: number; point: Point })[] = [];
  for (let index = 1; index < stops.length; index++) {
    const [left, right] = [stops[index - 1], stops[index]];
    if (right - left < 1e-3) continue;
    const at = (left + right) / 2;
    const crossings = polygon
      .flatMap((a, corner) => {
        const b = polygon[(corner + 1) % polygon.length];
        const [start, end] = [dot(a, beside), dot(b, beside)];
        if (start > at === end > at) return [];
        return [dot(a, towards) + ((dot(b, towards) - dot(a, towards)) * (at - start)) / (end - start)];
      })
      .sort((a, b) => a - b);
    for (let pair = 1; pair < crossings.length; pair += 2) {
      const depth = (crossings[pair - 1] + crossings[pair]) / 2;
      const point = (offset: number) => ({
        x: towards.x * (depth + offset) + beside.x * at,
        y: towards.y * (depth + offset) + beside.y * at,
      });
      const span = spanAlongSwipe(walls, point(-1e-3), point(1e-3));
      if (!span) continue;
      const [from, to] = [span.from.wall, span.to.wall];
      const clear = !hasOpeningAt(from, point(0)) && !hasOpeningAt(to, point(0));
      // Slivers skipped between strips don't part them
      const joins = (strip: Strip) => left - strip.high < 2e-3;
      let run = found.find((other) => other.from === from && other.to === to && joins(other));
      if (run) run.high = right;
      else {
        run = { from, to, low: left, high: right, clear: [], span, at, point: point(0) };
        found.push(run);
      }
      if (!clear) continue;
      const before = run.clear.find(joins);
      if (before) before.high = right;
      else run.clear.push({ low: left, high: right });
    }
  }
  return found
    .filter((run) => run.high - run.low >= MIN_WIDTH)
    .map(({ from, to, low, high, clear, span, at, point }) => {
      const margin = Math.min(FROM_SIDE, (high - low) / 2);
      const places = (clear.length > 0 ? clear : [{ low, high }]).map((strip) => {
        const place = Math.min(Math.max((strip.low + strip.high) / 2, low + margin), high - margin);
        const strayed = clear.length > 0 ? Math.max(strip.low - place, place - strip.high, 0) : Infinity;
        return { place, strayed, width: strip.high - strip.low };
      });
      const [{ place, strayed, width }] = places.sort((a, b) => compare([a.strayed, -a.width], [b.strayed, -b.width]));
      const beyond = { x: point.x + beside.x * (place - at), y: point.y + beside.y * (place - at) };
      return { area, from, to, strayed, width, span: { ...span, distanceAlongWall: alongWall(from, beyond) } };
    });
};

const compare = (a: readonly number[], b: readonly number[]) => {
  const index = a.findIndex((value, place) => value !== b[place]);
  return index < 0 ? 0 : a[index] - b[index];
};

const middleOf = (span: MeasuredSpan): Point => {
  const { start, end } = spanEnds(span);
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
};

/**
 * How much of a level is fixed by measurements from its start corner, and what to measure next, or undefined for a level
 * without a corner. `skipped` are the keys of suggestions put off, which come after all others, the first skipped first.
 */
export const measurementProgress = (level: Level, skipped: readonly string[] = []): MeasurementProgress | undefined => {
  const corner = startCorner(level);
  if (!corner) return undefined;
  const holding = level.measurements.filter(measurementHolds);
  const { line } = linkedWalls(level, () => false);

  const lines = new Map<Wall, Wall[]>();
  for (const wall of level.walls) {
    const members = lines.get(line(wall));
    if (members) members.push(wall);
    else lines.set(line(wall), [wall]);
  }
  // A line of virtual walls alone has nothing to measure to
  const solid = [...lines].filter(([, walls]) => walls.some((wall) => !wall.virtual));
  const counted = solid.filter(([, walls]) => corner.walls.some((wall) => canMeasureBetween(wall, walls[0])));

  // How many measurements each line is from the corner
  const steps = new Map(corner.walls.map((wall) => [line(wall), 0]));
  for (const from of steps.keys()) {
    for (const measurement of holding) {
      const ends = [line(measurement.from.wall), line(measurement.to.wall)];
      const to = ends[0] === from ? ends[1] : ends[1] === from ? ends[0] : undefined;
      // Added to the end of what is being gone through, so the nearest are always first
      if (to && !steps.has(to)) steps.set(to, steps.get(from)! + 1);
    }
  }
  const placed = counted.filter(([key]) => steps.has(key));
  const left = counted.filter(([key]) => !steps.has(key));

  const suggest = (): SuggestedSpan | undefined => {
    // Once every line is placed, what checks them best
    if (left.length === 0) return suggestCheck(level, skipped);
    const toPlace = new Set(left.map(([key]) => key));
    const measured = new Set(
      level.measurements.flatMap(({ from, to }) => {
        const [a, b] = [line(from.wall).id, line(to.wall).id];
        return [`${a}|${b}`, `${b}|${a}`];
      }),
    );
    const areas: Area[] = [
      ...level.rooms.map((room) => ({ key: room.id, polygon: roomPolygon(room), room })),
      ...areasWithoutRooms(level, wallAreas(level).areas).map(({ id, polygon }) => ({ key: id, polygon })),
    ].filter(({ polygon }) => polygon.length >= 3);
    const last = level.measurements.at(-1);
    const lastPoint = last ? middleOf(last) : corner.point;
    const best = new Map<string, { order: number[]; candidate: Candidate }>();
    for (const area of areas) {
      const elsewhere = last && pointInPolygon(lastPoint, area.polygon) ? 0 : 1;
      for (const wall of corner.walls) {
        for (const candidate of spansAcross(area, level.walls, lineOf(wall).normal)) {
          const [from, to] = [line(candidate.from), line(candidate.to)];
          const known = steps.get(from) ?? steps.get(to);
          if (known === undefined || !(toPlace.has(from) || toPlace.has(to))) continue;
          if (measured.has(`${from.id}|${to.id}`)) continue;
          const key = `${[from.id, to.id].sort().join("|")}@${area.key}`;
          const place = middleOf(candidate.span);
          // Within a room, the widest clear place to measure between two walls
          const order = [candidate.strayed, -candidate.width];
          const found = best.get(key);
          if (found && compare(found.order.slice(-2), order) <= 0) continue;
          best.set(key, {
            candidate,
            order: [
              skipped.indexOf(key),
              known,
              elsewhere,
              Math.hypot(place.x - lastPoint.x, place.y - lastPoint.y),
              ...order,
            ],
          });
        }
      }
    }
    const [first] = [...best].sort(([, a], [, b]) => compare(a.order, b.order));
    return first && { key: first[0], span: first[1].candidate.span, room: first[1].candidate.area.room };
  };

  return {
    corner,
    // The corner's own two lines are known to begin with
    total: counted.length - 2,
    done: placed.length - 2,
    confirmed: placed.flatMap(([, walls]) => walls.filter((wall) => !wall.virtual)),
    remaining: left.flatMap(([, walls]) => walls.filter((wall) => !wall.virtual)),
    angled: solid.length - counted.length,
    broken: level.measurements.length - holding.length,
    next: suggest(),
  };
};
