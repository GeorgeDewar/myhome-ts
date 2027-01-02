import { spanName } from "../model/itemNames";
import type { JsonLevel, JsonPlan } from "../model/json/Document";
import type { Level } from "../model/Level";
import { defaultTolerance, type MeasuredSpan } from "../model/Measurement";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { fitMeasurement } from "../model/geom/crossChecks";
import { measurementProgress } from "../model/geom/measurementProgress";
import {
  fitChoices,
  planDistance,
  spanAlongSwipe,
  spanInPlan,
  startCorner,
  withinTolerance,
} from "../model/geom/measurements";
import type { Position } from "./driver";

/** Walls are laid out to the nearest of these, in millimetres, as from a sketch, before being measured. */
const ROUGH_STEP_MM = 100;
/** How far out each measurement is in turn, in millimetres, as a laser is, always within its tolerance of 3 mm. */
const ERRORS_MM = [1, -2, 0, 2, -1];

/** How far from the last measurement a drag starts, in metres, as that one's arrow for moving it is beside it. */
const CLEAR_OF_LAST_M = 1.5;

/** A measurement to take: how, and what it reads. */
export type PlannedMeasurement = {
  /** Where to drag to take one of the user's own, rather than the one suggested. */
  swipe?: [Position, Position];
  /** What the panel calls it, and the plan's distance it shows, before the measured one is typed. */
  name: string;
  before: number;
  distance: number;
};

/** Whether a level is laid out roughly and measured: one whose start corner is square to the plan, unlike the shed's. */
export const isMeasured = (level: Level) =>
  !!startCorner(level)?.walls.every(
    ({ from, to }) => from.x.toJson() === to.x.toJson() || from.y.toJson() === to.y.toJson(),
  );

/**
 * A level's walls as first laid out: each line of walls to the nearest 100 mm, so that walls that meet still do. The start
 * corner is where it should be, as measuring takes it as correct, and so are lines with only virtual walls along them,
 * which there is nothing to measure to, and lines with only attic walls, which nothing encloses a space beside until the
 * roof is there.
 */
const roughWalls = (json: JsonLevel, level: Level): JsonLevel["walls"] => {
  const walls = json.walls ?? [];
  const { point } = startCorner(level)!;
  const [acrossTo, downTo] = [0, 1].map((axis) => {
    const placed = new Map<number, number>();
    const start = Math.round((axis === 0 ? point.x : point.y) * 1000);
    let last: { from: number; to: number } | undefined;
    for (const from of [...new Set(walls.flatMap((wall) => [wall.start[axis], wall.end[axis]]))].sort(
      (a, b) => a - b,
    )) {
      const solid = walls.some(
        (wall) => !wall.virtual && !wall.attic && wall.start[axis] === from && wall.end[axis] === from,
      );
      let to = from === start || !solid ? from : Math.round(from / ROUGH_STEP_MM) * ROUGH_STEP_MM;
      // Lines close together stay apart and in order, as in a sketch
      const apart = last && Math.min(from - last.from, ROUGH_STEP_MM / 2);
      if (last && apart && solid && to - last.to < apart) to = last.to + apart;
      placed.set(from, to);
      last = { from, to };
    }
    return placed;
  });
  return walls.map((wall) => {
    const rough = ([x, y]: readonly [number, number]): [number, number] => [acrossTo.get(x)!, downTo.get(y)!];
    return { ...wall, start: rough(wall.start), end: rough(wall.end), openings: undefined };
  });
};

/** The plan as it is before anything is measured: its walls roughly where they go, without openings and roofs. */
export const roughPlan = (json: JsonPlan, target: Plan): JsonPlan => ({
  ...json,
  measurements: undefined,
  buildings: json.buildings?.map((building, index) => ({
    ...building,
    roofs: undefined,
    levels: building.levels.map((level, number) => {
      const shown = target.buildings[index].levels[number];
      return isMeasured(shown)
        ? { ...level, measurementStart: undefined, walls: roughWalls(level, shown) }
        : { ...level, walls: level.walls?.map((wall) => ({ ...wall, openings: undefined })) };
    }),
  })),
});

const inMillimetres = ({ x, y }: { x: number; y: number }): Position => [Math.round(x * 1000), Math.round(y * 1000)];

/**
 * One of the user's own to take on a level: across the middle of a room, between walls not measured between yet, and
 * starting away from `last`, the middle of the measurement before.
 */
const ownMeasurement = (level: Level, taken: readonly MeasuredSpan[], last: { x: number; y: number }) => {
  const sides = ({ from, to }: MeasuredSpan) => [from, to].map(({ wall, face }) => `${wall.id} ${face}`).sort();
  const measured = new Set(taken.map((span) => sides(span).join()));
  for (const room of level.rooms) {
    const [xs, ys] = (["x", "y"] as const).map((axis) =>
      room.walls.flatMap(({ from, to }) => [from[axis].toJson() / 1000, to[axis].toJson() / 1000]),
    );
    const at = (values: number[], fraction: number) =>
      Math.min(...values) + (Math.max(...values) - Math.min(...values)) * fraction;
    for (const [start, end] of [
      [
        { x: at(xs, 0.2), y: at(ys, 0.5) },
        { x: at(xs, 0.8), y: at(ys, 0.5) },
      ],
      [
        { x: at(xs, 0.5), y: at(ys, 0.2) },
        { x: at(xs, 0.5), y: at(ys, 0.8) },
      ],
    ]) {
      const span = spanAlongSwipe(level.walls, start, end);
      if (!span || measured.has(sides(span).join())) continue;
      if (Math.hypot(start.x - last.x, start.y - last.y) < CLEAR_OF_LAST_M) continue;
      return { span, swipe: [inMillimetres(start), inMillimetres(end)] satisfies [Position, Position] };
    }
  }
  throw new Error(`There is nothing left to measure on ${level.name} but what the app suggests.`);
};

/**
 * What to measure on a level laid out roughly, and what each reads: the measurements the app suggests, up to when it says
 * they are good enough, then one of the user's own, at their distances in the finished plan give or take a little error.
 * They are worked out by taking them on `level`, a copy of the rough one, which they change as they do in the app.
 */
export const planMeasurements = (rough: Plan, level: Level, target: Level): PlannedMeasurement[] => {
  const editor = new PlanEditor(rough, () => {});
  const walls = new Map(target.walls.map((wall) => [wall.id, wall]));
  const planned: PlannedMeasurement[] = [];
  const taken: MeasuredSpan[] = [];
  const take = (span: MeasuredSpan, swipe?: [Position, Position]) => {
    const inTarget = (face: MeasuredSpan["from"]) => ({ ...face, wall: walls.get(face.wall.id)! });
    const truth = planDistance({ ...span, from: inTarget(span.from), to: inTarget(span.to) })!;
    const distance = Math.round(truth) + ERRORS_MM[planned.length % ERRORS_MM.length];
    const before = planDistance(span)!;
    planned.push({ swipe, name: spanName(span), before, distance });
    taken.push(span);
    // As the panel chooses to begin with
    const tolerance = defaultTolerance(level, "laser");
    const [choice] = fitChoices(level, span);
    const leave =
      distance === before ||
      (withinTolerance(before, distance, tolerance) && choice !== "spread") ||
      !fitMeasurement(level, span, { distance, tolerance }, choice).ok;
    const result = editor.addMeasurement(level, span, { distance, method: "laser" }, leave ? undefined : choice);
    if (!result.ok) throw new Error(`Measuring ${spanName(span)} was refused: ${result.error}`);
  };
  for (;;) {
    const progress = measurementProgress(level);
    const next = progress?.next;
    if (next && !next.check?.minor) {
      take(next.span);
      continue;
    }
    if (progress?.remaining.some((wall) => !wall.attic)) {
      throw new Error(`Only ${progress.done} of ${level.name}'s ${progress.total} lines of walls can be measured.`);
    }
    const { start, end } = spanInPlan(taken.at(-1)!)!;
    const own = ownMeasurement(level, taken, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
    take(own.span, own.swipe);
    return planned;
  }
};
