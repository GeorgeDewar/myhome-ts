import type { Level } from "../Level";
import {
  isFloor,
  isHeightSpan,
  isOpeningSide,
  isWallSpan,
  OpeningMeasurement,
  type AnySpan,
  type MeasuredFace,
  type MeasuredFloor,
  type MeasuredSide,
  type OpeningSpan,
  type PlanMeasurement,
} from "../Measurement";
import type { LiningSide } from "../json/Document";
import type { Opening } from "../Opening";
import type { Wall, WallFace } from "../Wall";
import { applyLineChanges, isSquare, type LineChange } from "./lineMove";
import { dot, lineOf, minus, planDistance, spanEnds, surfaceOffset, withinTolerance } from "./measurements";
import { Distance } from "./Distance";
import { openingSize } from "./openingArrangement";
import { leastOpeningHeight, leastOpeningWidth, resizeOpeningHeight } from "./openingFit";
import { applyOpeningMove, openingSpan, type OpeningMove } from "./openingMove";

/*
 * Measurements of openings: their sizes, where they are along their walls, and their heights above the floor. Openings
 * move and change size to fit them, but walls and floors never do. Distances here are in millimetres: along the opening's
 * wall from its start, or up from the structural floor of its level.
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
/** Whether a span is the width or height of one opening. */
const isSize = ({ from, to }: OpeningSpan) => isOpeningSide(from) && isOpeningSide(to) && from.opening === to.opening;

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
  const floor = [span.from, span.to].find(isFloor);
  if (floor) return floor.floor;
  const face = [span.from, span.to].find((end): end is MeasuredFace => "wall" in end);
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
  const lining = surface === "core" ? opening.liningThickness(side) : 0;
  if (side === "head" || side === "bottom") {
    const { bottom, head } = heightsOf(opening);
    return side === "bottom" ? bottom - lining : head + lining;
  }
  const { from, to } = openingSpan(opening);
  return side === "left" ? from - lining : to + lining;
};

/** How high an opening's bottom and head are above the structural floor of its level. */
const heightsOf = (opening: Opening) => {
  const bottom = opening.distanceFromFloor?.toJson() ?? 0;
  return { bottom, head: bottom + openingSize(opening).height };
};

const roomBelow = (opening: Opening, face: WallFace) =>
  opening.wall?.roomAgainst(face, opening.distanceAlongWall.metres);

/** How high the floor is beside an opening, on one side of its wall. It can be lower than the rest of the level. */
const floorAt = (opening: Opening, { floor, surface }: MeasuredFloor) => {
  const room = roomBelow(opening, floor);
  const covering = surface === "finished" ? (room?.floorCovering?.thickness.toJson() ?? 0) : 0;
  return covering - (room?.floorOffset.toJson() ?? 0);
};

/** The sides of its wall that an opening is measured from: indoors, where either is. */
export const facesToMeasure = (opening: Opening): WallFace[] => {
  const faces = ["A", "B"] as const;
  const indoors = faces.filter((face) => roomBelow(opening, face) && !opening.isFaceExterior(face));
  if (indoors.length > 0) return indoors;
  const withRoom = faces.filter((face) => roomBelow(opening, face));
  return withRoom.length > 0 ? withRoom : [...faces];
};

const isWindow = ({ contents }: Opening) =>
  contents.some(({ type }) => type === "Window") &&
  !contents.some(({ type }) => type === "StandardDoor" || type === "SlidingDoor");

/** Whether an opening's bottom is the floor on one side of its wall. Whatever covers the floor makes no difference. */
const isOnFloor = (opening: Opening, face: WallFace) =>
  Math.abs(heightsOf(opening).bottom - floorAt(opening, { floor: face, surface: "core" })) < TOUCHING_MM;

/** Whether an opening is a doorway at floor level, whose height above the floor isn't worth measuring. */
export const isAtFloor = (opening: Opening) =>
  !isWindow(opening) && facesToMeasure(opening).some((face) => isOnFloor(opening, face));

/** Which side of its wall to measure an opening from: where it is at floor level, or else one preferred, if it can be. */
export const faceToMeasure = (opening: Opening, preferred?: WallFace): WallFace => {
  const faces = facesToMeasure(opening);
  const level = isAtFloor(opening) ? faces.filter((face) => isOnFloor(opening, face)) : faces;
  return preferred && level.includes(preferred) ? preferred : level[0];
};

/** Where the ends of a span are along its wall, or how high for one of a height. Undefined where it is from a wall that isn't square to the opening's. */
const endsAlong = (span: OpeningSpan) => {
  const wall = wallOf(span);
  if (!wall) return undefined;
  const side = sideMeasured(wall, span);
  const at = (end: End) =>
    isOpeningSide(end) ? sideAt(end) : isFloor(end) ? floorAt(openingOf(span), end) : faceAt(wall, end, side);
  const [from, to] = [at(span.from), at(span.to)];
  return from === undefined || to === undefined ? undefined : { wall, side, from, to };
};

/** The distance across any span in the plan, in millimetres, or undefined where the plan has none. */
export const distanceInPlan = (span: AnySpan) => {
  if (isWallSpan(span)) return planDistance(span);
  const ends = endsAlong(span);
  if (!ends) return undefined;
  // An opening's bottom can be below the top of the floor's covering, which is less than nothing above it
  const up = isHeightSpan(span) ? heightDirection(span) : Math.sign(ends.to - ends.from);
  return Math.round((ends.to - ends.from) * up * 1000) / 1000;
};

/** Whether a height is measured up from its first end, 1, or down, -1. */
const heightDirection = ({ from, to }: OpeningSpan) => {
  if (isFloor(from)) return 1;
  if (isFloor(to)) return -1;
  if (isOpeningSide(from) && isOpeningSide(to) && from.opening === to.opening) return from.side === "bottom" ? 1 : -1;
  return Math.sign(sideAt(to as MeasuredSide) - sideAt(from as MeasuredSide)) || 1;
};

/** Whether the plan agrees with any measurement. */
export const agreesWithPlan = (measurement: PlanMeasurement) =>
  withinTolerance(distanceInPlan(measurement), measurement.distance, measurement.tolerance);

/** The ends of any span as drawn: those of openings, beside their wall. A height has those of its opening's width. */
export const drawnEnds = (span: AnySpan): { start: Point; end: Point } => {
  if (isWallSpan(span)) return spanEnds(span);
  const wall = wallOf(span);
  if (!wall) return { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } };
  const { from, to } = (isHeightSpan(span) ? undefined : endsAlong(span)) ?? openingSpan(openingOf(span));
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
const sideKey = (opening: Opening, side: LiningSide) => `${opening.id} ${side}`;
const keyOf = (end: End) => (isOpeningSide(end) ? sideKey(end.opening, end.side) : FIXED);
const opposite = { left: "right", right: "left", head: "bottom", bottom: "head" } as const;

/** Whether a span is from the floor to the bottom of an opening, or just of this one. */
const isAboveFloor = (span: AnySpan, opening?: Opening) =>
  !isWallSpan(span) &&
  (isFloor(span.from) || isFloor(span.to)) &&
  [span.from, span.to].some(
    (end) => isOpeningSide(end) && end.side === "bottom" && (!opening || end.opening === opening),
  );

/**
 * Which sides of openings measurements link to each other, and to other walls and the floor, which stay where they are.
 * The bottoms of doorways at floor level are linked to it without being measured, unless they are in `measured`.
 */
const linkedSides = (
  measurements: readonly OpeningMeasurement[],
  openings: readonly Opening[],
  measured: readonly AnySpan[] = measurements,
) => {
  const parent = new Map<string, string>();
  const root = (key: string): string => {
    const next = parent.get(key);
    return next === undefined ? key : root(next);
  };
  const linked = new Set<string>();
  const link = (a: string, b: string) => {
    linked.add(a).add(b);
    if (root(a) !== root(b)) parent.set(root(a), root(b));
  };
  for (const { from, to } of measurements) link(keyOf(from), keyOf(to));
  for (const opening of openings) {
    if (isAtFloor(opening) && !measured.some((span) => isAboveFloor(span, opening))) {
      link(sideKey(opening, "bottom"), FIXED);
    }
  }
  return {
    isTogether: (a: string, b: string) => root(a) === root(b),
    isFixed: (key: string) => root(key) === root(FIXED),
    isLinked: (key: string) => linked.has(key),
  };
};

const linksBeside = (wall: Wall, span: AnySpan, except?: PlanMeasurement) => {
  const measurements = (wall.level?.openingMeasurements ?? []).filter(
    (measurement) => measurement !== except && measurement.wall === wall,
  );
  return linkedSides(measurements, wall.openings, [...measurements, span]);
};

/** Whether other measurements already fix a span's distance, so that measuring it only checks them. */
export const isCheck = (span: OpeningSpan, except?: PlanMeasurement) => {
  const wall = wallOf(span);
  return !!wall && linksBeside(wall, span, except).isTogether(keyOf(span.from), keyOf(span.to));
};

/** What fits the plan to a measured opening: the opening at either end moving, or its own width or height changing. */
export type OpeningFitChoice = "from" | "to" | "width";

/** What a span's distance can be changed by, the default first. */
export const openingFitChoices = (span: OpeningSpan, except?: PlanMeasurement): OpeningFitChoice[] => {
  const wall = wallOf(span);
  if (!wall) return [];
  if (isSize(span)) return ["width"];
  const links = linksBeside(wall, span, except);
  const ends = (["to", "from"] as const).filter((end) => isOpeningSide(span[end]));
  const free = ends.filter((end) => !links.isFixed(keyOf(span[end])));
  // One that can't move says why
  return free.length > 0 ? free : ends.slice(0, 1);
};

/** How high an opening's bottom is above the structural floor of its level, and its height, in millimetres. */
export type OpeningHeights = { bottom: number; height: number };
export type OpeningChange = OpeningMove & { opening: Opening; heights?: OpeningHeights };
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
    const { bottom, head } = heightsOf(opening);
    const up = { from: bottom, to: head };
    const upAfter = found?.heights
      ? { from: found.heights.bottom, to: found.heights.bottom + found.heights.height }
      : up;
    return { opening, before, after, up, upAfter, changed: !!found };
  });
  const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    a.from < b.to - TOUCHING_MM && b.from < a.to - TOUCHING_MM;
  for (const { opening, before, after, up, upAfter, changed } of placed) {
    if (!changed) continue;
    const height = upAfter.to - upAfter.from;
    if (height < Math.min(up.to - up.from, leastOpeningHeight(opening))) {
      return "The opening would be too low for what is in it.";
    }
    const meets = placed.some(
      (other) =>
        other.opening !== opening &&
        overlap(after, other.after) &&
        !overlap(up, other.up) &&
        overlap(upAfter, other.upAfter),
    );
    if (meets) return "There isn't room for the opening there.";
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
 * whose width changes keeps a side that is measured still, or otherwise its middle. Heights are the same, except that one
 * that nothing else is measured to keeps its bottom still.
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
  const links = linksBeside(wall, span, except);
  const [fromKey, toKey] = [keyOf(span.from), keyOf(span.to)];
  if (links.isTogether(fromKey, toKey)) {
    return { ok: false, error: "Other measurements already fix this distance." };
  }
  const isHeight = isHeightSpan(span);
  const direction = isHeight ? heightDirection(span) : Math.sign(to - from || 1);
  const further = direction * distance - (to - from);
  const shifts = new Map<string, number>();
  const resized = isSize(span) ? openingOf(span) : undefined;
  const sides = isHeight ? (["head", "bottom"] as const) : (["left", "right"] as const);
  /** Moves a side with all those linked to it, and openings with them, except for sides that have to stay. */
  const shift = (key: string, by: number, stays: string) => {
    for (const opening of wall.openings) {
      for (const side of sides) {
        const moved = sideKey(opening, side);
        if (shifts.has(moved) || !links.isTogether(key, moved)) continue;
        shifts.set(moved, by);
        const other = sideKey(opening, opposite[side]);
        if (opening === resized || links.isFixed(other) || links.isTogether(other, stays)) continue;
        shift(other, by, stays);
      }
    }
  };
  if (resized) {
    if (isHeight && !links.isLinked(fromKey) && !links.isLinked(toKey)) {
      if (direction > 0) shift(toKey, further, fromKey);
      else shift(fromKey, -further, toKey);
    } else if (!links.isLinked(fromKey) && !links.isLinked(toKey)) {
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
    const [left, right, head, bottom] = (["left", "right", "head", "bottom"] as const).map(
      (side) => shifts.get(sideKey(opening, side)) ?? 0,
    );
    if (left === 0 && right === 0 && head === 0 && bottom === 0) continue;
    const [before, oldWidth] = [opening.distanceAlongWall.toJson(), opening.width.toJson()];
    const old = heightsOf(opening);
    const lowest = Math.round(old.bottom + bottom);
    const heights = isHeight ? { bottom: lowest, height: Math.round(old.head + head) - lowest } : undefined;
    const change = {
      opening,
      ...(heights && { heights }),
      // Openings are placed in whole millimetres
      distanceAlongWall: Math.round(before + (left + right) / 2),
      width: Math.round((oldWidth + right - left) * 1000) / 1000,
    };
    if (change.width <= 0) return { ok: false, error: "The opening would be too narrow for what is in it." };
    if (heights && heights.height <= 0) return { ok: false, error: "The opening would be too low for what is in it." };
    if (change.distanceAlongWall !== before || change.width !== oldWidth || heights) changes.push(change);
  }
  const error = changesError(wall, changes);
  return error ? { ok: false, error } : { ok: true, kind: "openings", changes };
};

/** Changes openings as worked out to fit a measurement, and returns a function that undoes it. */
export const applyOpeningChanges = (changes: readonly OpeningChange[]) => {
  const undos = changes.map(({ opening, heights, ...move }) => {
    const restoreMove = applyOpeningMove(opening, move);
    if (!heights) return restoreMove;
    const previous = opening.distanceFromFloor;
    const restoreHeight =
      heights.height === openingSize(opening).height ? undefined : resizeOpeningHeight(opening, heights.height);
    if (heights.bottom !== heightsOf(opening).bottom) opening.distanceFromFloor = Distance.fromJson(heights.bottom);
    return () => {
      restoreHeight?.();
      opening.distanceFromFloor = previous;
      restoreMove();
    };
  });
  return () => undos.toReversed().forEach((undo) => undo());
};

/** Which sides of openings on a level are placed from walls or the floor, by measurements that the plan agrees with. */
export const placedSides = (level: Level) => {
  const links = linkedSides(
    level.openingMeasurements.filter(agreesWithPlan),
    level.walls.flatMap((wall) => wall.openings),
    level.openingMeasurements,
  );
  return (opening: Opening, side: LiningSide) => {
    const key = sideKey(opening, side);
    return links.isLinked(key) && links.isFixed(key);
  };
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
export const openingAt = (wall: Wall, along: number) =>
  wall.openings.find((opening) => {
    const { from, to } = openingSpan(opening);
    return along >= from && along <= to;
  });

/** What measures the width of an opening. */
export const widthSpan = (opening: Opening): OpeningSpan => ({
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
 * What places an opening along its wall in one direction, measured on one side of the wall: the nearest corner, or the
 * side of an opening before it that is placed already.
 */
export const cornerSpan = (
  opening: Opening,
  face: WallFace,
  side: "left" | "right",
  isPlaced: (opening: Opening, side: LiningSide) => boolean,
): OpeningSpan | undefined => {
  const { wall } = opening;
  if (!wall?.level) return undefined;
  const to: MeasuredSide = { opening, side, surface: "finished" };
  const direction = side === "right" ? 1 : -1;
  const at = sideAt(to);
  const corner = nearestFace(wall.level.walls, wall, { side: at, near: at, direction, beside: face });
  const beside = wall.openings
    .filter((other) => other !== opening && isPlaced(other, opposite[side]))
    .map((other): MeasuredSide => ({ opening: other, side: opposite[side], surface: "finished" }))
    .map((end) => ({ end, distance: (sideAt(end) - at) * direction }))
    .filter(({ distance }) => distance > TOUCHING_MM)
    .sort((a, b) => a.distance - b.distance)
    .at(0);
  const toCorner = corner && (faceAt(wall, corner, face)! - at) * direction;
  if (beside && (toCorner === undefined || beside.distance < toCorner)) return { from: beside.end, to };
  return corner && { from: corner, to };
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
