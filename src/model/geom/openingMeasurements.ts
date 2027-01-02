import type { Level } from "../Level";
import {
  isOpeningSide,
  isWallSpan,
  OpeningMeasurement,
  type AnySpan,
  type MeasuredFace,
  type MeasuredSide,
  type OpeningSpan,
  type PlanMeasurement,
} from "../Measurement";
import type { Opening } from "../Opening";
import type { Wall, WallFace } from "../Wall";
import { applyLineChanges, isSquare, type LineChange } from "./lineMove";
import { dot, lineOf, minus, planDistance, spanEnds, surfaceOffset, withinTolerance } from "./measurements";
import { leastOpeningWidth } from "./openingFit";
import { applyOpeningMove, openingSpan, type OpeningMove } from "./openingMove";

/*
 * Measurements of openings: how wide they are, and where they are along their walls. Openings move and change width to
 * fit them, but walls never do. Distances here are along the opening's wall, in millimetres from its start.
 */

type Point = { x: number; y: number };
type End = OpeningSpan["from"];

// How far a wall has to reach beyond another's framing to be met beside it, in metres
const REACH = 0.05;
// How near the end of a wall another has to be to make a corner with it, in metres
const AT_END = 0.15;
// How far beside the wall's surface a measurement is drawn, in metres, to be seen apart from the wall
const DRAWN_BESIDE = 0.12;
// The most a swipe can be out of line with a wall to measure along it
const ALONG_COSINE = Math.cos((20 * Math.PI) / 180);
// Closer than this, in millimetres, counts as touching
const TOUCHING_MM = 1;

const wallOf = ({ from, to }: OpeningSpan) => [from, to].find(isOpeningSide)?.opening.wall;
const openingOf = ({ from, to }: OpeningSpan) => [from, to].find(isOpeningSide)!.opening;
const isWidth = ({ from, to }: OpeningSpan) => isOpeningSide(from) && isOpeningSide(to) && from.opening === to.opening;

/** Which sides of a wall another that meets it is on. */
const reaches = (wall: Wall, other: Wall) => {
  const { origin, normal } = lineOf(wall);
  const beside = [other.from, other.to].map((end) => dot(minus({ x: end.x.metres, y: end.y.metres }, origin), normal));
  const beyond = wall.width.metres / 2 + REACH;
  return { A: Math.max(...beside) > beyond, B: Math.min(...beside) < -beyond };
};

/** Where another wall's surface crosses a wall, seen from one side of it, or undefined when they aren't square. */
const faceAt = (wall: Wall, face: MeasuredFace, side: WallFace) => {
  const [line, other] = [lineOf(wall), lineOf(face.wall)];
  if (!isSquare(line.along, other.along)) return undefined;
  const slope = dot(line.along, other.normal);
  const between = dot(minus(other.origin, line.origin), other.normal);
  const at = between / slope;
  const crossing = { x: line.origin.x + line.along.x * at, y: line.origin.y + line.along.y * at };
  // The room against its surface can differ on either side of this wall
  const towards = Math.sign(dot(other.along, line.normal)) * (side === "A" ? 1 : -1);
  const along = dot(minus(crossing, other.origin), other.along) + towards * (wall.width.metres / 2 + REACH);
  return ((between + surfaceOffset(face, along, other.length)) / slope) * 1000;
};

/** Which way along a wall another's face looks: 1 towards its end, or -1 towards its start. */
const facing = (wall: Wall, { wall: other, face }: Pick<MeasuredFace, "wall" | "face">) =>
  Math.sign(dot(lineOf(wall).along, lineOf(other).normal)) * (face === "A" ? 1 : -1);

/**
 * The side of the wall that a span is measured on: where the wall it is from is, or beyond an outside corner, where it
 * isn't. Otherwise, it is the inside.
 */
const sideMeasured = (wall: Wall, span: OpeningSpan): WallFace => {
  const opening = openingOf(span);
  const inside = opening.isFaceExterior("A") && !opening.isFaceExterior("B") ? "B" : "A";
  const face = [span.from, span.to].find((end): end is MeasuredFace => !isOpeningSide(end));
  if (!face) return inside;
  const line = lineOf(wall);
  const other = lineOf(face.wall);
  const at = dot(minus(other.origin, line.origin), other.normal) / (dot(line.along, other.normal) || 1);
  const looksAtOpening = facing(wall, face) * (opening.distanceAlongWall.metres - at) > 0;
  const met = reaches(wall, face.wall);
  const isOn = (side: WallFace) => met[side] === looksAtOpening;
  const outside = inside === "A" ? "B" : "A";
  return isOn(inside) || !isOn(outside) ? inside : outside;
};

const sideAt = ({ opening, side, surface }: MeasuredSide) => {
  const { from, to } = openingSpan(opening);
  const lining = surface === "core" ? opening.liningThickness(side) : 0;
  return side === "left" ? from - lining : to + lining;
};

/** Where the ends of a span are along its wall. Undefined where it is from a wall that isn't square to the opening's. */
const endsAlong = (span: OpeningSpan) => {
  const wall = wallOf(span);
  if (!wall) return undefined;
  const side = sideMeasured(wall, span);
  const at = (end: End) => (isOpeningSide(end) ? sideAt(end) : faceAt(wall, end, side));
  const [from, to] = [at(span.from), at(span.to)];
  return from === undefined || to === undefined ? undefined : { wall, side, from, to };
};

/** The distance across any span in the plan, in millimetres, or undefined where the plan has none. */
export const distanceInPlan = (span: AnySpan) => {
  if (isWallSpan(span)) return planDistance(span);
  const ends = endsAlong(span);
  return ends && Math.round(Math.abs(ends.to - ends.from) * 1000) / 1000;
};

/** Whether the plan agrees with any measurement. */
export const agreesWithPlan = (measurement: PlanMeasurement) =>
  withinTolerance(distanceInPlan(measurement), measurement.distance, measurement.tolerance);

/** The ends of any span as drawn: those of openings, beside their wall. */
export const drawnEnds = (span: AnySpan): { start: Point; end: Point } => {
  if (isWallSpan(span)) return spanEnds(span);
  const wall = wallOf(span);
  if (!wall) return { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } };
  const { from, to } = endsAlong(span) ?? openingSpan(openingOf(span));
  const side = sideMeasured(wall, span);
  const { origin, along, normal } = lineOf(wall);
  const beside =
    (wall.finishedOffset(side, openingOf(span).distanceAlongWall.metres) + DRAWN_BESIDE) * (side === "A" ? 1 : -1);
  const point = (at: number) => ({
    x: origin.x + (along.x * at) / 1000 + normal.x * beside,
    y: origin.y + (along.y * at) / 1000 + normal.y * beside,
  });
  return { start: point(from), end: point(to) };
};

const FIXED = "";
const sideKey = (opening: Opening, side: "left" | "right") => `${opening.id} ${side}`;
const keyOf = (end: End) => (isOpeningSide(end) ? sideKey(end.opening, end.side) : FIXED);

/** Which sides of a wall's openings measurements link to each other, and to other walls, which stay where they are. */
const linkedSides = (measurements: readonly OpeningMeasurement[]) => {
  const parent = new Map<string, string>();
  const root = (key: string): string => {
    const next = parent.get(key);
    return next === undefined ? key : root(next);
  };
  const linked = new Set<string>();
  for (const { from, to } of measurements) {
    const [a, b] = [keyOf(from), keyOf(to)];
    linked.add(a).add(b);
    if (root(a) !== root(b)) parent.set(root(a), root(b));
  }
  return {
    isTogether: (a: string, b: string) => root(a) === root(b),
    isFixed: (key: string) => root(key) === root(FIXED),
    isLinked: (key: string) => linked.has(key),
  };
};

const linksBeside = (wall: Wall, except?: PlanMeasurement) =>
  linkedSides(
    (wall.level?.openingMeasurements ?? []).filter(
      (measurement) => measurement !== except && measurement.wall === wall,
    ),
  );

/** What fits the plan to a measured opening: the opening at either end moving, or its own width changing. */
export type OpeningFitChoice = "from" | "to" | "width";

/** What a span's distance can be changed by, the default first. */
export const openingFitChoices = (span: OpeningSpan, except?: PlanMeasurement): OpeningFitChoice[] => {
  const wall = wallOf(span);
  if (!wall) return [];
  if (isWidth(span)) return ["width"];
  const links = linksBeside(wall, except);
  const ends = (["to", "from"] as const).filter((end) => isOpeningSide(span[end]));
  const free = ends.filter((end) => !links.isFixed(keyOf(span[end])));
  // One that can't move says why
  return free.length > 0 ? free : ends.slice(0, 1);
};

export type OpeningChange = OpeningMove & { opening: Opening };
export type OpeningMeasurementFit =
  { ok: true; kind: "openings"; changes: OpeningChange[] } | { ok: false; error: string };

/** Why openings can't all be changed at once, or undefined if they can. */
const changesError = (wall: Wall, changes: readonly OpeningChange[]) => {
  const length = lineOf(wall).length * 1000;
  const placed = wall.openings.map((opening) => {
    const before = openingSpan(opening);
    const found = changes.find((change) => change.opening === opening);
    const half = found && found.width / 2;
    const after = found ? { from: found.distanceAlongWall - half!, to: found.distanceAlongWall + half! } : before;
    return { opening, before, after, changed: !!found };
  });
  const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    a.from < b.to - TOUCHING_MM && b.from < a.to - TOUCHING_MM;
  for (const { opening, before, after, changed } of placed) {
    if (!changed) continue;
    const isOut =
      after.from < Math.min(0, before.from) - TOUCHING_MM || after.to > Math.max(length, before.to) + TOUCHING_MM;
    // One above another can stay so
    const hits = placed.some(
      (other) =>
        other.opening !== opening &&
        !overlap(before, other.before) &&
        (overlap(after, other.after) || before.from < other.before.from !== after.from < other.after.from),
    );
    if (isOut || hits) return "There isn't room for the opening there.";
    const width = after.to - after.from;
    if (width < Math.min(before.to - before.from, leastOpeningWidth(opening))) {
      return "The opening would be too narrow for what is in it.";
    }
  }
};

/**
 * Works out how openings change for the plan to match a measured distance. One that moves takes those measured from it
 * along. It keeps its width, unless its other side is placed by another measurement, when that side stays where it is. One
 * whose width changes keeps a side that is measured still, or otherwise its middle.
 */
export const fitOpeningMeasurement = (
  span: OpeningSpan,
  distance: number,
  choice: OpeningFitChoice,
  except?: PlanMeasurement,
): OpeningMeasurementFit => {
  const ends = endsAlong(span);
  if (!ends) return { ok: false, error: "The walls aren't square to each other." };
  const { wall, from, to } = ends;
  const links = linksBeside(wall, except);
  const [fromKey, toKey] = [keyOf(span.from), keyOf(span.to)];
  if (links.isTogether(fromKey, toKey)) {
    return { ok: false, error: "Other measurements already fix this distance." };
  }
  const further = Math.sign(to - from || 1) * distance - (to - from);
  const shifts = new Map<string, number>();
  const width = isWidth(span);
  const resized = width ? openingOf(span) : undefined;
  /** Moves a side with all those linked to it, and openings with them, except for sides that have to stay. */
  const shift = (key: string, by: number, stays: string) => {
    for (const opening of wall.openings) {
      for (const side of ["left", "right"] as const) {
        const moved = sideKey(opening, side);
        if (shifts.has(moved) || !links.isTogether(key, moved)) continue;
        shifts.set(moved, by);
        const other = sideKey(opening, side === "left" ? "right" : "left");
        if (opening === resized || links.isFixed(other) || links.isTogether(other, stays)) continue;
        shift(other, by, stays);
      }
    }
  };
  if (width) {
    if (!links.isLinked(fromKey) && !links.isLinked(toKey)) {
      shift(fromKey, -further / 2, toKey);
      shift(toKey, further / 2, fromKey);
    } else if (links.isFixed(toKey) || !links.isLinked(fromKey)) shift(fromKey, -further, toKey);
    else shift(toKey, further, fromKey);
  } else {
    const end = choice === "from" ? "from" : "to";
    const key = end === "from" ? fromKey : toKey;
    if (links.isFixed(key)) return { ok: false, error: "Other measurements already fix where this opening is." };
    shift(key, end === "from" ? -further : further, end === "from" ? toKey : fromKey);
  }
  const changes: OpeningChange[] = [];
  for (const opening of wall.openings) {
    const [left, right] = (["left", "right"] as const).map((side) => shifts.get(sideKey(opening, side)) ?? 0);
    if (left === 0 && right === 0) continue;
    const [before, old] = [opening.distanceAlongWall.toJson(), opening.width.toJson()];
    const change = {
      opening,
      // Openings are placed in whole millimetres
      distanceAlongWall: Math.round(before + (left + right) / 2),
      width: Math.round((old + right - left) * 1000) / 1000,
    };
    if (change.width <= 0) return { ok: false, error: "The opening would be too narrow for what is in it." };
    if (change.distanceAlongWall !== before || change.width !== old) changes.push(change);
  }
  const error = changesError(wall, changes);
  return error ? { ok: false, error } : { ok: true, kind: "openings", changes };
};

export const applyOpeningChanges = (changes: readonly OpeningChange[]) => {
  for (const { opening, ...move } of changes) applyOpeningMove(opening, move);
};

/** How many of a level's openings have both sides placed from walls, by measurements that the plan agrees with. */
export const openingProgress = (level: Level) => {
  const links = linkedSides(level.openingMeasurements.filter(agreesWithPlan));
  const openings = level.walls.filter((wall) => !wall.virtual).flatMap((wall) => wall.openings);
  const done = openings.filter((opening) =>
    (["left", "right"] as const).every(
      (side) => links.isLinked(sideKey(opening, side)) && links.isFixed(sideKey(opening, side)),
    ),
  );
  return { total: openings.length, done: done.length };
};

/** The measurements of openings that moving walls would put out, which the plan agrees with now, and by how much. */
export const openingsPutOut = (level: Level, changes: readonly LineChange[]) => {
  const holding = level.openingMeasurements.filter(agreesWithPlan);
  if (holding.length === 0) return [];
  const restore = applyLineChanges(changes);
  const out = holding.flatMap((measurement) => {
    if (agreesWithPlan(measurement)) return [];
    const plan = distanceInPlan(measurement);
    return [{ measurement, by: plan === undefined ? undefined : Math.round(Math.abs(plan - measurement.distance)) }];
  });
  restore();
  return out;
};

/** The opening at a distance along a wall, in millimetres. */
const openingAt = (wall: Wall, along: number) =>
  wall.openings.find((opening) => {
    const { from, to } = openingSpan(opening);
    return along >= from && along <= to;
  });

/** What measures the width of the opening at a distance along a wall, in millimetres, if there is one. */
export const widthSpanAt = (wall: Wall, along: number): OpeningSpan | undefined => {
  const opening = openingAt(wall, along);
  return opening && widthSpan(opening);
};

const widthSpan = (opening: Opening): OpeningSpan => ({
  from: { opening, side: "left", surface: "finished" },
  to: { opening, side: "right", surface: "finished" },
});

/** The face of a wall nearest a place that an opening's side can be measured to, in one direction along its wall. */
const nearestFace = (
  walls: readonly Wall[],
  wall: Wall,
  { side, near, direction, beside }: { side: number; near: number; direction: number; beside?: WallFace },
): MeasuredFace | undefined => {
  const line = lineOf(wall);
  let best: { face: MeasuredFace; distance: number } | undefined;
  for (const other of walls) {
    if (other === wall || other.virtual || other.level !== wall.level) continue;
    const met = lineOf(other);
    if (!isSquare(line.along, met.along)) continue;
    const at = dot(minus(met.origin, line.origin), met.normal) / dot(line.along, met.normal);
    const crossing = { x: line.origin.x + line.along.x * at, y: line.origin.y + line.along.y * at };
    const onOther = dot(minus(crossing, met.origin), met.along);
    if (at < -AT_END || at > line.length + AT_END) continue;
    if (onOther < -AT_END || onOther > met.length + AT_END) continue;
    const isCorner = at < AT_END || at > line.length - AT_END;
    const reached = reaches(wall, other);
    for (const on of beside ? [beside] : (["A", "B"] as const)) {
      // Past an outside corner, the surface looks away from the opening
      const looks = reached[on] ? -direction : isCorner ? direction : undefined;
      if (looks === undefined) continue;
      const face: MeasuredFace = {
        wall: other,
        face: facing(wall, { wall: other, face: "A" }) === looks ? "A" : "B",
        surface: "finished",
      };
      const place = faceAt(wall, face, on)!;
      if ((place - side) * direction <= TOUCHING_MM) continue;
      const distance = Math.abs(place - near);
      if (!best || distance < best.distance) best = { face, distance };
    }
  }
  return best?.face;
};

/**
 * What a swipe along a wall measures when it starts or ends on an opening in it: from the opening's near side to the other
 * opening it ends on, or else to the wall nearest its other end. One within an opening measures its width.
 */
export const openingSpanAlong = (
  walls: readonly Wall[],
  start: Point,
  end: Point,
  tolerance: number,
): OpeningSpan | undefined => {
  const swipe = minus(end, start);
  const length = Math.hypot(swipe.x, swipe.y);
  for (const wall of walls) {
    if (wall.virtual || wall.openings.length === 0) continue;
    const { origin, along, normal } = lineOf(wall);
    const across = dot(swipe, along);
    if (length === 0 || Math.abs(across) < length * ALONG_COSINE) continue;
    const place = (point: Point) => {
      const offset = dot(minus(point, origin), normal);
      const at = dot(minus(point, origin), along) * 1000;
      const isOn = Math.abs(offset) <= wall.width.metres / 2 + tolerance;
      return { at, offset, opening: isOn ? openingAt(wall, at) : undefined };
    };
    const [first, last] = [place(start), place(end)];
    const opening = first.opening ?? last.opening;
    if (!opening) continue;
    if (first.opening === last.opening) return widthSpan(opening);
    const direction = Math.sign(across) * (first.opening ? 1 : -1);
    const from: MeasuredSide = { opening, side: direction > 0 ? "right" : "left", surface: "finished" };
    if (first.opening && last.opening) {
      const to: MeasuredSide = { opening: last.opening, side: direction > 0 ? "left" : "right", surface: "finished" };
      // One above another has nothing between them
      if ((sideAt(to) - sideAt(from)) * direction <= TOUCHING_MM) continue;
      return { from, to };
    }
    const other = first.opening ? last : first;
    const beside = Math.abs(other.offset) <= wall.width.metres / 2 ? undefined : other.offset > 0 ? "A" : "B";
    const to = nearestFace(walls, wall, { side: sideAt(from), near: other.at, direction, beside });
    if (to) return { from, to };
  }
};
