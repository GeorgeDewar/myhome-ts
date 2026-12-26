import {
  alongWall,
  canMeasureBetween,
  faceTowards,
  measurementHolds,
  planDistance,
  spanAcross,
  spanAlongSwipe,
  spanEnds,
} from "../model/geom/measurements";
import type { MeasuredFace, MeasuredSpan, Measurement } from "../model/Measurement";
import type { Wall } from "../model/Wall";
import { wallPositionAtPoint } from "./planView2DHelpers";
import { toPoint } from "./renderPolygons";

type Point = { x: number; y: number };

// Teal where the plan agrees with a measurement, and red where it doesn't
const HOLDS_COLOUR = "#0f6f68";
const BROKEN_COLOUR = "#d64545";
const PREVIEW_COLOUR = "#2680c2";
const TICK_PIXELS = 5;
const HIT_PIXELS = 6;

/** The first face picked with the Measure tool, and where along its wall in millimetres. */
export type MeasureStart = { face: MeasuredFace; distanceAlongWall: number };
/** What a click with the Measure tool picks: a whole span, or the first of two faces. */
export type MeasurePick =
  { kind: "span"; span: MeasuredSpan } | { kind: "start"; start: MeasureStart } | { kind: "refused"; reason: string };
/** A measurement being entered, with the walls that would move to fit it. */
export type MeasurePreview = {
  span: MeasuredSpan;
  distance?: number;
  moving: readonly Wall[];
  /** The measurement being changed, which this is drawn in place of. */
  replaces?: Measurement;
};

/**
 * What the Measure tool picks at a point. On a wall, it is the face on that side of it, the second of which completes a
 * span; elsewhere it is straight across the room, even after a first face, which may have been picked by mistake.
 */
export const measurePickAt = (
  walls: Wall[],
  point: Point,
  tolerance: number,
  start?: MeasureStart,
): MeasurePick | undefined => {
  const solid = walls.filter((wall) => !wall.virtual);
  const hit = wallPositionAtPoint(solid, point, tolerance);
  if (!hit) {
    const span = spanAcross(solid, point);
    return span && { kind: "span", span };
  }
  const face: MeasuredFace = { wall: hit.wall, face: faceTowards(hit.wall, point), surface: "finished" };
  if (!start) return { kind: "start", start: { face, distanceAlongWall: alongWall(hit.wall, point) } };
  const from = start.face;
  if (from.wall === face.wall && from.face === face.face) return undefined;
  if (from.wall.level !== face.wall.level) {
    return { kind: "refused", reason: "Measure between walls on one level of one building." };
  }
  if (!canMeasureBetween(from.wall, face.wall)) {
    return { kind: "refused", reason: "Measure between walls that are parallel." };
  }
  return { kind: "span", span: { from, to: face, distanceAlongWall: start.distanceAlongWall } };
};

/** What the Measure tool picks by swiping or dragging from one point to another. */
export const measurePickAlong = (walls: Wall[], start: Point, end: Point): MeasurePick => {
  const span = spanAlongSwipe(walls, start, end);
  return span ? { kind: "span", span } : { kind: "refused", reason: "There aren't walls to measure between that way." };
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
  if (bold || width + 16 < pixels) {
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

/** What a measurement says on the plan: its distance, and the plan's when that differs too much. */
const measurementText = (measurement: Measurement, holds: boolean) => {
  if (holds) return String(measurement.distance);
  const plan = planDistance(measurement);
  return `${measurement.distance} (plan ${plan === undefined ? "not parallel" : Math.round(plan)})`;
};

export const drawMeasurements = (
  context: CanvasRenderingContext2D,
  measurements: readonly Measurement[],
  selected: ReadonlySet<unknown>,
  scale: number,
) => {
  // Those selected last, over the others
  for (const bold of [false, true]) {
    for (const measurement of measurements) {
      if (selected.has(measurement) !== bold) continue;
      const holds = measurementHolds(measurement);
      const colour = holds ? HOLDS_COLOUR : BROKEN_COLOUR;
      drawDimension(context, spanEnds(measurement), measurementText(measurement, holds), scale, { colour, bold });
    }
  }
};

/** Tints the walls that would move, and draws what is being measured with its distance. */
export const drawMeasurePreview = (
  context: CanvasRenderingContext2D,
  { span, distance, moving }: MeasurePreview,
  scale: number,
) => {
  context.save();
  context.fillStyle = "rgba(38, 128, 194, 0.3)";
  context.strokeStyle = PREVIEW_COLOUR;
  context.lineWidth = 1.5 / scale;
  for (const wall of moving) {
    context.beginPath();
    wall
      .basicPolygon2D()
      .map(toPoint)
      .forEach(({ x, y }, index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.closePath();
    context.fill();
    context.stroke();
  }
  context.restore();
  const text = distance ?? Math.round(planDistance(span) ?? 0);
  drawDimension(context, spanEnds(span), String(text), scale, { colour: PREVIEW_COLOUR, bold: true, dashed: true });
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
  measurements: readonly Measurement[],
  point: Point,
  scale: number,
  extraPixels = 0,
): Measurement | undefined => {
  let best: { measurement: Measurement; distance: number } | undefined;
  for (const measurement of measurements) {
    const { start, end } = spanEnds(measurement);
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
