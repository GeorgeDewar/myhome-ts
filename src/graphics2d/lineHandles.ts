import type { JsonPosition } from "../model/json/Document";
import type { LineEnd, LineItem, LineMove } from "../model/geom/lineMove";
import { RoofEdgeWall } from "../model/RoofEdgeWall";
import { measuredPositions, type MeasuredPosition } from "../model/geom/measurements";
import { draggedDirectionSnap, drawnDirectionSnap, type DirectionGuide } from "./lineDirections";
import { toPoint } from "./renderPolygons";

type Point = { x: number; y: number };

/**
 * The ways of dragging a selected wall or fence: the dot on an end moves it freely, the arrow beyond an end moves it
 * along the line, the arrow beside the middle moves the whole line at right angles, and the body moves it freely.
 */
export type LineHandle =
  { kind: "endDot"; end: LineEnd } | { kind: "endArrow"; end: LineEnd } | { kind: "perpendicular" } | { kind: "body" };

// Sizes in screen pixels
const DOT_RADIUS = 5;
const ARROW_GAP = 14;
const ARROW_LENGTH = 22;
export const HIT_RADIUS = 10;
export const TOUCH_HIT_RADIUS = 22;
export const SNAP_PIXELS = 10;
const ANGLE_STEP = Math.PI / 12;
export const STEP_METRES = 0.01;

const HANDLE_COLOUR = "#d64545";
const GUIDE_COLOUR = "#c026d3";

const add = (a: Point, b: Point, factor = 1) => ({ x: a.x + b.x * factor, y: a.y + b.y * factor });
const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const toMillimetres = (point: Point): JsonPosition => [Math.round(point.x * 1000) + 0, Math.round(point.y * 1000) + 0];
const roundTo = (value: number, step: number) => Math.round(value / step) * step;

export const lineFrame = (item: LineItem) => {
  const from = toPoint(item.from);
  const to = toPoint(item.to);
  const length = distance(from, to);
  const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  // Towards face A
  const normal = { x: -direction.y, y: direction.x };
  return { from, to, length, direction, normal };
};

const endPoint = (item: LineItem, end: LineEnd) => toPoint(end === "start" ? item.from : item.to);
const outward = (item: LineItem, end: LineEnd) => {
  const { direction } = lineFrame(item);
  return end === "start" ? { x: -direction.x, y: -direction.y } : direction;
};

/** Where each handle sits, in plan metres, for the current scale. */
const handlePositions = (item: LineItem, scale: number) => {
  const { from, to, normal } = lineFrame(item);
  const halfWidth = item.width.metres / 2;
  const arrowCentre = (end: LineEnd) =>
    add(endPoint(item, end), outward(item, end), halfWidth + (ARROW_GAP + ARROW_LENGTH / 2) / scale);
  return {
    startDot: from,
    endDot: to,
    startArrow: arrowCentre("start"),
    endArrow: arrowCentre("end"),
    perpendicular: add(
      { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      normal,
      halfWidth + (ARROW_GAP + ARROW_LENGTH / 2) / scale,
    ),
  };
};

/** The handle under a point, or undefined if the point isn't on the line or one of its handles. */
export const lineHandleAt = (
  item: LineItem,
  point: Point,
  scale: number,
  hitRadius = HIT_RADIUS,
): LineHandle | undefined => {
  const positions = handlePositions(item, scale);
  // With the larger radius for touch, the handles' areas overlap, so the nearest is used
  const candidates: [Point, LineHandle][] = [
    [positions.startDot, { kind: "endDot", end: "start" }],
    [positions.endDot, { kind: "endDot", end: "end" }],
    [positions.startArrow, { kind: "endArrow", end: "start" }],
    [positions.endArrow, { kind: "endArrow", end: "end" }],
    [positions.perpendicular, { kind: "perpendicular" }],
  ];
  const [nearest, handle] = candidates.reduce((best, candidate) =>
    distance(point, candidate[0]) < distance(point, best[0]) ? candidate : best,
  );
  if (distance(point, nearest) * scale <= hitRadius) return handle;
  const { from, length, direction } = lineFrame(item);
  const along = dot(subtract(point, from), direction);
  const across = Math.abs(dot(subtract(point, from), { x: direction.y, y: -direction.x }));
  const halfWidth = item.width.metres / 2;
  if (along >= -halfWidth && along <= length + halfWidth && across <= halfWidth + 3 / scale) return { kind: "body" };
};

const drawArrow = (context: CanvasRenderingContext2D, centre: Point, direction: Point, scale: number) => {
  const half = ARROW_LENGTH / 2 / scale;
  const head = 5 / scale;
  const side = { x: -direction.y, y: direction.x };
  const tip1 = add(centre, direction, half);
  const tip2 = add(centre, direction, -half);
  context.beginPath();
  context.moveTo(tip2.x, tip2.y);
  context.lineTo(tip1.x, tip1.y);
  for (const [tip, sign] of [
    [tip1, 1],
    [tip2, -1],
  ] as const) {
    const back = add(tip, direction, -head * sign);
    const left = add(back, side, head * 0.8);
    const right = add(back, side, -head * 0.8);
    context.moveTo(left.x, left.y);
    context.lineTo(tip.x, tip.y);
    context.lineTo(right.x, right.y);
  }
  context.stroke();
};

/** Draws a handle that moves something both ways along a direction. */
export const drawMoveArrow = (context: CanvasRenderingContext2D, centre: Point, direction: Point, scale: number) => {
  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";
  // A pale backing keeps the arrows visible over walls and the basemap
  context.strokeStyle = "rgba(255, 255, 255, 0.9)";
  context.lineWidth = 5 / scale;
  drawArrow(context, centre, direction, scale);
  context.strokeStyle = HANDLE_COLOUR;
  context.lineWidth = 2 / scale;
  drawArrow(context, centre, direction, scale);
  context.restore();
};

/** Draws a handle that moves an end of something. */
export const drawHandleDot = (context: CanvasRenderingContext2D, position: Point, scale: number) => {
  context.save();
  context.beginPath();
  context.arc(position.x, position.y, DOT_RADIUS / scale, 0, Math.PI * 2);
  context.fillStyle = "#fff";
  context.fill();
  context.strokeStyle = HANDLE_COLOUR;
  context.lineWidth = 2 / scale;
  context.stroke();
  context.restore();
};

export const drawLineHandles = (context: CanvasRenderingContext2D, item: LineItem, scale: number) => {
  const positions = handlePositions(item, scale);
  const { direction, normal } = lineFrame(item);
  for (const [position, arrowDirection] of [
    [positions.startArrow, direction],
    [positions.endArrow, direction],
    [positions.perpendicular, normal],
  ] as const) {
    drawMoveArrow(context, position, arrowDirection, scale);
  }
  for (const position of [positions.startDot, positions.endDot]) drawHandleDot(context, position, scale);
};

/** Marks where a wall or fence being drawn starts, with a solid dot ringed in white to show over anything. */
export const drawLineStart = (context: CanvasRenderingContext2D, start: Point, scale: number) => {
  context.save();
  context.beginPath();
  context.arc(start.x, start.y, DOT_RADIUS / scale, 0, Math.PI * 2);
  context.fillStyle = HANDLE_COLOUR;
  context.fill();
  context.strokeStyle = "#fff";
  context.lineWidth = 2 / scale;
  context.stroke();
  context.restore();
};

export type SnapGuide = { kind: "point"; at: Point } | { kind: "line"; from: Point; to: Point } | DirectionGuide;

/**
 * What a drag can snap to: the ends and centrelines of the other walls and fences that are shown, for a whole wall,
 * where it would fit measurements that the plan doesn't agree with, and for an end, the `lines` that its line can go
 * parallel or square to, with those `joined` to the end.
 */
export type SnapTargets = {
  points: Point[];
  segments: { from: Point; to: Point }[];
  measured?: MeasuredPosition[];
  lines?: readonly LineItem[];
  joined?: readonly LineItem[];
};

/**
 * The ends and centrelines of the given lines, leaving out the line being dragged and the lines joined to the ends
 * that move with it, so that the drag doesn't snap to itself. Edges of roofs stay where they are, so an end on one can
 * snap back to it, but those that run out to a gable's own wall don't hold that wall in place. `measurements` includes where the item's measurements put
 * it, for when they are shown.
 */
export const snapTargets = (
  lines: readonly LineItem[],
  item: LineItem,
  handle: LineHandle,
  measurements: boolean,
): SnapTargets => {
  const moving =
    handle.kind === "endDot" || handle.kind === "endArrow"
      ? [endPoint(item, handle.end)]
      : [endPoint(item, "start"), endPoint(item, "end")];
  const isMoving = (point: Point) => moving.some((candidate) => distance(candidate, point) < 1e-7);
  const movesEnd = handle.kind === "endDot" || handle.kind === "endArrow";
  const others = lines.filter(
    (line) =>
      line !== item &&
      ((movesEnd && line instanceof RoofEdgeWall) || (!isMoving(toPoint(line.from)) && !isMoving(toPoint(line.to)))),
  );
  const { from, normal } = lineFrame(item);
  const isHeld = (line: LineItem, point: Point) =>
    !movesEnd && line instanceof RoofEdgeWall && Math.abs(dot(subtract(point, from), normal)) < 0.0015;
  const isWall = "openings" in item;
  return {
    lines: lines.filter((line) => line !== item),
    // As planLineMove joins them: walls on the same level, or other fences
    joined: lines.filter(
      (line) =>
        line !== item &&
        !(line instanceof RoofEdgeWall) &&
        (isWall ? "openings" in line && line.level === item.level : !("openings" in line)) &&
        (isMoving(toPoint(line.from)) || isMoving(toPoint(line.to))),
    ),
    points: others.flatMap((line) => [toPoint(line.from), toPoint(line.to)].filter((point) => !isHeld(line, point))),
    segments: others.map((line) => ({ from: toPoint(line.from), to: toPoint(line.to) })),
    measured:
      measurements && "openings" in item && (handle.kind === "perpendicular" || handle.kind === "body")
        ? measuredPositions(item)
        : [],
  };
};

const nearestPointOnSegment = (point: Point, segment: { from: Point; to: Point }) => {
  const span = subtract(segment.to, segment.from);
  const lengthSquared = dot(span, span);
  const t =
    lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, dot(subtract(point, segment.from), span) / lengthSquared));
  return add(segment.from, span, t);
};

const nearest = <T>(items: readonly T[], measure: (item: T) => number, tolerance: number) => {
  let best: { item: T; distance: number } | undefined;
  for (const item of items) {
    const value = measure(item);
    if (value <= tolerance && (!best || value < best.distance)) best = { item, distance: value };
  }
  return best?.item;
};

/**
 * Snaps a freely moving point; `anchor` is the other end of its line, for snapping the line's angle and length. The
 * rank says how strong the snap is: 0 for an end, 1 for alignment, 2 for a point on a line, 3 for none or an angle.
 */
const snapFreePoint = (
  raw: Point,
  targets: SnapTargets,
  tolerance: number,
  anchor?: Point,
): { point: Point; guides: SnapGuide[]; rank: number } => {
  const point = nearest(targets.points, (candidate) => distance(candidate, raw), tolerance);
  if (point) return { point, guides: [{ kind: "point", at: point }], rank: 0 };

  const guides: SnapGuide[] = [];
  const alignedX = nearest(targets.points, (candidate) => Math.abs(candidate.x - raw.x), tolerance);
  const alignedY = nearest(targets.points, (candidate) => Math.abs(candidate.y - raw.y), tolerance);
  if (alignedX || alignedY) {
    const snapped = { x: alignedX?.x ?? raw.x, y: alignedY?.y ?? raw.y };
    if (alignedX) guides.push({ kind: "line", from: alignedX, to: snapped });
    if (alignedY) guides.push({ kind: "line", from: alignedY, to: snapped });
    return { point: snapped, guides, rank: 1 };
  }

  const onLine = nearest(
    targets.segments.map((segment) => nearestPointOnSegment(raw, segment)),
    (candidate) => distance(candidate, raw),
    tolerance,
  );
  if (onLine) return { point: onLine, guides: [{ kind: "point", at: onLine }], rank: 2 };

  if (anchor) {
    const offset = subtract(raw, anchor);
    const angle = roundTo(Math.atan2(offset.y, offset.x), ANGLE_STEP);
    const direction = { x: Math.cos(angle), y: Math.sin(angle) };
    const along = dot(offset, direction);
    if (along > 0 && Math.abs(dot(offset, { x: -direction.y, y: direction.x })) <= tolerance) {
      return { point: add(anchor, direction, roundTo(along, STEP_METRES)), guides, rank: 3 };
    }
  }
  return { point: raw, guides, rank: 3 };
};

/**
 * Snaps a distance `t` along a line from `origin`, returning the snapped distance and any guides. It doesn't snap to
 * anything nearer than `minimum` along the line, when given.
 */
const snapAlongLine = (
  origin: Point,
  direction: Point,
  t: number,
  targets: SnapTargets,
  tolerance: number,
  step: (t: number) => number,
  minimum = -Infinity,
) => {
  const raw = add(origin, direction, t);
  type Candidate = { t: number; guides: SnapGuide[] };
  const candidates: Candidate[] = [];
  for (const point of targets.points) {
    const along = dot(subtract(point, origin), direction);
    const off = Math.abs(dot(subtract(point, origin), { x: -direction.y, y: direction.x }));
    if (off <= tolerance) candidates.push({ t: along, guides: [{ kind: "point", at: point }] });
    for (const axis of ["x", "y"] as const) {
      if (Math.abs(direction[axis]) < 1e-6) continue;
      const aligned = (point[axis] - origin[axis]) / direction[axis];
      candidates.push({ t: aligned, guides: [{ kind: "line", from: point, to: add(origin, direction, aligned) }] });
    }
  }
  for (const segment of targets.segments) {
    const span = subtract(segment.to, segment.from);
    const denominator = direction.x * span.y - direction.y * span.x;
    if (Math.abs(denominator) < 1e-9) continue;
    const relative = subtract(segment.from, origin);
    const along = (relative.x * span.y - relative.y * span.x) / denominator;
    const across = (relative.x * direction.y - relative.y * direction.x) / denominator;
    if (across < 0 || across > 1) continue;
    candidates.push({ t: along, guides: [{ kind: "point", at: add(origin, direction, along) }] });
  }
  const best = nearest(
    candidates.filter((candidate) => candidate.t >= minimum),
    (candidate) => distance(add(origin, direction, candidate.t), raw),
    tolerance,
  );
  return best ?? { t: Math.max(minimum, step(t)), guides: [] };
};

/**
 * Where a wall or fence drawn with a click at `cursor`, in plan metres, starts. Unless `free`, it snaps within a few
 * pixels to another line's end; or else to a point on another line, and along that line to lining up with or crossing
 * others; or else to lining up with other lines' ends.
 */
export const drawnLineStart = (
  cursor: Point,
  targets: SnapTargets,
  scale: number,
  free: boolean,
): { start: JsonPosition; guides: SnapGuide[] } => {
  if (free) return { start: toMillimetres(cursor), guides: [] };
  const tolerance = SNAP_PIXELS / scale;
  const snapped = snapFreePoint(cursor, targets, tolerance);
  const onLine = nearest(
    targets.segments.map((segment) => ({ segment, point: nearestPointOnSegment(cursor, segment) })),
    ({ point }) => distance(point, cursor),
    tolerance,
  );
  if (snapped.rank === 0 || !onLine) return { start: toMillimetres(snapped.point), guides: snapped.guides };
  const { from, to } = onLine.segment;
  const length = distance(from, to);
  const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const along = distance(from, onLine.point);
  const { t, guides } = snapAlongLine(from, direction, along, targets, tolerance, (value) => value);
  if (guides.length > 0 && t >= 0 && t <= length) return { start: toMillimetres(add(from, direction, t)), guides };
  return { start: toMillimetres(onLine.point), guides: [{ kind: "point", at: onLine.point }] };
};

/**
 * Where a wall or fence being drawn from `start` ends, for the cursor at `cursor`, both in plan metres. Unless `free`,
 * it goes to another line's end within a few pixels, at any angle; otherwise it goes parallel or square to another line
 * nearby, or else at a multiple of 15°, as dragging an end does, and along that snaps to the targets, or else to 10mm
 * steps. Within a few pixels of
 * its start it has no end, so that a second click there doesn't make a tiny line.
 */
export const drawnLineEnd = (
  start: Point,
  cursor: Point,
  targets: SnapTargets,
  scale: number,
  free: boolean,
): { end: JsonPosition; guides: SnapGuide[]; note?: string } | undefined => {
  const offset = subtract(cursor, start);
  const fromStart = Math.hypot(offset.x, offset.y);
  if (free) return fromStart < 0.001 ? undefined : { end: toMillimetres(cursor), guides: [] };
  const tolerance = SNAP_PIXELS / scale;
  const others = targets.points.filter((candidate) => distance(candidate, start) >= STEP_METRES);
  const point = nearest(others, (candidate) => distance(candidate, cursor), Math.min(tolerance, fromStart));
  if (point) return { end: toMillimetres(point), guides: [{ kind: "point", at: point }] };
  if (fromStart <= tolerance) return undefined;
  const angle = roundTo(Math.atan2(offset.y, offset.x), ANGLE_STEP);
  const related = drawnDirectionSnap(start, cursor, targets.lines ?? [], tolerance);
  const direction = related?.direction ?? { x: Math.cos(angle), y: Math.sin(angle) };
  const { t, guides } = snapAlongLine(
    start,
    direction,
    dot(offset, direction),
    targets,
    tolerance,
    (value) => roundTo(value, STEP_METRES),
    STEP_METRES,
  );
  return {
    end: toMillimetres(add(start, direction, t)),
    guides: [...(related?.guides ?? []), ...guides],
    ...(related && { note: related.note }),
  };
};

/** Whether a point is on another line's centreline, ends included, to the millimetre that positions are rounded to. */
export const meetsLine = (position: JsonPosition, lines: readonly LineItem[]) => {
  const point = { x: position[0] / 1000, y: position[1] / 1000 };
  return lineSnapTargets(lines).segments.some(
    (segment) => distance(nearestPointOnSegment(point, segment), point) < 0.001,
  );
};

/** What the readout shows while a line is being drawn: where it starts and, once it has one, its end and length. */
export const drawnLineReadout = (start: JsonPosition, end?: JsonPosition, note?: string) => {
  const from = `Start ${start[0]}, ${start[1]}`;
  if (!end) return [from];
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  return [
    `Length ${formatMillimetres(length)} mm · ${lineAngle(start, end)}°`,
    ...(note ? [note] : []),
    from,
    `End ${end[0]}, ${end[1]}`,
  ];
};

export type LineDragResult = {
  move: LineMove;
  guides: SnapGuide[];
  /** A short description of the change, such as "Length 4,850 mm (+250)". */
  readout: string;
  /** What the line has been made parallel or square to, for under the readout. */
  note?: string;
};

export const formatMillimetres = (value: number) =>
  `${value < 0 ? "−" : ""}${Math.abs(Math.round(value)).toLocaleString("en-NZ")}`;
export const formatChange = (value: number) => `${value > 0 ? "+" : ""}${formatMillimetres(value)}`;
/** A line's angle in whole degrees, anticlockwise from the x axis. */
const lineAngle = (start: JsonPosition, end: JsonPosition) => {
  const angle = (Math.atan2(-(end[1] - start[1]), end[0] - start[0]) * 180) / Math.PI;
  return Math.round(((angle % 360) + 360) % 360) % 360;
};
const lengthReadout = (start: JsonPosition, end: JsonPosition, previous: number) => {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  return `Length ${formatMillimetres(length)} mm (${formatChange(length - previous)})`;
};

/**
 * Works out the move for dragging a handle from `start` to `cursor`, in plan metres. Unless `free`, it snaps to the
 * targets, to being parallel or square to other lines, to 15° angles and to 10mm steps; positions are always whole
 * millimetres. With `detach`, the lines joined to an end stay behind.
 */
export const lineDragMove = (
  item: LineItem,
  handle: LineHandle,
  start: Point,
  cursor: Point,
  targets: SnapTargets,
  scale: number,
  free: boolean,
  detach = false,
): LineDragResult => {
  const tolerance = SNAP_PIXELS / scale;
  const frame = lineFrame(item);
  const offset = subtract(cursor, start);
  const lengthMillimetres = Math.hypot(...[0, 1].map((i) => item.to.toJson()[i] - item.from.toJson()[i]));
  const positions = { start: item.from.toJson(), end: item.to.toJson() };

  if (handle.kind === "endArrow" || handle.kind === "endDot") {
    const origin = endPoint(item, handle.end);
    let point: Point;
    let guides: SnapGuide[] = [];
    let note: string | undefined;
    if (handle.kind === "endArrow") {
      const direction = outward(item, handle.end);
      const t = dot(offset, direction);
      const snapped = free
        ? { t, guides: [] }
        : snapAlongLine(
            origin,
            direction,
            t,
            targets,
            tolerance,
            (value) => roundTo(frame.length + value, STEP_METRES) - frame.length,
          );
      point = add(origin, direction, snapped.t);
      guides = snapped.guides;
    } else {
      const anchor = endPoint(item, handle.end === "start" ? "end" : "start");
      const raw = add(origin, offset);
      ({ point, guides } = free ? { point: raw, guides } : snapFreePoint(raw, targets, tolerance, anchor));
      // Only another line's end comes before being parallel or square
      const atEnd = targets.points.some((candidate) => distance(candidate, raw) <= tolerance);
      const related =
        free || atEnd
          ? undefined
          : draggedDirectionSnap(
              item,
              anchor,
              origin,
              raw,
              targets.lines ?? [],
              detach ? [] : (targets.joined ?? []),
              tolerance,
            );
      if (related) {
        const { pivot, direction } = related;
        const along =
          related.along === undefined
            ? snapAlongLine(
                pivot,
                direction,
                dot(subtract(raw, pivot), direction),
                targets,
                tolerance,
                (value) => roundTo(value, STEP_METRES),
                STEP_METRES,
              )
            : { t: related.along, guides: [] };
        point = add(pivot, direction, along.t);
        guides = [...related.guides, ...along.guides];
        note = related.note;
      }
    }
    const position = toMillimetres(point);
    const next = { ...positions, [handle.end]: position };
    return {
      move: { kind: "end", item, end: handle.end, position },
      guides,
      readout:
        lengthReadout(next.start, next.end, lengthMillimetres) +
        (handle.kind === "endDot" ? ` · ${lineAngle(next.start, next.end)}°` : ""),
      ...(note && { note }),
    };
  }

  // A measurement comes before anything else, as it says where the wall is
  const across = dot(offset, frame.normal);
  const measured = free
    ? undefined
    : nearest(targets.measured ?? [], (candidate) => Math.abs(dot(candidate.offset, frame.normal) - across), tolerance);
  if (measured) {
    const s = dot(measured.offset, frame.normal);
    const along = handle.kind === "body" ? dot(offset, frame.direction) : 0;
    // Straight across, unless it is clearly being moved along too
    const slide = Math.abs(along) <= tolerance ? 0 : roundTo(along, STEP_METRES);
    const delta = toMillimetres(add({ x: frame.normal.x * s, y: frame.normal.y * s }, frame.direction, slide));
    const moved =
      handle.kind === "body" ? translationReadout(delta) : `Moved ${formatMillimetres(Math.abs(s * 1000))} mm`;
    return {
      move: { kind: "translate", item, delta, ...(handle.kind === "body" ? {} : { perpendicular: true }) },
      guides: [{ kind: "line", from: measured.from, to: measured.to }],
      readout: `${moved} · fits measured ${formatMillimetres(measured.distance)}`,
    };
  }

  if (handle.kind === "perpendicular") {
    const raw = across;
    let s = raw;
    const guides: SnapGuide[] = [];
    if (!free) {
      const aligned = nearest(
        targets.points,
        (point) => Math.abs(dot(subtract(point, frame.from), frame.normal) - raw),
        tolerance,
      );
      if (aligned) {
        s = dot(subtract(aligned, frame.from), frame.normal);
        const along = dot(subtract(aligned, frame.from), frame.direction);
        const nearestEnd = along < 0 ? frame.from : along > frame.length ? frame.to : undefined;
        guides.push(
          nearestEnd
            ? { kind: "line", from: aligned, to: add(nearestEnd, frame.normal, s) }
            : { kind: "point", at: aligned },
        );
      } else {
        s = roundTo(raw, STEP_METRES);
      }
    }
    const delta = toMillimetres({ x: frame.normal.x * s, y: frame.normal.y * s });
    return {
      move: { kind: "translate", item, delta, perpendicular: true },
      guides,
      readout: `Moved ${formatMillimetres(Math.abs(s * 1000))} mm`,
    };
  }

  // The body: move freely, snapping either end
  const { delta, guides } = snapTranslation([frame.from, frame.to], offset, targets, tolerance, free);
  return { move: { kind: "translate", item, delta }, guides, readout: translationReadout(delta) };
};

const translationReadout = (delta: JsonPosition) => `Moved ${formatChange(delta[0])}, ${formatChange(delta[1])} mm`;

/**
 * Snaps an offset applied to a set of points, using the strongest snap of any of them, then the smallest correction;
 * with no snap, or when `free`, it is rounded to 10mm steps or whole millimetres.
 */
const snapTranslation = (
  points: readonly Point[],
  offset: Point,
  targets: SnapTargets,
  tolerance: number,
  free: boolean,
  // The weakest snap to use (see snapFreePoint), as alignments abound when many points move
  weakestRank = 2,
): { delta: JsonPosition; guides: SnapGuide[] } => {
  if (free) return { delta: toMillimetres(offset), guides: [] };
  let best: { correction: Point; guides: SnapGuide[]; rank: number } | undefined;
  for (const point of points) {
    const raw = add(point, offset);
    const snapped = snapFreePoint(raw, targets, tolerance);
    if (snapped.rank > weakestRank) continue;
    const correction = subtract(snapped.point, raw);
    if (
      !best ||
      snapped.rank < best.rank ||
      (snapped.rank === best.rank &&
        Math.hypot(correction.x, correction.y) < Math.hypot(best.correction.x, best.correction.y))
    ) {
      best = { correction, guides: snapped.guides, rank: snapped.rank };
    }
  }
  return best
    ? { delta: toMillimetres(add(offset, best.correction)), guides: best.guides }
    : { delta: toMillimetres({ x: roundTo(offset.x, STEP_METRES), y: roundTo(offset.y, STEP_METRES) }), guides: [] };
};

/** The ends and centrelines of the given lines, for snapping to. */
export const lineSnapTargets = (lines: readonly LineItem[]): SnapTargets => ({
  lines,
  points: lines.flatMap((line) => [toPoint(line.from), toPoint(line.to)]),
  segments: lines.map((line) => ({ from: toPoint(line.from), to: toPoint(line.to) })),
});

/** Whether a point, in plan metres, is on any of the lines, allowing a few pixels either side. */
export const isOnLines = (lines: readonly LineItem[], point: Point, scale: number) =>
  lines.some((line) => {
    const segment = { from: toPoint(line.from), to: toPoint(line.to) };
    return distance(nearestPointOnSegment(point, segment), point) <= line.width.metres / 2 + 3 / scale;
  });

/**
 * The point nearest to the given one on the centreline of a line whose body is within the given distance, in plan
 * metres. The line whose body is nearest is used.
 */
export const nearestOnLines = (lines: readonly LineItem[], point: Point, tolerance: number): Point | undefined => {
  let best: { point: Point; offset: number } | undefined;
  for (const line of lines) {
    const nearest = nearestPointOnSegment(point, { from: toPoint(line.from), to: toPoint(line.to) });
    const offset = Math.max(0, distance(nearest, point) - line.width.metres / 2);
    if (offset <= tolerance && (!best || offset < best.offset)) best = { point: nearest, offset };
  }
  // A point on a body is left as it is
  return best && (best.offset === 0 ? point : best.point);
};

export type TranslationDragResult = { delta: JsonPosition; guides: SnapGuide[]; readout: string };

/**
 * Works out the offset for dragging a group of lines, such as a building's walls, from `start` to `cursor`, in plan
 * metres. Unless `free`, any of their ends snaps to the ends of the targets, or else the offset to 10mm steps. With so
 * many ends, snapping to alignments or onto lines would almost always find something, so they are left out.
 */
export const translationDragMove = (
  lines: readonly LineItem[],
  start: Point,
  cursor: Point,
  targets: SnapTargets,
  scale: number,
  free: boolean,
): TranslationDragResult => {
  const ends = lines.flatMap((line) => [toPoint(line.from), toPoint(line.to)]);
  const { delta, guides } = snapTranslation(ends, subtract(cursor, start), targets, SNAP_PIXELS / scale, free, 0);
  return { delta, guides, readout: translationReadout(delta) };
};

/** The move for nudging with an arrow key, by `step` millimetres in the key's direction, using the last handle. */
export const lineNudgeMove = (item: LineItem, handle: LineHandle, key: Point, step: number): LineMove | undefined => {
  const frame = lineFrame(item);
  if (handle.kind === "endArrow") {
    const direction = outward(item, handle.end);
    const along = dot(key, direction);
    if (Math.abs(along) < 0.01) return;
    const position = toMillimetres(add(endPoint(item, handle.end), direction, (Math.sign(along) * step) / 1000));
    return { kind: "end", item, end: handle.end, position };
  }
  if (handle.kind === "endDot") {
    return {
      kind: "end",
      item,
      end: handle.end,
      position: toMillimetres(add(endPoint(item, handle.end), key, step / 1000)),
    };
  }
  if (handle.kind === "perpendicular") {
    const across = dot(key, frame.normal);
    if (Math.abs(across) < 0.01) return;
    const delta = toMillimetres({
      x: (frame.normal.x * Math.sign(across) * step) / 1000,
      y: (frame.normal.y * Math.sign(across) * step) / 1000,
    });
    return { kind: "translate", item, delta, perpendicular: true };
  }
  return { kind: "translate", item, delta: [key.x * step, key.y * step] };
};

export const drawSnapGuides = (context: CanvasRenderingContext2D, guides: readonly SnapGuide[], scale: number) => {
  context.save();
  context.strokeStyle = GUIDE_COLOUR;
  context.lineWidth = 1.5 / scale;
  for (const guide of guides) {
    context.beginPath();
    if (guide.kind === "point") {
      const size = 6 / scale;
      context.rect(guide.at.x - size, guide.at.y - size, size * 2, size * 2);
    } else if (guide.kind === "reference") {
      context.moveTo(guide.from.x, guide.from.y);
      context.lineTo(guide.to.x, guide.to.y);
    } else if (guide.kind === "square") {
      const size = 14 / scale;
      const along = add(guide.at, guide.along, size);
      const across = add(guide.at, guide.across, size);
      const corner = add(along, guide.across, size);
      context.moveTo(along.x, along.y);
      context.lineTo(corner.x, corner.y);
      context.lineTo(across.x, across.y);
    } else {
      context.setLineDash([4 / scale, 3 / scale]);
      context.moveTo(guide.from.x, guide.from.y);
      context.lineTo(guide.to.x, guide.to.y);
    }
    context.stroke();
    context.setLineDash([]);
  }
  context.restore();
};

/** Draws a rejected move's centrelines, dashed in red. */
export const drawRejectedLines = (
  context: CanvasRenderingContext2D,
  lines: readonly { start: JsonPosition; end: JsonPosition }[],
  scale: number,
) => {
  context.save();
  context.strokeStyle = HANDLE_COLOUR;
  context.lineWidth = 2 / scale;
  context.setLineDash([6 / scale, 4 / scale]);
  context.beginPath();
  for (const { start, end } of lines) {
    context.moveTo(start[0] / 1000, start[1] / 1000);
    context.lineTo(end[0] / 1000, end[1] / 1000);
  }
  context.stroke();
  context.restore();
};

/** Draws the readout beside the cursor, in screen pixels, with an error underneath when the move is refused. */
export const drawReadout = (
  context: CanvasRenderingContext2D,
  position: Point,
  text: string | readonly string[],
  error: string | undefined,
  canvas: { clientWidth: number; clientHeight: number },
) => {
  context.save();
  context.font = '12px "IBM Plex Sans", sans-serif';
  context.textBaseline = "top";
  context.textAlign = "left";
  const lines = [text, error ?? []].flat();
  const width = Math.max(...lines.map((line) => context.measureText(line).width)) + 12;
  const height = lines.length * 16 + 8;
  const x = Math.min(position.x + 16, canvas.clientWidth - width - 4);
  // Above the pointer where there's no room below it
  const below = position.y + 18;
  const y = below + height + 4 > canvas.clientHeight ? position.y - height - 10 : below;
  context.fillStyle = "rgba(255, 255, 255, 0.94)";
  context.strokeStyle = error ? HANDLE_COLOUR : "#9fb3c8";
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(x, y, width, height, 4);
  context.fill();
  context.stroke();
  lines.forEach((line, index) => {
    context.fillStyle = error && index === lines.length - 1 ? HANDLE_COLOUR : "#243b53";
    context.fillText(line, x + 6, y + 5 + index * 16);
  });
  context.restore();
};

/** Outlines the walls of a selected building or level, which can be dragged to move it. */
export const drawGroupOutline = (context: CanvasRenderingContext2D, walls: readonly LineItem[], scale: number) => {
  context.save();
  context.strokeStyle = HANDLE_COLOUR;
  context.lineWidth = 2 / scale;
  context.lineJoin = "round";
  for (const wall of walls) {
    const [first, ...rest] = wall.basicPolygon2D().map(toPoint);
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (const point of rest) context.lineTo(point.x, point.y);
    context.closePath();
    context.stroke();
  }
  context.restore();
};
