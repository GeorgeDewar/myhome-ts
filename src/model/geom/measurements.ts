import type { JsonPosition } from "../json/Document";
import { itemPhrase } from "../itemNames";
import type { Level } from "../Level";
import type { MeasuredFace, MeasuredSpan, Measurement } from "../Measurement";
import type { Wall, WallFace } from "../Wall";
import type { Opening } from "../Opening";
import { isSquare, lineChangesError, type LineChange } from "./lineMove";
import { fitOpenings, type Obstacle } from "./openingFit";
import { frame } from "./wallLinings";

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type Point = { x: number; y: number };

// Walls this close to parallel can be measured between, as one drawn slightly out of square still can be
const PARALLEL_SINE = Math.sin((2 * Math.PI) / 180);
// How near its line another wall is to be in line with it, and how near an end is to be touching, in metres
const IN_LINE = 0.001;
const TOUCHING = 0.01;
// How far past the end of a wall's surface a measurement to it can be taken, in metres, as one beside a corner is
const PAST_END = 0.5;
// The same for a virtual wall, as far as a roof takes walls as being in line
const VIRTUAL_IN_LINE = 0.01;
/** Walls are placed in whole millimetres, so a measurement can always be out by this much, in millimetres. */
const ROUNDING_MM = 1;

export const lineOf = (wall: Wall) => {
  const { length, direction: along } = frame(wall);
  return {
    origin: { x: wall.from.x.metres, y: wall.from.y.metres },
    length,
    along,
    // Towards face A
    normal: { x: -along.y, y: along.x },
  };
};

export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const sine = (a: Point, b: Point) => Math.abs(a.x * b.y - a.y * b.x);

/** Whether two walls are near enough to parallel to measure straight across between them. */
export const canMeasureBetween = (a: Wall, b: Wall) =>
  a === b || sine(lineOf(a).along, lineOf(b).along) <= PARALLEL_SINE;

/** How far a measured surface is from its wall's line, towards face A, at a distance along the wall, in metres. */
export const surfaceOffset = ({ wall, face, surface }: MeasuredFace, along: number, length: number) => {
  // The room against a face is found by looking beside it, which finds nothing right at an end
  const inside = clamp(along, Math.min(0.01, length / 2), Math.max(length - 0.01, length / 2));
  const offset = surface === "core" ? wall.width.metres / 2 : wall.finishedOffset(face, inside);
  return face === "A" ? offset : -offset;
};

/**
 * How far along its line a wall's surface goes, in metres. Where it meets others at an end, it carries on past its line as
 * far as their finished surfaces, on the outside of the corner.
 */
const reachAlong = (wall: Wall): [number, number] => {
  const line = lineOf(wall);
  const beyond = (along: number, outwards: 1 | -1) => {
    const end = { x: line.origin.x + line.along.x * along, y: line.origin.y + line.along.y * along };
    const past = (wall.level?.walls ?? []).flatMap((other) => {
      if (other === wall || other.virtual) return [];
      const met = lineOf(other);
      const from = minus(end, met.origin);
      const at = dot(from, met.along);
      const facing = dot(met.normal, line.along) * outwards;
      if (at < -TOUCHING || at > met.length + TOUCHING || Math.abs(dot(from, met.normal)) > TOUCHING) return [];
      // One nearly in line with it doesn't make a corner
      if (Math.abs(facing) < Math.SQRT1_2) return [];
      const surface = surfaceOffset({ wall: other, face: facing > 0 ? "A" : "B", surface: "finished" }, at, met.length);
      return [Math.abs(surface / facing)];
    });
    return Math.max(0, ...past);
  };
  return [-beyond(0, -1), line.length + beyond(line.length, 1)];
};

/** A distance along a wall, in metres, kept to where it can be measured: not far past the ends of its surface. */
const withinReach = (wall: Wall, along: number) => {
  const { length } = lineOf(wall);
  // Finding what the wall meets is only needed beyond its ends
  if (along >= 0 && along <= length) return along;
  const [start, end] = reachAlong(wall);
  return clamp(along, start - PAST_END, end + PAST_END);
};

/** Where a span is measured from along its `from` wall, in metres, when it doesn't say. */
const middleAlong = (from: Wall, to: Wall) => {
  const line = lineOf(from);
  const ends = [to.from, to.to].map((end) =>
    clamp(dot(minus({ x: end.x.metres, y: end.y.metres }, line.origin), line.along), 0, line.length),
  );
  return ends[0] === ends[1] ? line.length / 2 : (ends[0] + ends[1]) / 2;
};

/**
 * Where a span is in the plan, in metres, straight across from the `from` wall. `across` is its length along that wall's
 * normal, which is negative away from face A. Undefined between walls that aren't parallel.
 */
export const spanInPlan = ({ from, to, distanceAlongWall }: MeasuredSpan) => {
  if (!canMeasureBetween(from.wall, to.wall)) return undefined;
  const line = lineOf(from.wall);
  const along =
    distanceAlongWall === undefined
      ? middleAlong(from.wall, to.wall)
      : withinReach(from.wall, distanceAlongWall / 1000);
  const near = surfaceOffset(from, along, line.length);
  const start = {
    x: line.origin.x + line.along.x * along + line.normal.x * near,
    y: line.origin.y + line.along.y * along + line.normal.y * near,
  };
  const other = lineOf(to.wall);
  const far = surfaceOffset(to, clamp(dot(minus(start, other.origin), other.along), 0, other.length), other.length);
  const across = (far - dot(minus(start, other.origin), other.normal)) / dot(line.normal, other.normal);
  const end = { x: start.x + line.normal.x * across, y: start.y + line.normal.y * across };
  return { start, end, across, normal: line.normal };
};

/**
 * Where a span is along its `from` wall, in whole millimetres, once moved along it by a distance in metres. It stays
 * where both walls are, or not far past the end of either. Undefined between walls that aren't parallel, which it isn't
 * drawn along.
 */
export const spanMovedAlong = (span: MeasuredSpan, by: number) => {
  const found = spanInPlan(span);
  if (!found) return undefined;
  const line = lineOf(span.from.wall);
  const [start, end] = reachAlong(span.from.wall);
  const other = lineOf(span.to.wall);
  const [low, high] = reachAlong(span.to.wall)
    .map((along) => dot(minus(other.origin, line.origin), line.along) + along * dot(other.along, line.along))
    .sort((a, b) => a - b);
  const at = dot(minus(found.start, line.origin), line.along) + by;
  const overlap = [Math.max(start, low), Math.min(end, high)];
  const [from, to] = overlap[0] < overlap[1] ? overlap : [start, end];
  // Adding zero keeps it from being negative zero
  return Math.round(clamp(at, from - PAST_END, to + PAST_END) * 1000) + 0;
};

/** Lines from the ends of the surfaces a span is measured to, along them, to where it is measured past either. */
export const linesToSurfaces = (span: MeasuredSpan): { start: Point; end: Point }[] => {
  const found = spanInPlan(span);
  if (!found) return [];
  return [
    { wall: span.from.wall, point: found.start },
    { wall: span.to.wall, point: found.end },
  ].flatMap(({ wall, point }) => {
    const line = lineOf(wall);
    const at = dot(minus(point, line.origin), line.along);
    if (at >= 0 && at <= line.length) return [];
    const past = at - clamp(at, ...reachAlong(wall));
    // Places are whole millimetres, which can be just past a surface
    if (Math.abs(past) < 0.001) return [];
    return [{ start: { x: point.x - line.along.x * past, y: point.y - line.along.y * past }, end: point }];
  });
};

/** The ends of a span as drawn: between walls no longer parallel, which have no distance, from middle to middle. */
export const spanEnds = (span: MeasuredSpan): { start: Point; end: Point } => {
  const found = spanInPlan(span);
  if (found) return found;
  const middle = ({ wall }: MeasuredFace) => ({
    x: (wall.from.x.metres + wall.to.x.metres) / 2,
    y: (wall.from.y.metres + wall.to.y.metres) / 2,
  });
  return { start: middle(span.from), end: middle(span.to) };
};

const millimetres = (metres: number) => Math.round(metres * 1e6) / 1000;

/** The distance across a span in the plan, in millimetres, or undefined between walls that aren't parallel. */
export const planDistance = (span: MeasuredSpan) => {
  const found = spanInPlan(span);
  return found && millimetres(Math.abs(found.across));
};

/** Whether the plan's distance agrees with a measured one, to within its tolerance. */
export const withinTolerance = (plan: number | undefined, measured: number, tolerance: number) =>
  plan !== undefined && Math.abs(plan - measured) <= Math.max(tolerance, ROUNDING_MM) + 1e-6;

/** Whether the plan agrees with a measurement. */
export const measurementHolds = (measurement: Measurement) =>
  withinTolerance(planDistance(measurement), measurement.distance, measurement.tolerance);

/** Where a wall would fit a measurement: how far it would move to get there, and where the measurement would then be. */
export type MeasuredPosition = { offset: Point; from: Point; to: Point; distance: number };

/**
 * Where a wall would fit each measurement between it and another wall that the plan doesn't agree with, moving straight
 * across on its own, in metres. Those that already hold are left out, so that dragging a wall that is right isn't sticky.
 */
export const measuredPositions = (wall: Wall): MeasuredPosition[] =>
  (wall.level?.measurements ?? []).flatMap((measurement) => {
    const { from, to, distance } = measurement;
    if (from.wall === to.wall || (from.wall !== wall && to.wall !== wall) || measurementHolds(measurement)) return [];
    const found = spanInPlan(measurement);
    if (!found) return [];
    const { start, end, across, normal } = found;
    const further = Math.sign(across || 1) * (distance / 1000) - across;
    const by = to.wall === wall ? further : -further;
    const offset = { x: normal.x * by, y: normal.y * by };
    const moved = (point: Point) => ({ x: point.x + offset.x, y: point.y + offset.y });
    return [
      { offset, distance, ...(to.wall === wall ? { from: start, to: moved(end) } : { from: moved(start), to: end }) },
    ];
  });

/**
 * Whether two walls carry on along the same line, touching or overlapping. A virtual wall is only roughly placed, and is
 * never measured to, so it goes with a wall it nearly carries on. It is often part of a roof's outline, which would
 * otherwise get a step in it and couldn't be drawn.
 */
const isInLine = (a: Wall, b: Wall) => {
  const line = lineOf(a);
  const ends = [b.from, b.to].map((end) => minus({ x: end.x.metres, y: end.y.metres }, line.origin));
  const allowed = a.virtual || b.virtual ? VIRTUAL_IN_LINE : IN_LINE;
  if (ends.some((end) => Math.abs(dot(end, line.normal)) > allowed)) return false;
  const [first, second] = ends.map((end) => dot(end, line.along)).sort((x, y) => x - y);
  return first <= line.length + TOUCHING && second >= -TOUCHING;
};

/**
 * The walls that are fixed relative to each other, across the direction they run in: those in line with each other, and
 * those that measurements link, directly or through others. `lines` counts the lines of walls in a group.
 */
export const tiedWalls = (level: Level, except?: Measurement) => {
  const { line, group } = linkedWalls(level, (measurement) => measurement !== except);
  return (wall: Wall) => {
    const walls = level.walls.filter((candidate) => group(candidate) === group(wall));
    return { walls, lines: new Set(walls.map(line)).size };
  };
};

/**
 * Which line each wall is on, as one of the walls on it, and which group of lines linked by the measurements that count,
 * as one of the walls in it.
 */
export const linkedWalls = (level: Level, counts: (measurement: Measurement) => boolean) => {
  const parent = new Map(level.walls.map((wall) => [wall, wall]));
  const root = (wall: Wall): Wall => {
    let found = wall;
    while (parent.get(found)! !== found) found = parent.get(found)!;
    return found;
  };
  const join = (a: Wall, b: Wall) => {
    parent.set(root(a), root(b));
  };
  level.walls.forEach((wall, index) => {
    for (const other of level.walls.slice(index + 1)) if (isInLine(wall, other)) join(wall, other);
  });
  const lines = new Map(level.walls.map((wall) => [wall, root(wall)]));
  for (const measurement of level.measurements) {
    const { from, to } = measurement;
    if (canMeasureBetween(from.wall, to.wall) && counts(measurement)) join(from.wall, to.wall);
  }
  return { line: (wall: Wall) => lines.get(wall)!, group: root };
};

/** A corner that measuring can start from: two walls that meet, about square to each other. */
export type StartCorner = { walls: [Wall, Wall]; point: Point };

const cornerOf = (a: Wall, b: Wall): StartCorner | undefined => {
  const [first, second] = [lineOf(a), lineOf(b)];
  if (!isSquare(first.along, second.along)) return undefined;
  const along = dot(minus(second.origin, first.origin), second.normal) / dot(first.along, second.normal);
  return {
    walls: [a, b],
    point: { x: first.origin.x + first.along.x * along, y: first.origin.y + first.along.y * along },
  };
};

/** The corners of a level that measuring can start from, the top left in plan first. Attic and virtual walls have none. */
export const startCorners = (level: Level): StartCorner[] => {
  const walls = level.walls.filter((wall) => !wall.virtual && !wall.attic);
  const corners: StartCorner[] = [];
  const endsAt = (wall: Wall, { x, y }: Point, within: number) =>
    [wall.from, wall.to].some((end) => Math.hypot(end.x.metres - x, end.y.metres - y) <= within);
  walls.forEach((a, index) => {
    for (const b of walls.slice(index + 1)) {
      const corner = cornerOf(a, b);
      if (!corner) continue;
      const within = Math.max(TOUCHING, a.width.metres / 2 + IN_LINE, b.width.metres / 2 + IN_LINE);
      if (![a, b].every((wall) => endsAt(wall, corner.point, within))) continue;
      const same = ({ point }: StartCorner) =>
        Math.hypot(point.x - corner.point.x, point.y - corner.point.y) <= TOUCHING;
      if (!corners.some(same)) corners.push(corner);
    }
  });
  return corners.sort((a, b) => a.point.x + a.point.y - b.point.x - b.point.y);
};

/** The corner that measuring a level starts from, which is taken as correct: the one saved, or the top left in plan. */
export const startCorner = (level: Level): StartCorner | undefined =>
  (level.measurementStart && cornerOf(...level.measurementStart)) ?? startCorners(level)[0];

/**
 * What can move to make the plan fit a measurement: the walls at one end of it, a wall's own width, or for one that checks
 * others, all the walls they place, sharing out the difference (`crossChecks.ts`).
 */
export type FitChoice = "from" | "to" | "width" | "spread";

/** What a span's distance can be changed by, the default first. */
export const fitChoices = (level: Level, span: MeasuredSpan, except?: Measurement): FitChoice[] => {
  if (span.from.wall === span.to.wall) return ["width"];
  // Lining up one level with another isn't built, so a measurement between them only compares them
  if (span.from.wall.level !== span.to.wall.level) return [];
  if (!canMeasureBetween(span.from.wall, span.to.wall)) return [];
  const tied = tiedWalls(level, except);
  const from = tied(span.from.wall);
  const to = tied(span.to.wall);
  if (from.walls.includes(span.to.wall)) return ["spread"];
  // Walls tied to the start corner stay where they are, or otherwise the group with the most lines
  const start = startCorner(level)?.walls ?? [];
  const [fromFixed, toFixed] = [from, to].map(({ walls }) => start.some((wall) => walls.includes(wall)));
  if (fromFixed !== toFixed) return fromFixed ? ["to", "from"] : ["from", "to"];
  return from.lines < to.lines ? ["from", "to"] : ["to", "from"];
};

/** An opening that has to move along its wall, or be narrowed too, to stay clear of walls that move. */
export type OpeningAdjustment = {
  opening: Opening;
  /** How far its middle moves in plan, in millimetres. */
  delta: JsonPosition;
  narrowed: number;
  width: number;
};

export type MeasurementFit =
  /** Moves walls, `delta` being how far those at the end chosen move, in millimetres. */
  | {
      ok: true;
      kind: "move";
      moving: Wall[];
      delta: JsonPosition;
      changes: LineChange[];
      adjusted: OpeningAdjustment[];
    }
  | { ok: true; kind: "width"; wall: Wall; width: number }
  /** Shares a difference among measurements, none of which the plan ends up further from than `most` millimetres. */
  | {
      ok: true;
      kind: "spread";
      moving: Wall[];
      measurements: number;
      most: number;
      furthest: number;
      changes: LineChange[];
      adjusted: OpeningAdjustment[];
    }
  | { ok: false; error: string };

const position = (point: Point): JsonPosition => [Math.round(point.x * 1000) + 0, Math.round(point.y * 1000) + 0];
const same = (a: JsonPosition, b: JsonPosition) => a[0] === b[0] && a[1] === b[1];
const toPoint = ([x, y]: JsonPosition): Point => ({ x: x / 1000, y: y / 1000 });

type Ends = { start: JsonPosition; end: JsonPosition };
const distanceToLine = (point: Point, { start, end }: Ends) => {
  const from = toPoint(start);
  const line = minus(toPoint(end), from);
  const along = clamp(dot(minus(point, from), line) / dot(line, line), 0, 1);
  return Math.hypot(point.x - from.x - line.x * along, point.y - from.y - line.y * along);
};

/**
 * Works out what to change for the plan to match a measured distance exactly. The walls at the chosen end move straight
 * across, with all those tied to them.
 */
export const fitToMeasurement = (
  level: Level,
  span: MeasuredSpan,
  distance: number,
  choice: Exclude<FitChoice, "spread">,
  except?: Measurement,
): MeasurementFit => {
  const found = spanInPlan(span);
  if (!found) return { ok: false, error: "These walls aren't parallel." };
  if (choice === "width") {
    const { wall } = span.from;
    const width = millimetres(wall.width.metres) + distance - millimetres(Math.abs(found.across));
    if (span.to.wall !== wall) return { ok: false, error: "These are different walls." };
    if (width <= 0) return { ok: false, error: "That is thinner than the wall's lining and cladding." };
    return { ok: true, kind: "width", wall, width: millimetres(width / 1000) };
  }
  const tied = tiedWalls(level, except);
  const moving = tied(span[choice].wall).walls;
  if (moving.includes(span[choice === "from" ? "to" : "from"].wall)) {
    return { ok: false, error: "Other measurements already fix the distance between these walls." };
  }
  const wanted = Math.sign(found.across || 1) * (distance / 1000);
  const shift = (wanted - found.across) * (choice === "to" ? 1 : -1);
  const delta = position({ x: found.normal.x * shift, y: found.normal.y * shift });
  if (same(delta, [0, 0])) return { ok: true, kind: "move", moving, delta, changes: [], adjusted: [] };
  const result = moveWalls(level, new Map(moving.map((wall) => [wall, delta])));
  return result.ok ? { ...result, kind: "move", moving, delta } : result;
};

/**
 * Works out what else changes when walls move straight across. Walls that meet them from the side are lengthened or
 * shortened along their own lines, wherever along the moving walls they meet them. One at an angle that shares its end with
 * a wall square to the moving one keeps to where they meet, and so turns. Openings keep their distance from the
 * end that stays, unless a wall would run into them, when they move just clear of it and are narrowed if there isn't room.
 */
export const moveWalls = (
  level: Level,
  shifts: ReadonlyMap<Wall, JsonPosition>,
): { ok: true; changes: LineChange[]; adjusted: OpeningAdjustment[] } | { ok: false; error: string } => {
  const moving = [...shifts.keys()];
  const before = new Map<Wall, Ends>(
    level.walls.map((wall) => [wall, { start: wall.from.toJson(), end: wall.to.toJson() }]),
  );
  const after = new Map<Wall, Ends>();
  for (const [wall, delta] of shifts) {
    const moved = ([x, y]: JsonPosition): JsonPosition => [x + delta[0], y + delta[1]];
    const { start, end } = before.get(wall)!;
    after.set(wall, { start: moved(start), end: moved(end) });
  }
  const touches = (point: JsonPosition, wall: Wall, ends: Ends) =>
    distanceToLine(toPoint(point), ends) <= Math.max(TOUCHING, wall.width.metres / 2 + IN_LINE);
  const crosses = (a: Wall, b: Wall) => !canMeasureBetween(a, b);
  const square = (a: Wall, b: Wall) => isSquare(lineOf(a).along, lineOf(b).along);
  const turned = new Map<Wall, { end: "start" | "end"; mate: Wall; mateEnd: "start" | "end" }[]>();
  for (const wall of level.walls) {
    // A wall that moves can meet others that move the other way, so it is lengthened or shortened too
    const [old, own] = [before.get(wall)!, toPoint(shifts.get(wall) ?? [0, 0])];
    const ends = { ...(after.get(wall) ?? old) };
    const { along } = lineOf(wall);
    let changed = false;
    for (const end of ["start", "end"] as const) {
      const met = moving.find((other) => crosses(wall, other) && touches(old[end], other, before.get(other)!));
      if (!met) continue;
      if (!square(wall, met)) {
        const [mate] = level.walls.flatMap((other) =>
          other === wall || !square(other, met)
            ? []
            : (["start", "end"] as const)
                .filter((mateEnd) => {
                  const apart = minus(toPoint(before.get(other)![mateEnd]), toPoint(old[end]));
                  return Math.hypot(apart.x, apart.y) <= TOUCHING;
                })
                .map((mateEnd) => ({ end, mate: other, mateEnd })),
        );
        if (mate) {
          turned.set(wall, [...(turned.get(wall) ?? []), mate]);
          continue;
        }
      }
      const normal = lineOf(met).normal;
      const slide = dot(minus(toPoint(shifts.get(met)!), own), normal) / dot(along, normal);
      const point = toPoint(ends[end]);
      ends[end] = position({ x: point.x + along.x * slide, y: point.y + along.y * slide });
      changed = true;
    }
    if (!changed) continue;
    if (dot(minus(toPoint(ends.end), toPoint(ends.start)), along) <= 0) {
      return { ok: false, error: `${capitalise(itemPhrase(wall))} is too short for the walls to move that far.` };
    }
    after.set(wall, ends);
  }
  // Once the others are in place, those at an angle follow where they meet
  for (const [wall, follows] of turned) {
    const ends = { ...(after.get(wall) ?? before.get(wall)!) };
    for (const { end, mate, mateEnd } of follows) {
      const from = before.get(mate)![mateEnd];
      const to = (after.get(mate) ?? before.get(mate)!)[mateEnd];
      const old = before.get(wall)![end];
      ends[end] = [old[0] + to[0] - from[0], old[1] + to[1] - from[1]];
    }
    if (dot(minus(toPoint(ends.end), toPoint(ends.start)), lineOf(wall).along) <= 0) {
      return { ok: false, error: `${capitalise(itemPhrase(wall))} is too short for the walls to move that far.` };
    }
    after.set(wall, ends);
  }
  // A wall that met another partway along can be carried past the end of it
  for (const [wall, ends] of before) {
    for (const [other, otherEnds] of before) {
      if (wall === other || !(after.has(wall) || after.has(other)) || !crosses(wall, other)) continue;
      for (const end of ["start", "end"] as const) {
        if (!touches(ends[end], other, otherEnds)) continue;
        if (!touches((after.get(wall) ?? ends)[end], other, after.get(other) ?? otherEnds)) {
          return { ok: false, error: `That would pull ${itemPhrase(wall)} away from ${itemPhrase(other)}.` };
        }
      }
    }
  }
  const adjusted: OpeningAdjustment[] = [];
  const changes: LineChange[] = [];
  for (const wall of level.walls) {
    const old = before.get(wall)!;
    const ends = after.get(wall) ?? old;
    const { along, origin, length } = lineOf(wall);
    const alongOf = (end: JsonPosition) => dot(minus(toPoint(end), origin), along) * 1000;
    // Less is only from rounding a move straight across
    let [startShift, endShift] = [alongOf(ends.start), alongOf(ends.end) - length * 1000].map((shift) =>
      Math.abs(shift) < 0.5 ? 0 : shift,
    );
    const turns = turned.get(wall) ?? [];
    if (turns.length > 0) {
      // Along the wall as it is afterwards, as turning changes its length by more or less than its ends move along it
      const longer = Math.hypot(ends.end[0] - ends.start[0], ends.end[1] - ends.start[1]) - length * 1000;
      if (same(ends.end, old.end)) startShift = -longer;
      endShift = startShift + longer;
    }
    // Openings go with the wall when both of its ends move, and otherwise keep their distance from the end that stays
    const carried = startShift !== 0 && endShift !== 0 ? startShift : 0;
    let fits: ReturnType<typeof fitOpenings> = [];
    if (wall.openings.length > 0) {
      const own = toPoint(shifts.get(wall) ?? [0, 0]);
      const obstacles: Obstacle[] = [
        { before: 0, after: startShift - carried, half: 0 },
        { before: length * 1000, after: length * 1000 + endShift - carried, half: 0 },
      ];
      for (const other of level.walls) {
        if (other === wall || other.virtual || !crosses(wall, other)) continue;
        const otherEnds = before.get(other)!;
        const meets =
          [old.start, old.end].some((end) => touches(end, other, otherEnds)) ||
          [otherEnds.start, otherEnds.end].some((end) => touches(end, wall, old));
        if (!meets) continue;
        const line = lineOf(other);
        const slope = dot(along, line.normal);
        const at = (dot(minus(line.origin, origin), line.normal) / slope) * 1000;
        const turn = turns.find(({ end }) => touches(old[end], other, otherEnds));
        // One that turns to follow a corner of this wall goes where the corner does, rather than sliding along this one
        const follows = turned.get(other)?.find(({ end }) => touches(otherEnds[end], wall, old));
        let shift: number;
        if (turn) shift = turn.end === "start" ? startShift : endShift;
        else if (follows) {
          const corner = minus(toPoint(after.get(other)![follows.end]), toPoint(otherEnds[follows.end]));
          shift = dot(minus(corner, own), along) * 1000;
        } else shift = (dot(minus(toPoint(shifts.get(other) ?? [0, 0]), own), line.normal) / slope) * 1000;
        obstacles.push({ before: at, after: at + shift - carried, half: millimetres(other.width.metres) / 2 });
      }
      fits = fitOpenings(wall.openings, obstacles);
    }
    if (!fits) {
      return { ok: false, error: `An opening in ${itemPhrase(wall)} would have to be less than half as wide to fit.` };
    }
    const openings = wall.openings.flatMap((opening) => {
      const distance = opening.distanceAlongWall.toJson();
      const fit = fits.find((candidate) => candidate.opening === opening);
      const distanceAlongWall = Math.round(distance + (fit?.shift ?? 0) + carried - startShift);
      const width = opening.width.toJson();
      const narrowed = fit ? millimetres((width - fit.width) / 1000) : 0;
      if (fit) {
        const moved = (fit.shift + carried) / 1000;
        adjusted.push({
          opening,
          delta: position({ x: along.x * moved, y: along.y * moved }),
          narrowed,
          width: fit.width,
        });
      }
      if (distanceAlongWall === distance && narrowed === 0) return [];
      return [{ opening, distanceAlongWall, ...(narrowed === 0 ? {} : { width: fit!.width }) }];
    });
    if (after.has(wall) || openings.length > 0) changes.push({ item: wall, ...ends, openings });
  }
  const error = lineChangesError(changes, level.rooms);
  return error === undefined ? { ok: true, changes, adjusted } : { ok: false, error };
};

/** Where a ray from a point first crosses a wall's line, as a distance in metres, or undefined if it misses. */
const rayTo = (point: Point, direction: Point, wall: Wall) => {
  const { origin, along, length } = lineOf(wall);
  const denominator = direction.x * along.y - direction.y * along.x;
  if (Math.abs(denominator) < 1e-9) return undefined;
  const offset = minus(origin, point);
  const distance = (offset.x * along.y - offset.y * along.x) / denominator;
  const at = (offset.x * direction.y - offset.y * direction.x) / denominator;
  return distance > 0 && at >= 0 && at <= length ? distance : undefined;
};

/** The face of a wall on the side that a point is. */
export const faceTowards = (wall: Wall, point: Point): WallFace => {
  const { origin, normal } = lineOf(wall);
  return dot(minus(point, origin), normal) >= 0 ? "A" : "B";
};

/** How far along a wall is beside a point, in whole millimetres. */
export const alongWall = (wall: Wall, point: Point) => {
  const { origin, along, length } = lineOf(wall);
  return Math.round(clamp(dot(minus(point, origin), along), 0, length) * 1000);
};

/**
 * What to measure from a point in a room: straight across it, through the point, from the wall nearest to it to the one
 * facing that. Virtual walls are looked through, as there is nothing there to measure to.
 */
export const spanAcross = (walls: readonly Wall[], point: Point): MeasuredSpan | undefined => {
  let nearest: { wall: Wall; distance: number } | undefined;
  const solid = walls.filter((wall) => !wall.virtual);
  for (const wall of solid) {
    const { origin, along, normal, length } = lineOf(wall);
    const offset = minus(point, origin);
    const at = dot(offset, along);
    const distance = Math.abs(dot(offset, normal));
    if (at >= 0 && at <= length && (!nearest || distance < nearest.distance)) nearest = { wall, distance };
  }
  if (!nearest) return undefined;
  const { wall } = nearest;
  const face = faceTowards(wall, point);
  const { normal } = lineOf(wall);
  const away = face === "A" ? normal : { x: -normal.x, y: -normal.y };
  let facing: { wall: Wall; distance: number } | undefined;
  for (const other of solid) {
    if (other === wall || other.level !== wall.level) continue;
    const distance = rayTo(point, away, other);
    if (distance !== undefined && (!facing || distance < facing.distance)) facing = { wall: other, distance };
  }
  if (!facing || !canMeasureBetween(wall, facing.wall)) return undefined;
  return {
    from: { wall, face, surface: "finished" },
    to: { wall: facing.wall, face: faceTowards(facing.wall, point), surface: "finished" },
    distanceAlongWall: alongWall(wall, point),
  };
};

// A wall is swiped towards when it faces within this of the way the swipe goes
const SWIPE_COSINE = Math.cos(Math.PI / 4);

/** The opening at a point beside a wall that can be measured through: one without a window that starts at the floor. */
export const doorwayAt = (wall: Wall, point: Point) => {
  const along = alongWall(wall, point) / 1000;
  return wall.openings.find(
    (opening) =>
      Math.abs(opening.distanceAlongWall.metres - along) < opening.width.metres / 2 &&
      (opening.distanceFromFloor?.metres ?? 0) < 0.3 &&
      !opening.contents.some((item) => item.type === "Window" || item.type === "Post"),
  );
};

/** The face of a wall that is outside beside a point, if just one is. */
const outsideFace = (wall: Wall, point: Point): WallFace | undefined => {
  const along = alongWall(wall, point) / 1000;
  const [a, b] = (["A", "B"] as const).map((face) => wall.isFaceExterior(face, along));
  return a === b ? undefined : a ? "A" : "B";
};

/**
 * What to measure along a swipe: from the wall nearest its start to the wall nearest its end, whatever is between them, so
 * that it can go from room to room, and going a little beyond the walls does no harm. One that crosses no wall, or stays
 * beside one, measures between the walls either side of its middle.
 *
 * `onOther` is a wall of another level that the swipe starts or ends on, which it then measures from or to. Two outside
 * walls are measured between their outside faces, as that is where both can be reached.
 */
export const spanAlongSwipe = (
  walls: readonly Wall[],
  start: Point,
  end: Point,
  onOther: { start?: Wall; end?: Wall } = {},
): MeasuredSpan | undefined => {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length === 0) return undefined;
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const onwards = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const back = { x: -onwards.x, y: -onwards.y };
  const nearest = (point: Point, direction: Point, level?: Wall["level"]) => {
    let best: { wall: Wall; distance: number } | undefined;
    for (const wall of walls) {
      if (wall.virtual || (level && wall.level !== level)) continue;
      const { normal } = lineOf(wall);
      const facing = dot(normal, direction);
      if (Math.abs(facing) < SWIPE_COSINE) continue;
      // Straight at the wall, rather than along the swipe, which is never quite square to it
      const distance = rayTo(point, facing > 0 ? normal : { x: -normal.x, y: -normal.y }, wall);
      if (distance !== undefined && (!best || distance < best.distance)) best = { wall, distance };
    }
    return best;
  };
  const between = (from: Wall | undefined, to: Wall | undefined, at: Point, seenFrom: [Point, Point]) => {
    if (!from || !to || from === to || from.level !== to.level || !canMeasureBetween(from, to)) return undefined;
    const span: MeasuredSpan = {
      from: { wall: from, face: faceTowards(from, seenFrom[0]), surface: "finished" },
      to: { wall: to, face: faceTowards(to, seenFrom[1]), surface: "finished" },
      distanceAlongWall: alongWall(from, at),
    };
    return span;
  };
  /** The wall nearest an end of the swipe: the last one it crossed, or the next one beyond. */
  const nearestEnd = (point: Point, outwards: Point, inwards: Point) => {
    const beyond = nearest(point, outwards);
    const inside = nearest(point, inwards);
    const crossed = inside && inside.distance < length ? inside : undefined;
    return { crossed, wall: (crossed && (!beyond || crossed.distance < beyond.distance) ? crossed : beyond)?.wall };
  };
  const first = nearestEnd(start, back, onwards);
  const last = nearestEnd(end, onwards, back);
  if (onOther.start || onOther.end) {
    const [from, to] = [onOther.start ?? first.wall, onOther.end ?? last.wall];
    if (!from || !to || from === to || !canMeasureBetween(from, to)) return undefined;
    const [outsideFrom, outsideTo] = [outsideFace(from, start), outsideFace(to, end)];
    const isOutside = outsideFrom !== undefined && outsideTo !== undefined;
    return {
      from: { wall: from, face: isOutside ? outsideFrom : faceTowards(from, end), surface: "finished" },
      to: { wall: to, face: isOutside ? outsideTo : faceTowards(to, start), surface: "finished" },
      distanceAlongWall: alongWall(from, start),
    };
  }
  // Their faces look towards each other
  const across = (first.crossed || last.crossed) && between(first.wall, last.wall, start, [end, start]);
  if (across) return across;
  const from = nearest(middle, back)?.wall;
  return between(from, from && nearest(middle, onwards, from.level)?.wall, middle, [middle, middle]);
};
