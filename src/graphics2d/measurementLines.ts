import {
  alongWall,
  canMeasureBetween,
  faceTowards,
  linesToSurfaces,
  spanAcross,
  spanAlongSwipe,
  spanEnds,
  spanMovedAlong,
  type StartCorner,
} from "../model/geom/measurements";
import type { MeasurementProgress } from "../model/geom/measurementProgress";
import {
  agreesWithPlan,
  distanceInPlan,
  drawnEnds,
  openingAt,
  openingSpanAlong,
} from "../model/geom/openingMeasurements";
import { openingMark } from "../model/geom/openingFigures";
import {
  isHeightSpan,
  isWallSpan,
  Measurement,
  type AnySpan,
  type MeasuredFace,
  type MeasuredSpan,
  type PlanMeasurement,
} from "../model/Measurement";
import { Opening } from "../model/Opening";
import type { Wall, WallFace } from "../model/Wall";
import { drawMoveArrow, formatMillimetres, HIT_RADIUS, STEP_METRES } from "./lineHandles";
import { openingPolygon, wallPositionAtPoint } from "./planView2DHelpers";
import { toPoint } from "./renderPolygons";

type Point = { x: number; y: number };

// Teal where the plan agrees with a measurement, and red where it doesn't
const HOLDS_COLOUR = "#0f6f68";
const BROKEN_COLOUR = "#d64545";
const PREVIEW_COLOUR = "#2680c2";
// Walls whose place is confirmed by measurements, and those still to be
const CONFIRMED_COLOUR = "#0f8f84";
const REMAINING_COLOUR = "#e39a3b";
const TICK_PIXELS = 5;
const HIT_PIXELS = 6;
// How far the middle of the arrow that moves a measurement is from its line, clear of its distance
const ARROW_PIXELS = 23;

/** The first face picked with the Measure tool, and where along its wall in millimetres. */
export type MeasureStart = { face: MeasuredFace; distanceAlongWall: number };
/** What a click with the Measure tool picks: a whole span, an opening from one side, or the first of two faces. */
export type MeasurePick =
  | { kind: "span"; span: AnySpan }
  | { kind: "opening"; opening: Opening; face: WallFace }
  | { kind: "start"; start: MeasureStart }
  | { kind: "refused"; reason: string };
/** A measurement being entered, with the walls or openings that would change to fit it. */
export type MeasurePreview = {
  span: AnySpan;
  distance?: number;
  moving: readonly (Wall | Opening)[];
  /** The measurement being changed, which this is drawn in place of. */
  replaces?: PlanMeasurement;
};

/**
 * What the Measure tool picks at a point. On a wall, it is the face on that side of it, the second of which completes a
 * span; elsewhere it is straight across the room, even after a first face, which may have been picked by mistake. Walls of
 * the ghost level can be picked where none of this one's are.
 */
export const measurePickAt = (
  walls: Wall[],
  point: Point,
  tolerance: number,
  picked?: MeasureStart,
  ghostWalls: readonly Wall[] = [],
): MeasurePick | undefined => {
  const solid = walls.filter((wall) => !wall.virtual);
  const solidGhosts = ghostWalls.filter((wall) => !wall.virtual);
  const hit = wallPositionAtPoint(solid, point, tolerance) ?? wallPositionAtPoint(solidGhosts, point, tolerance);
  // One picked before going to another level, or hiding the ghost level, may no longer show
  const start = picked && [...solid, ...solidGhosts].includes(picked.face.wall) ? picked : undefined;
  if (!hit) {
    const span = spanAcross(solid, point);
    return span && { kind: "span", span };
  }
  // With a face picked already, an opening is in the way of the face to measure to
  const opening = start || solidGhosts.includes(hit.wall) ? undefined : openingAt(hit.wall, hit.distance);
  if (opening) return { kind: "opening", opening, face: faceTowards(hit.wall, point) };
  const face: MeasuredFace = { wall: hit.wall, face: faceTowards(hit.wall, point), surface: "finished" };
  if (!start) return { kind: "start", start: { face, distanceAlongWall: alongWall(hit.wall, point) } };
  const from = start.face;
  if (from.wall === face.wall && from.face === face.face) return undefined;
  const reason = whyNotMeasured(from.wall, face.wall, solidGhosts);
  if (reason) return { kind: "refused", reason };
  return { kind: "span", span: { from, to: face, distanceAlongWall: start.distanceAlongWall } };
};

/** Why two walls can't be measured between, or undefined if they can. */
const whyNotMeasured = (from: Wall, to: Wall, ghostWalls: readonly Wall[]) => {
  if (from.level?.building !== to.level?.building) return "Measure between walls of one building.";
  // It would belong to the other level, and so not show on this one
  if (ghostWalls.includes(from) && ghostWalls.includes(to)) {
    return `Both walls are on ${to.level?.name}. Go to that level to measure between them.`;
  }
  if (!canMeasureBetween(from, to)) return "Measure between walls that are parallel.";
};

/**
 * What the Measure tool picks by swiping or dragging from one point to another. A wall of the ghost level is measured to
 * only when an end is on it and on none of this level's, so that showing that level doesn't change other measurements.
 */
export const measurePickAlong = (
  walls: Wall[],
  start: Point,
  end: Point,
  { ghostWalls, tolerance }: { ghostWalls: readonly Wall[]; tolerance: number } = { ghostWalls: [], tolerance: 0 },
): MeasurePick => {
  const opening = openingSpanAlong(walls, start, end, tolerance);
  if (opening) return { kind: "span", span: opening };
  const [solid, solidGhosts] = [walls, ghostWalls].map((all) => all.filter((wall) => !wall.virtual));
  const ghostAt = (point: Point) =>
    wallPositionAtPoint(solid, point, tolerance) ? undefined : wallPositionAtPoint(solidGhosts, point, tolerance)?.wall;
  const span = spanAlongSwipe(walls, start, end, { start: ghostAt(start), end: ghostAt(end) });
  const reason = span && whyNotMeasured(span.from.wall, span.to.wall, solidGhosts);
  if (reason) return { kind: "refused", reason };
  return span
    ? { kind: "span", span }
    : { kind: "refused", reason: "Nothing measured, as that didn't go between two parallel walls." };
};

const drawDimension = (
  context: CanvasRenderingContext2D,
  { start, end }: { start: Point; end: Point },
  text: string,
  scale: number,
  { colour, bold = false, dashed = false }: { colour: string; bold?: boolean; dashed?: boolean },
) => {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const pixels = length * scale;
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  context.save();
  // In screen pixels along the line, from its middle, as text is drawn badly at a fraction of a unit high
  context.translate((start.x + end.x) / 2, (start.y + end.y) / 2);
  context.rotate(angle);
  context.scale(1 / scale, 1 / scale);
  context.strokeStyle = colour;
  context.lineWidth = bold ? 2.5 : 1.25;
  context.beginPath();
  for (const side of [-1, 1]) {
    context.moveTo((side * pixels) / 2, -TICK_PIXELS);
    context.lineTo((side * pixels) / 2, TICK_PIXELS);
  }
  context.stroke();
  if (dashed) context.setLineDash([6, 4]);
  context.beginPath();
  context.moveTo(-pixels / 2, 0);
  context.lineTo(pixels / 2, 0);
  context.stroke();
  context.setLineDash([]);
  context.font = `${bold ? "600 " : ""}12px "IBM Plex Sans", sans-serif`;
  const width = context.measureText(text).width;
  // Too short a line shows its distance only when it is selected or being entered
  if (text && (bold || width + 16 < pixels)) {
    // Read from the bottom or the right, never upside down
    if (angle >= Math.PI / 2 - 1e-6 || angle < -Math.PI / 2 - 1e-6) context.rotate(Math.PI);
    context.textAlign = "center";
    context.textBaseline = "middle";
    const beside = width + 16 < pixels ? 0 : -14;
    context.fillStyle = "rgba(255, 255, 255, 0.92)";
    context.fillRect(-width / 2 - 4, beside - 8, width + 8, 16);
    context.fillStyle = colour;
    context.fillText(text, 0, beside + 1);
  }
  context.restore();
};

/** Draws a measured span, with dashed lines back to the surfaces that it is measured past the ends of. */
const drawSpan = (
  context: CanvasRenderingContext2D,
  span: AnySpan,
  text: string,
  scale: number,
  style: { colour: string; bold?: boolean; dashed?: boolean },
) => {
  context.save();
  context.strokeStyle = style.colour;
  context.lineWidth = 1.25 / scale;
  // Short enough to see beside the ends of the measurement
  context.setLineDash([2.5 / scale, 2 / scale]);
  context.beginPath();
  for (const { start, end } of !isWallSpan(span) ? [] : linesToSurfaces(span)) {
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
  }
  context.stroke();
  context.restore();
  drawDimension(context, drawnEnds(span), text, scale, style);
};

/** What a measurement says on the plan: its distance, and how much more or less that is than the plan's, if it is. */
const measurementText = (measurement: PlanMeasurement) => {
  const plan = distanceInPlan(measurement);
  if (plan === undefined) return `${measurement.distance} (not parallel)`;
  const exact = measurement.distance - plan;
  // The side of an opening with an odd width is at half a millimetre
  const difference = Math.abs(exact) <= 0.5 ? 0 : Math.round(exact);
  if (difference === 0) return String(measurement.distance);
  return `${measurement.distance} (${difference > 0 ? "+" : "−"}${Math.abs(difference)})`;
};

export const drawMeasurements = (
  context: CanvasRenderingContext2D,
  measurements: readonly PlanMeasurement[],
  selected: ReadonlySet<unknown>,
  scale: number,
) => {
  // Those selected last, over the others
  for (const bold of [false, true]) {
    for (const measurement of measurements) {
      if (selected.has(measurement) !== bold) continue;
      const colour = agreesWithPlan(measurement) ? HOLDS_COLOUR : BROKEN_COLOUR;
      drawSpan(context, measurement, measurementText(measurement), scale, { colour, bold });
    }
  }
};

/** Shows a measurement elsewhere along its walls, returning a function that puts it back. */
export const applyMeasurementMove = (measurement: Measurement, distanceAlongWall: number) => {
  const before = measurement.distanceAlongWall;
  measurement.distanceAlongWall = distanceAlongWall;
  return () => {
    measurement.distanceAlongWall = before;
  };
};

/** Where the arrow that moves a measurement along its walls is, and which way it goes. */
const moveArrow = (span: MeasuredSpan, scale: number) => {
  const { start, end } = spanEnds(span);
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const across = { x: -(end.y - start.y) / length, y: (end.x - start.x) / length };
  // Below its distance, or to the right of one that reads upwards, as a distance too long for its line is on the other side
  const side = across.y > 1e-6 || (across.y > -1e-6 && across.x > 0) ? 1 : -1;
  const centre = {
    x: (start.x + end.x) / 2 + (across.x * side * ARROW_PIXELS) / scale,
    y: (start.y + end.y) / 2 + (across.y * side * ARROW_PIXELS) / scale,
  };
  return { centre, across };
};

/** Draws the arrow that moves a measurement along its walls, unless they are no longer parallel. */
export const drawMeasurementHandle = (context: CanvasRenderingContext2D, span: MeasuredSpan, scale: number) => {
  if (spanMovedAlong(span, 0) === undefined) return;
  const { centre, across } = moveArrow(span, scale);
  drawMoveArrow(context, centre, across, scale);
};

/** Whether a point is on the arrow that moves a measurement. */
export const isOnMeasurementHandle = (span: MeasuredSpan, point: Point, scale: number, radius = HIT_RADIUS) => {
  if (spanMovedAlong(span, 0) === undefined) return false;
  const { centre } = moveArrow(span, scale);
  return Math.hypot(point.x - centre.x, point.y - centre.y) * scale <= radius;
};

/**
 * Where dragging a measurement by an offset in metres puts it along its wall, in 10 mm steps unless `free`, and what to
 * say about it.
 */
export const measurementDrag = (span: MeasuredSpan, offset: Point, free: boolean) => {
  const { from, to } = span.from.wall;
  const line = { x: to.x.metres - from.x.metres, y: to.y.metres - from.y.metres };
  const by = (offset.x * line.x + offset.y * line.y) / Math.hypot(line.x, line.y);
  const [before, distanceAlongWall] = [
    spanMovedAlong(span, 0),
    spanMovedAlong(span, free ? by : Math.round(by / STEP_METRES) * STEP_METRES),
  ];
  if (before === undefined || distanceAlongWall === undefined) return undefined;
  return { distanceAlongWall, readout: `Moved ${formatMillimetres(Math.abs(distanceAlongWall - before))} mm` };
};

/** Colours walls by whether measurements fix them to the start corner, leaving gaps at their openings. */
export const drawMeasuredWalls = (
  context: CanvasRenderingContext2D,
  { confirmed, remaining }: MeasurementProgress,
  scale: number,
) => {
  context.save();
  context.globalAlpha = 0.85;
  for (const [walls, colour] of [
    [remaining, REMAINING_COLOUR],
    [confirmed, CONFIRMED_COLOUR],
  ] as const) {
    context.strokeStyle = colour;
    for (const wall of walls) {
      const [from, to] = [toPoint(wall.from), toPoint(wall.to)];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const at = (distance: number) => ({
        x: from.x + ((to.x - from.x) * distance) / length,
        y: from.y + ((to.y - from.y) * distance) / length,
      });
      // Thin walls still show when zoomed out
      context.lineWidth = Math.max(wall.width.metres, 4 / scale);
      context.beginPath();
      let solidFrom = 0;
      const gaps = wall.openings
        .map(({ distanceAlongWall, width }) => [
          distanceAlongWall.metres - width.metres / 2,
          distanceAlongWall.metres + width.metres / 2,
        ])
        .sort((a, b) => a[0] - b[0]);
      for (const [start, end] of [...gaps, [length, length]]) {
        if (start > solidFrom) {
          const [a, b] = [at(solidFrom), at(start)];
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
        }
        solidFrom = Math.max(solidFrom, end);
      }
      context.stroke();
    }
  }
  context.restore();
};

/** Marks the corner that measuring starts from, and those it could start from instead while choosing. */
export const drawStartCorner = (
  context: CanvasRenderingContext2D,
  { point }: StartCorner,
  others: readonly StartCorner[],
  scale: number,
) => {
  const dot = ({ x, y }: Point, radius: number) => {
    context.beginPath();
    context.arc(x, y, radius / scale, 0, Math.PI * 2);
  };
  context.save();
  context.strokeStyle = HOLDS_COLOUR;
  context.fillStyle = "#ffffff";
  context.lineWidth = 2 / scale;
  for (const other of others) {
    dot(other.point, 6);
    context.fill();
    context.stroke();
  }
  context.lineWidth = 3 / scale;
  dot(point, 8);
  context.fill();
  context.stroke();
  context.fillStyle = HOLDS_COLOUR;
  dot(point, 3);
  context.fill();
  // In screen pixels, as text is drawn badly at a fraction of a unit high
  context.translate(point.x, point.y);
  context.scale(1 / scale, 1 / scale);
  context.font = '600 12px "IBM Plex Sans", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "bottom";
  context.lineWidth = 3;
  context.strokeStyle = "#ffffff";
  context.strokeText("Start", 0, -12);
  context.fillText("Start", 0, -12);
  context.restore();
};

/** Draws where to measure next. */
export const drawSuggestedSpan = (context: CanvasRenderingContext2D, span: AnySpan, scale: number) =>
  drawDimension(context, drawnEnds(span), "", scale, { colour: PREVIEW_COLOUR, bold: true, dashed: true });

/** The corner nearest a point, within some distance of it. */
export const cornerAtPoint = (corners: readonly StartCorner[], point: Point, within: number) => {
  const distance = (corner: StartCorner) => Math.hypot(corner.point.x - point.x, corner.point.y - point.y);
  return corners
    .filter((corner) => distance(corner) <= within)
    .sort((a, b) => distance(a) - distance(b))
    .at(0);
};

/** Tints an opening that would be measured by clicking there. */
export const drawOpeningHover = (context: CanvasRenderingContext2D, opening: Opening, face: WallFace, scale: number) =>
  drawMeasurePreview(context, { span: openingMark(opening, face), moving: [opening] }, scale);

/**
 * Tints the walls or openings that would change, and draws what is being measured with its distance. A height can't be seen
 * from above, so it only has its opening tinted.
 */
export const drawMeasurePreview = (
  context: CanvasRenderingContext2D,
  { span, distance, moving }: MeasurePreview,
  scale: number,
) => {
  context.save();
  context.fillStyle = "rgba(38, 128, 194, 0.3)";
  context.strokeStyle = PREVIEW_COLOUR;
  context.lineWidth = 1.5 / scale;
  for (const item of moving) {
    context.beginPath();
    const outline: { x: number; y: number }[] =
      item instanceof Opening ? (item.wall ? openingPolygon(item.wall, item) : []) : item.basicPolygon2D().map(toPoint);
    outline.forEach(({ x, y }, index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.closePath();
    context.fill();
    context.stroke();
  }
  context.restore();
  if (isHeightSpan(span)) return;
  const text = distance ?? Math.round(distanceInPlan(span) ?? 0);
  drawSpan(context, span, String(text), scale, { colour: PREVIEW_COLOUR, bold: true, dashed: true });
};

/** Marks the face that a measurement starts from. */
export const drawMeasureStart = (context: CanvasRenderingContext2D, { face }: MeasureStart, scale: number) => {
  const { wall } = face;
  const [from, to] = [toPoint(wall.from), toPoint(wall.to)];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const side = ((face.face === "A" ? 1 : -1) * wall.width.metres) / 2 / length;
  const offset = { x: -(to.y - from.y) * side, y: (to.x - from.x) * side };
  context.save();
  context.strokeStyle = PREVIEW_COLOUR;
  context.lineWidth = 4 / scale;
  context.beginPath();
  context.moveTo(from.x + offset.x, from.y + offset.y);
  context.lineTo(to.x + offset.x, to.y + offset.y);
  context.stroke();
  context.restore();
};

/** The measurement whose line is at a point, the nearest where there are several. */
export const measurementAtPoint = (
  measurements: readonly PlanMeasurement[],
  point: Point,
  scale: number,
  extraPixels = 0,
): PlanMeasurement | undefined => {
  let best: { measurement: PlanMeasurement; distance: number } | undefined;
  for (const measurement of measurements) {
    const { start, end } = drawnEnds(measurement);
    const line = { x: end.x - start.x, y: end.y - start.y };
    const squared = line.x * line.x + line.y * line.y;
    const at = squared === 0 ? 0 : ((point.x - start.x) * line.x + (point.y - start.y) * line.y) / squared;
    const along = Math.min(Math.max(at, 0), 1);
    const distance = Math.hypot(point.x - start.x - line.x * along, point.y - start.y - line.y * along);
    if (distance * scale <= HIT_PIXELS + extraPixels && (!best || distance < best.distance)) {
      best = { measurement, distance };
    }
  }
  return best?.measurement;
};
