import { idWithoutName } from "../ids";
import type { MeasuredSurface, MeasurementMethod } from "../json/Document";
import type { Level } from "../Level";
import { isFloor, isOpeningSide, OpeningMeasurement, type OpeningEnd, type OpeningSpan } from "../Measurement";
import type { Opening } from "../Opening";
import type { Plan } from "../Plan";
import type { Room } from "../Room";
import type { Wall, WallFace } from "../Wall";
import { openingSize } from "./openingArrangement";
import {
  agreesWithPlan,
  applyOpeningChanges,
  cornerSpan,
  distanceInPlan,
  drawnEnds,
  facesToMeasure,
  faceToMeasure,
  fitOpeningMeasurement,
  isCheck,
  isAtFloor,
  openingFitChoices,
  placedSides,
  widthSpan,
} from "./openingMeasurements";
import { alongWall } from "./measurements";
import { openingSpan } from "./openingMove";
import { roomPolygon } from "./roomPolygon";

/*
 * Measuring everything about one opening together, which is how it is done in the house, and which opening to measure
 * next. Each figure is a measurement of its own in the plan.
 */

type Point = { x: number; y: number };

/** What is measured of an opening: its size, either side from what is beside it, and its bottom above the floor. */
export type FigureKind = "left" | "right" | "width" | "aboveFloor" | "height";
export type OpeningFigure = {
  kind: FigureKind;
  span: OpeningSpan;
  /** The measurement taken of it before, if there is one. */
  measurement?: OpeningMeasurement;
};
export type OpeningFigures = Partial<Record<FigureKind, OpeningFigure>> & Record<"width" | "height", OpeningFigure>;

// The order they are fitted in: an opening is moved to its place first, so that changing its size keeps the side placed
const fittingOrder: readonly FigureKind[] = ["left", "right", "width", "aboveFloor", "height"];
// The side of an opening with an odd width is at half a millimetre, which nothing can be moved to fit
const ROUNDING_MM = 0.5;

/** Which figure of an opening a span is, or undefined for one that isn't to it. */
const figureKind = (opening: Opening, { from, to }: OpeningSpan): FigureKind | undefined => {
  const isOwn = (end: OpeningEnd) => isOpeningSide(end) && end.opening === opening;
  const own = [from, to].filter(isOpeningSide).filter(isOwn);
  if (own.length === 0) return undefined;
  const { side } = own[0];
  const isUp = side === "head" || side === "bottom";
  if (own.length === 2) return isUp ? "height" : "width";
  if (!isUp) return side;
  // One to another opening's head or bottom isn't asked for here
  if (!isFloor(from) && !isFloor(to)) return undefined;
  return side === "head" ? "height" : "aboveFloor";
};

const withFloor = ({ from, to }: OpeningSpan, surface: MeasuredSurface): OpeningSpan => {
  const change = (end: OpeningEnd) => (isFloor(end) ? { ...end, surface } : end);
  return { from: change(from), to: change(to) };
};

/** What to measure of an opening from one side of its wall, and what has been. */
export const openingFigures = (
  opening: Opening,
  face: WallFace,
  { floor, aboveFloor }: { floor: MeasuredSurface; aboveFloor: boolean },
): OpeningFigures => {
  const level = opening.wall?.level;
  const taken = new Map<FigureKind, OpeningMeasurement>();
  for (const measurement of level?.openingMeasurements ?? []) {
    const kind = figureKind(opening, measurement);
    if (kind && !taken.has(kind)) taken.set(kind, measurement);
  }
  const isPlaced = level ? placedSides(level) : () => false;
  const figure = (kind: FigureKind, usual: () => OpeningSpan | undefined): OpeningFigure | undefined => {
    const measurement = taken.get(kind);
    const span = measurement ? { from: measurement.from, to: measurement.to } : usual();
    return span && { kind, span: withFloor(span, floor), measurement };
  };
  const beside = { floor: face, surface: floor };
  const bottom = { opening, side: "bottom" as const, surface: "finished" as const };
  const isAbove = aboveFloor || taken.has("aboveFloor");
  return {
    left: figure("left", () => cornerSpan(opening, face, "left", isPlaced)),
    right: figure("right", () => cornerSpan(opening, face, "right", isPlaced)),
    width: figure("width", () => widthSpan(opening))!,
    aboveFloor: isAbove ? figure("aboveFloor", () => ({ from: beside, to: bottom })) : undefined,
    height: figure("height", () => ({
      from: isAbove ? bottom : beside,
      to: { opening, side: "head", surface: "finished" },
    }))!,
  };
};

/**
 * What an opening's side is measured from: another opening, or a wall, with the room on its other side, or none for an
 * exterior one.
 */
export const measuredFrom = (
  opening: Opening,
  face: WallFace,
  { span }: OpeningFigure,
): { opening: Opening } | { wall: Wall; beyond?: Room } | undefined => {
  for (const end of [span.from, span.to]) {
    if (isOpeningSide(end)) {
      if (end.opening !== opening) return { opening: end.opening };
    } else if (!isFloor(end)) {
      // Beside the opening, as a long wall can have several rooms along it
      const along = alongWall(end.wall, middleOf(openingMark(opening, face))) / 1000;
      const beyond = end.wall.roomAgainst(end.face === "A" ? "B" : "A", along);
      return { wall: end.wall, beyond: beyond?.makesFacesExterior ? undefined : beyond };
    }
  }
};

/** The side of an opening to place it by: one that it is placed by already, or else the one nearer to what is beside it. */
export const sideToMeasure = (opening: Opening, { left, right }: OpeningFigures): "left" | "right" | undefined => {
  const level = opening.wall?.level;
  const isPlaced = level ? placedSides(level) : () => false;
  const ranked = [left, right].flatMap((figure) => {
    if (!figure) return [];
    const side = figure.kind as "left" | "right";
    const rank = !figure.measurement ? 1 : isPlaced(opening, side) ? 0 : 2;
    return [{ side, rank, distance: distanceInPlan(figure.span) ?? Infinity }];
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.distance - b.distance).at(0)?.side;
};

/**
 * A figure as entered, and what it was measured with, as one too short for a laser can be taken with a tape. One without a
 * distance removes the measurement taken before.
 */
export type EnteredFigure = {
  figure: OpeningFigure;
  distance?: number;
  method?: MeasurementMethod;
  tolerance?: number;
  /**
   * Whether the plan is changed to fit it. By default it is, even within the tolerance, as what was measured is better than
   * what was estimated, but not for one saved before that the plan already agrees with.
   */
  update?: boolean;
};
/** Where an opening's edges are, in millimetres along its wall and up from the structural floor of its level. */
export type OpeningPlace = { from: number; to: number; bottom: number; height: number };
export type FiguresFit = {
  /** What changes in the plan, for the opening measured and any others that go with it. */
  changes: { opening: Opening; before: OpeningPlace; after: OpeningPlace }[];
  /** Figures that the plan can't be changed to fit, and why. They are recorded all the same. */
  problems: { kind: FigureKind; error: string }[];
  /** Figures that differ from the plan and can be fitted, and whether they are. One that only checks others can't be. */
  updates: Partial<Record<FigureKind, boolean>>;
};

const placeOf = (opening: Opening): OpeningPlace => ({
  ...openingSpan(opening),
  bottom: opening.distanceFromFloor?.toJson() ?? 0,
  height: openingSize(opening).height,
});

/**
 * Records what was measured of an opening, and changes openings to fit what they don't agree with within its tolerance.
 * Returns what changed, and a function that undoes it all.
 */
export const applyOpeningFigures = (
  plan: Plan,
  opening: Opening,
  entries: readonly EnteredFigure[],
  /** When they were measured, as year-month-day. */
  date: string,
): FiguresFit & { undo: () => void } => {
  const openings = opening.wall?.openings ?? [];
  const before = new Map(openings.map((item) => [item, placeOf(item)]));
  const undos: (() => void)[] = [];
  const setMeasurements = (next: Plan["measurements"]) => {
    const previous = plan.measurements;
    plan.measurements = next;
    undos.push(() => {
      plan.measurements = previous;
    });
  };
  const removed = entries.flatMap(({ figure, distance }) =>
    distance === undefined && figure.measurement ? [figure.measurement] : [],
  );
  if (removed.length > 0) {
    setMeasurements(plan.measurements.filter((item) => !removed.some((other) => other === item)));
  }
  const problems: FiguresFit["problems"] = [];
  const updates: FiguresFit["updates"] = {};
  const differs = (span: OpeningSpan, distance: number) =>
    Math.abs((distanceInPlan(span) ?? Infinity) - distance) > ROUNDING_MM;
  // Before fitting any changes the others
  const different = new Set(
    entries.filter(({ figure, distance }) => distance !== undefined && differs(figure.span, distance)),
  );
  const entered = fittingOrder.flatMap((kind) => entries.filter(({ figure }) => figure.kind === kind));
  for (const entry of entered) {
    const { figure, distance, method, tolerance } = entry;
    if (distance === undefined) continue;
    const { span, kind } = figure;
    let { measurement } = figure;
    if (measurement) {
      const taken = measurement;
      const previous = { ...taken };
      undos.push(() => Object.assign(taken, previous));
    } else {
      measurement = new OpeningMeasurement(idWithoutName(plan, "measurement"), span.from, span.to, distance);
      setMeasurements([...plan.measurements, measurement]);
    }
    // One measured again is dated again
    const isNew = !figure.measurement || measurement.distance !== distance;
    if (isNew) measurement.date = date;
    measurement.distance = distance;
    measurement.from = { ...span.from };
    measurement.to = { ...span.to };
    measurement.method = method;
    measurement.explicitTolerance = tolerance;
    const agrees = agreesWithPlan(measurement);
    if (isCheck(measurement, measurement)) {
      // Fitting it would put out those that it checks
      if (agrees) continue;
    } else {
      const update = entry.update ?? (isNew || !agrees);
      if (different.has(entry)) updates[kind] = update;
      if (!update) continue;
    }
    if (!differs(measurement, distance)) continue;
    const choices = openingFitChoices(measurement, measurement);
    // This opening rather than another that it is measured from
    const own = choices.find((choice) => {
      const end = choice === "from" ? measurement.from : measurement.to;
      return isOpeningSide(end) && end.opening === opening;
    });
    const choice = own ?? choices.at(0);
    if (!choice) continue;
    const fit = fitOpeningMeasurement(measurement, distance, choice, measurement);
    if (fit.ok) undos.push(applyOpeningChanges(fit.changes));
    else problems.push({ kind, error: fit.error });
  }
  const changes = openings.flatMap((item) => {
    const [was, after] = [before.get(item)!, placeOf(item)];
    const isSame = (Object.keys(was) as (keyof OpeningPlace)[]).every((key) => was[key] === after[key]);
    return isSame ? [] : [{ opening: item, before: was, after }];
  });
  return { changes, problems, updates, undo: () => undos.toReversed().forEach((undo) => undo()) };
};

/** An opening to measure next, from one side of its wall. `key` is for skipping it. */
export type SuggestedOpening = {
  key: string;
  opening: Opening;
  face: WallFace;
  /** Shows where it is on the plan. */
  span: OpeningSpan;
  room?: Room;
  /** Whether it was measured, but the plan has changed since or couldn't be made to fit. */
  broken: boolean;
};
export type OpeningProgress = { total: number; done: number; next?: SuggestedOpening };

const middleOf = (span: Parameters<typeof drawnEnds>[0]): Point => {
  const { start, end } = drawnEnds(span);
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
};

/** What shows an opening on the plan: the width of it, beside its wall on the side measured, as a height is drawn. */
export const openingMark = (opening: Opening, face: WallFace): OpeningSpan => ({
  from: { floor: face, surface: "finished" },
  to: { opening, side: "head", surface: "finished" },
});

const roomAt = (opening: Opening, face: WallFace) => opening.wall?.roomAgainst(face, opening.distanceAlongWall.metres);

/** The room that something was last measured in, and where in it. */
const lastMeasured = (level: Level): { point: Point; room?: Room; opening?: Opening } | undefined => {
  const all = level.building?.plan?.measurements ?? [];
  const [wall, opening] = [level.measurements.at(-1), level.openingMeasurements.at(-1)];
  const last = wall && opening ? (all.indexOf(wall) > all.indexOf(opening) ? wall : opening) : (wall ?? opening);
  if (!last) return undefined;
  if (!(last instanceof OpeningMeasurement)) {
    return { point: middleOf(last), room: last.from.wall.roomAgainst(last.from.face) };
  }
  const measured = [last.to, last.from].find(isOpeningSide)!.opening;
  return { ...openingStart(measured, faceToMeasure(measured)), opening: measured };
};

const openingStart = (opening: Opening, face: WallFace) => ({
  point: middleOf(openingMark(opening, face)),
  room: roomAt(opening, face),
});

/** How far clockwise round a room from one point to another, as seen on the plan, from just above 0 up to a full turn. */
const turnBetween = (room: Room, from: Point, to: Point) => {
  const polygon = roomPolygon(room);
  const centre = {
    x: polygon.reduce((sum, { x }) => sum + x, 0) / polygon.length,
    y: polygon.reduce((sum, { y }) => sum + y, 0) / polygon.length,
  };
  const angle = (point: Point) => Math.atan2(point.y - centre.y, point.x - centre.x);
  const turn = angle(to) - angle(from);
  return turn <= 1e-9 ? turn + Math.PI * 2 : turn;
};

/**
 * How many of a level's openings are fully measured, and which to measure next: round the room last measured in, or the
 * one that `after` was measured from, and then the nearest in another. An opening that can't be placed from a corner isn't
 * counted. `skipped` are the keys of those put off, which come after all others, the first skipped first.
 */
export const openingProgress = (
  level: Level,
  skipped: readonly string[] = [],
  after?: { opening: Opening; face: WallFace },
): OpeningProgress => {
  const isPlaced = placedSides(level);
  const isAcross = (opening: Opening) => isPlaced(opening, "left") && isPlaced(opening, "right");
  const openings = level.walls
    .filter((wall: Wall) => !wall.virtual)
    .flatMap((wall) => wall.openings)
    .filter(
      (opening) =>
        isAcross(opening) ||
        facesToMeasure(opening).some((face) =>
          (["left", "right"] as const).some((side) => cornerSpan(opening, face, side, isPlaced)),
        ),
    );
  const left = openings.filter(
    (opening) => !(isAcross(opening) && isPlaced(opening, "head") && isPlaced(opening, "bottom")),
  );
  const broken = new Set(
    level.openingMeasurements
      .filter((measurement) => !agreesWithPlan(measurement))
      .flatMap(({ from, to }) => [from, to].filter(isOpeningSide).map(({ opening }) => opening)),
  );
  const last = after ? { ...openingStart(after.opening, after.face), opening: after.opening } : lastMeasured(level);
  const order = (opening: Opening) => {
    // A doorway can be measured from the room being gone round, even if it is usually from the other side
    const here = last?.room && facesToMeasure(opening).find((face) => roomAt(opening, face) === last.room);
    const face = faceToMeasure(opening, here);
    const { point, room } = openingStart(opening, face);
    const key = `opening ${opening.id}`;
    const inRoom = !!last?.room && room === last.room;
    const near = last ? Math.hypot(point.x - last.point.x, point.y - last.point.y) : 0;
    const along = inRoom && last.opening ? turnBetween(last.room!, last.point, point) : near;
    return {
      suggested: { key, opening, face, span: openingMark(opening, face), room, broken: broken.has(opening) },
      order: [
        opening === after?.opening ? 1 : 0,
        skipped.indexOf(key),
        broken.has(opening) ? 1 : 0,
        inRoom ? 0 : 1,
        along,
      ],
    };
  };
  const [next] = left.map(order).sort((a, b) => {
    const index = a.order.findIndex((value, place) => value !== b.order[place]);
    return index < 0 ? 0 : a.order[index] - b.order[index];
  });
  return { total: openings.length, done: openings.length - left.length, next: next?.suggested };
};

/** Whether the height of an opening's bottom above the floor is asked for from the start. */
export const asksAboveFloor = (opening: Opening) => !isAtFloor(opening);
