import type { Level } from "../Level";
import { defaultTolerance, type MeasuredSpan } from "../Measurement";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { directionAccuracy, measurementAccuracy, type DirectionAccuracy } from "./measurementNetwork";
import { alongWall, canMeasureBetween, doorwayAt, dot, faceTowards, lineOf, linkedWalls } from "./measurements";
import { pointInPolygon, roomPolygon } from "./roomPolygon";

type Point = { x: number; y: number };

/** Where a check is taken: across a room, through one or more doorways, or along a step in the outside walls. */
export type CheckPlace = { kind: "room" } | { kind: "doorways"; count: number } | { kind: "step" };

export type SuggestedCheck = {
  key: string;
  span: MeasuredSpan;
  room?: Room;
  check: {
    place: CheckPlace;
    /** Which it is of all the checks worth taking, counting those already taken. */
    number: number;
    total: number;
    /** Whether it checks positions across the plan or up it, and the likely error of the worst of them now and after. */
    across: boolean;
    before: number;
    after: number;
    /** Whether all the checks left, even those put off, wouldn't together bring the worst error down by much. */
    minor: boolean;
  };
};

// How far apart the lines of sight tried are, and how far they are kept from the sides of doorways and walls, in metres
const STEP = 0.05;
const CLEAR = 0.1;
// A longer step in the outside walls is taken for two walls that have nothing to do with each other
const LONGEST_STEP = 3;
// A check that wouldn't make errors this much smaller isn't worth suggesting
const LEAST_GAIN = 0.03;
// How much the checks left have to bring a worst error down, in millimetres, for it to be worth going on
const WORTHWHILE = 1;

type Found = { span: MeasuredSpan; place: CheckPlace; room?: Room; key: string };
/** One that hasn't been taken, with the lines it is between, and which of the two directions it is in. */
type Candidate = Found & { pair: string; way: number };

/** Straight lines between two walls, across a room or through doorways, that nothing is in the way of. */
const linesOfSight = (level: Level, { direction: { wall: start, towards } }: DirectionAccuracy): Found[] => {
  const { line } = linkedWalls(level, () => false);
  const beside = { x: -towards.y, y: towards.x };
  const solid = level.walls.filter((wall) => !wall.virtual);
  const facing = solid.filter((wall) => canMeasureBetween(wall, start));
  const others = solid.filter((wall) => !facing.includes(wall));
  const rooms = level.rooms
    .map((room) => ({ room, polygon: roomPolygon(room) }))
    .filter(({ polygon }) => polygon.length >= 3);
  const roomAt = (point: Point) => rooms.find(({ polygon }) => pointInPolygon(point, polygon))?.room;
  const sides = solid.flatMap((wall) =>
    [wall.from, wall.to].map((end) => dot({ x: end.x.metres, y: end.y.metres }, beside)),
  );
  const runs = new Map<string, { from: Wall; to: Wall; count: number; places: { at: number; middle: Point }[] }[]>();

  for (let at = Math.min(...sides) + STEP; at < Math.max(...sides); at += STEP) {
    const point = (depth: number): Point => ({
      x: towards.x * depth + beside.x * at,
      y: towards.y * depth + beside.y * at,
    });
    const hits = facing
      .flatMap((wall) => {
        const { origin, along, length } = lineOf(wall);
        const distance = (at - dot(origin, beside)) / dot(along, beside);
        if (distance < 0 || distance > length) return [];
        const depth = dot(origin, towards) + dot(along, towards) * distance;
        const opening = wall.openings.find(
          (candidate) => Math.abs(candidate.distanceAlongWall.metres - distance) < candidate.width.metres / 2 + CLEAR,
        );
        const inside =
          opening && Math.abs(opening.distanceAlongWall.metres - distance) < opening.width.metres / 2 - CLEAR;
        const way = !opening ? "wall" : inside && doorwayAt(wall, point(depth)) ? "doorway" : "blocked";
        return [{ wall, depth, way }];
      })
      .sort((a, b) => a.depth - b.depth);
    hits.forEach((from, index) => {
      if (from.way !== "wall") return;
      for (let next = index + 1; next < hits.length; next++) {
        const between = roomAt(point((hits[next - 1].depth + hits[next].depth) / 2));
        if (!between || between.outdoor) return;
        const to = hits[next];
        if (to.way === "doorway") continue;
        if (to.way === "blocked") return;
        const grazed = others.some((wall) => {
          const { origin, along, length } = lineOf(wall);
          const ends = [0, length].map((distance) => dot(origin, towards) + dot(along, towards) * distance);
          return (
            Math.abs(dot(origin, beside) - at) < wall.width.metres / 2 + CLEAR &&
            Math.max(...ends) > from.depth + CLEAR &&
            Math.min(...ends) < to.depth - CLEAR
          );
        });
        if (grazed) return;
        const key = `${line(from.wall).id}|${line(to.wall).id}`;
        const count = next - index - 1;
        const found = runs.get(key) ?? [];
        const last = found.at(-1);
        const place = { at, middle: point((from.depth + to.depth) / 2) };
        if (last && last.from === from.wall && last.to === to.wall && at - last.places.at(-1)!.at < STEP * 1.5) {
          last.places.push(place);
        } else found.push({ from: from.wall, to: to.wall, count, places: [place] });
        runs.set(key, found);
        return;
      }
    });
  }
  return [...runs].map(([key, found]) => {
    // The easiest to line up
    const { from, to, count, places } = found.reduce((best, run) =>
      run.places.length > best.places.length ? run : best,
    );
    const { middle } = places[Math.floor(places.length / 2)];
    return {
      key,
      place: count === 0 ? { kind: "room" } : { kind: "doorways", count },
      room: count === 0 ? roomAt(middle) : undefined,
      span: {
        from: { wall: from, face: faceTowards(from, middle), surface: "finished" },
        to: { wall: to, face: faceTowards(to, middle), surface: "finished" },
        distanceAlongWall: alongWall(from, middle),
      },
    };
  });
};

/**
 * Steps in the outside walls: two walls facing the same way, joined by a short one that runs between their ends. The
 * distance from one's outside face to the other's links them directly, however far apart they are indoors.
 */
const outsideSteps = (level: Level, { direction: { wall: start } }: DirectionAccuracy): Found[] => {
  const { line } = linkedWalls(level, () => false);
  const solid = level.walls.filter((wall) => !wall.virtual);
  const facing = solid.filter((wall) => canMeasureBetween(wall, start));
  const point = ({ x, y }: Wall["from"]): Point => ({ x: x.metres, y: y.metres });
  /** The end of a wall at a point: how far along it that is, and the direction the rest of the wall goes. */
  const endAt = (wall: Wall, at: Point) => {
    const { along, length } = lineOf(wall);
    if (Math.hypot(point(wall.from).x - at.x, point(wall.from).y - at.y) < 0.01) return { distance: 0, away: along };
    if (Math.hypot(point(wall.to).x - at.x, point(wall.to).y - at.y) < 0.01) {
      return { distance: length, away: { x: -along.x, y: -along.y } };
    }
    return undefined;
  };
  return solid.flatMap((joint): Found[] => {
    const { length, normal } = lineOf(joint);
    if (facing.includes(joint) || length > LONGEST_STEP) return [];
    const [first, second] = [joint.from, joint.to].map((end) =>
      facing.flatMap((wall) => {
        const found = endAt(wall, point(end));
        return found ? [{ wall, ...found }] : [];
      }),
    );
    for (const a of first) {
      for (const b of second) {
        // One goes each way from the short wall
        if (dot(a.away, normal) * dot(b.away, normal) >= 0) continue;
        for (const face of ["A", "B"] as const) {
          const near = ({ wall, distance }: typeof a) => Math.min(Math.max(distance, 0.05), lineOf(wall).length - 0.05);
          const same = dot(lineOf(a.wall).normal, lineOf(b.wall).normal) > 0;
          const other = same ? face : face === "A" ? "B" : "A";
          if (!a.wall.isFaceExterior(face, near(a)) || !b.wall.isFaceExterior(other, near(b))) continue;
          const [from, to] = [
            { ...a, face },
            { ...b, face: other },
          ].sort((one, two) => {
            // From the wall that the outside of the short one is beside, whose face looks past the other's
            const looks = ({ wall, face: side }: typeof one, at: Point) => faceTowards(wall, at) === side;
            const end = (item: typeof one) => point(item.distance === 0 ? item.wall.from : item.wall.to);
            return Number(looks(two, end(one))) - Number(looks(one, end(two)));
          });
          const { length: whole } = lineOf(from.wall);
          const beside = Math.min(0.25, whole / 2);
          return [
            {
              key: `${line(from.wall).id}|${line(to.wall).id}|step`,
              place: { kind: "step" },
              span: {
                from: { wall: from.wall, face: from.face, surface: "finished" },
                to: { wall: to.wall, face: to.face, surface: "finished" },
                distanceAlongWall: Math.round((from.distance === 0 ? beside : whole - beside) * 1000),
              },
            },
          ];
        }
      }
    }
    return [];
  });
};

/**
 * The checks worth taking, best first, taking each as made before choosing the next, so that ones that would tell the
 * same thing aren't all counted, with how accurate the walls would be after them all.
 */
const worthTaking = (
  level: Level,
  directions: readonly DirectionAccuracy[],
  candidates: readonly Candidate[],
  tolerance: number,
): { chosen: Candidate[]; after: DirectionAccuracy[] } => {
  const chosen: Candidate[] = [];
  const now = [...directions];
  let left = candidates;
  for (;;) {
    let best: { candidate: Candidate; saved: number } | undefined;
    for (const candidate of left) {
      const { gain, saved } = now[candidate.way].withSpan(candidate.span, tolerance);
      if (gain >= LEAST_GAIN && (!best || saved > best.saved)) best = { candidate, saved };
    }
    if (!best) return { chosen, after: now };
    const { pair, way } = best.candidate;
    chosen.push(best.candidate);
    left = left.filter((candidate) => candidate.pair !== pair);
    const extra = chosen.filter((candidate) => candidate.way === way).map(({ span }) => ({ span, tolerance }));
    now[way] = directionAccuracy(level, directions[way].direction, extra);
  }
};

/**
 * The measurement that would make a level's walls the most accurate, beyond those that place them, or undefined when none
 * would help much. `skipped` are the keys of those put off, which come after all others, the first skipped first.
 * Skipping never changes which are suggested, so that going through them all leads back to the first.
 */
export const suggestCheck = (level: Level, skipped: readonly string[] = []): SuggestedCheck | undefined => {
  const accuracy = measurementAccuracy(level);
  if (!accuracy) return undefined;
  const { directions } = accuracy;
  const { line } = linkedWalls(level, () => false);
  const pairOf = ({ from, to }: MeasuredSpan) => [line(from.wall).id, line(to.wall).id].sort().join("|");
  const measured = new Set(level.measurements.map(pairOf));
  const tolerance = defaultTolerance(level, level.measurements.at(-1)?.method);
  const candidates = directions.flatMap((direction, way) =>
    [...outsideSteps(level, direction), ...linesOfSight(level, direction)].flatMap((found): Candidate[] => {
      const pair = pairOf(found.span);
      if (line(found.span.from.wall) === line(found.span.to.wall) || measured.has(pair)) return [];
      return [{ ...found, key: `check ${found.key}`, pair, way }];
    }),
  );
  const { chosen: planned, after } = worthTaking(level, directions, candidates, tolerance);
  const [best] = [...planned].sort((a, b) => skipped.indexOf(a.key) - skipped.indexOf(b.key));
  if (!best) return undefined;
  const errors = (each: readonly DirectionAccuracy[]) => each.map(({ worst }) => worst?.error ?? 0);
  const [now, then] = [errors(directions), errors(after)];
  const { x, y } = directions[best.way].direction.towards;
  return {
    key: best.key,
    span: best.span,
    room: best.room,
    check: {
      place: best.place,
      number: accuracy.checks + planned.indexOf(best) + 1,
      total: accuracy.checks + planned.length,
      across: Math.abs(x) > Math.abs(y),
      before: now[best.way],
      after: directions[best.way].withSpan(best.span, tolerance).worst,
      minor: now.every((error, way) => error - then[way] < WORTHWHILE),
    },
  };
};
