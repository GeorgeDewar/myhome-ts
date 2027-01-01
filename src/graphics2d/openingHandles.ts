import { leastOpeningWidth } from "../model/geom/openingFit";
import { meetingWallSpans, openingRange, openingSpan, type OpeningMove, type Span } from "../model/geom/openingMove";
import type { LineEnd } from "../model/geom/lineMove";
import type { Opening } from "../model/Opening";
import type { Wall } from "../model/Wall";
import {
  drawHandleDot,
  drawMoveArrow,
  formatChange,
  formatMillimetres,
  HIT_RADIUS,
  lineFrame,
  SNAP_PIXELS,
  type SnapGuide,
} from "./lineHandles";

type Point = { x: number; y: number };

/**
 * The ways of dragging a selected opening: its body, or the arrow beside its middle, moves it along its wall, and the dot
 * on an end moves that end, or both ends the opposite ways when `centred`.
 */
export type OpeningHandle = { kind: "move" } | { kind: "end"; end: LineEnd; centred?: boolean };

// The arrow's middle from the wall's face, in screen pixels, as for the arrow beside a wall
const ARROW_OFFSET = 25;
const STEP_MM = 10;
// How far apart walls can be and still be in line, as an upper level's with the one below, in metres
const IN_LINE_METRES = 0.5;

const add = (a: Point, b: Point, factor: number) => ({ x: a.x + b.x * factor, y: a.y + b.y * factor });
const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const roundTo = (value: number, step: number) => Math.round(value / step) * step;
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

const handlePositions = (wall: Wall, opening: Opening, scale: number) => {
  const { from, direction, normal } = lineFrame(wall);
  const span = openingSpan(opening);
  const middle = add(from, direction, opening.distanceAlongWall.metres);
  return {
    start: add(from, direction, span.from / 1000),
    end: add(from, direction, span.to / 1000),
    arrow: add(middle, normal, wall.width.metres / 2 + ARROW_OFFSET / scale),
  };
};

/** The handle under a point, or undefined if the point isn't on the opening or one of its handles. */
export const openingHandleAt = (
  wall: Wall,
  opening: Opening,
  point: Point,
  scale: number,
  hitRadius = HIT_RADIUS,
): OpeningHandle | undefined => {
  const positions = handlePositions(wall, opening, scale);
  const { from, direction, normal } = lineFrame(wall);
  const offset = subtract(point, from);
  const span = openingSpan(opening);
  const along = dot(offset, direction) * 1000;
  const isOnBody =
    along >= span.from && along <= span.to && Math.abs(dot(offset, normal)) <= wall.width.metres / 2 + 3 / scale;
  // The dots leave the middle half of an opening to move it by, however small it is on the screen
  const dotRadius = isOnBody ? Math.min(hitRadius, (opening.width.metres * scale) / 4) : hitRadius;
  const candidates: [number, number, OpeningHandle][] = [
    [distance(point, positions.start) * scale, dotRadius, { kind: "end", end: "start" }],
    [distance(point, positions.end) * scale, dotRadius, { kind: "end", end: "end" }],
    [distance(point, positions.arrow) * scale, hitRadius, { kind: "move" }],
  ];
  const [nearest] = candidates.filter(([away, radius]) => away <= radius).sort(([a], [b]) => a - b);
  return nearest?.[2] ?? (isOnBody ? { kind: "move" } : undefined);
};

export const drawOpeningHandles = (context: CanvasRenderingContext2D, wall: Wall, opening: Opening, scale: number) => {
  const { start, end, arrow } = handlePositions(wall, opening, scale);
  drawMoveArrow(context, arrow, lineFrame(wall).direction, scale);
  for (const position of [start, end]) drawHandleDot(context, position, scale);
};

/** Somewhere along the wall that either end of an opening, one of them, or its middle, snaps to, in millimetres. */
type SnapPosition = { part: "either" | LineEnd | "centre"; at: number; guide: SnapGuide };
/** What a drag can snap to, and what the gaps in its readout are measured to. */
export type OpeningSnapTargets = { positions: SnapPosition[]; meeting: Span[]; range: Span };

/**
 * What an opening can snap to as it is dragged: clear of the walls that meet its wall, and lining up with the openings
 * across its rooms and in walls in line with its own. `walls` are those shown, including a ghost level's.
 */
export const openingSnapTargets = (wall: Wall, opening: Opening, walls: readonly Wall[]): OpeningSnapTargets => {
  const { from, direction, normal } = lineFrame(wall);
  const pointAt = (at: number) => add(from, direction, at / 1000);
  const rooms = (wall.level?.rooms ?? []).filter((room) => room.walls.includes(wall));
  const meeting = meetingWallSpans(wall);
  const aligned = walls.flatMap((other) => {
    if (other === wall || other.openings.length === 0) return [];
    const frame = lineFrame(other);
    if (Math.abs(dot(frame.direction, normal)) > 0.01) return [];
    const isInLine = Math.abs(dot(subtract(frame.from, from), normal)) <= IN_LINE_METRES;
    if (!isInLine && !rooms.some((room) => room.walls.includes(other))) return [];
    // Left ends line up with left ends, and right with right, whichever way the other wall runs
    const isOpposite = dot(frame.direction, direction) < 0;
    return other.openings.flatMap((candidate) => {
      const span = openingSpan(candidate);
      return (
        [
          [isOpposite ? "end" : "start", span.from],
          ["centre", candidate.distanceAlongWall.toJson()],
          [isOpposite ? "start" : "end", span.to],
        ] as const
      ).map(([part, along]): SnapPosition => {
        const point = add(frame.from, frame.direction, along / 1000);
        const at = dot(subtract(point, from), direction) * 1000;
        return { part, at, guide: { kind: "line", from: point, to: pointAt(at) } };
      });
    });
  });
  return {
    positions: [
      ...meeting
        .flatMap((span) => [span.from, span.to])
        .map((at): SnapPosition => ({ part: "either", at, guide: { kind: "point", at: pointAt(at) } })),
      ...aligned,
    ],
    meeting,
    range: openingRange(wall, opening),
  };
};

/** The free space either side of a span, in millimetres, up to an opening, the framing of a wall, or the wall's end. */
const gapsBeside = ({ from, to }: Span, { meeting, range }: OpeningSnapTargets): [number, number] => {
  const before = meeting.filter((span) => span.to <= from + 0.5).map((span) => span.to);
  const after = meeting.filter((span) => span.from >= to - 0.5).map((span) => span.from);
  return [Math.max(0, from - Math.max(range.from, ...before)), Math.max(0, Math.min(range.to, ...after) - to)];
};

const spanOf = ({ distanceAlongWall, width }: OpeningMove): Span => ({
  from: distanceAlongWall - width / 2,
  to: distanceAlongWall + width / 2,
});

const nearestTo = <T>(items: readonly T[], measure: (item: T) => number, tolerance: number) =>
  items
    .map((item) => ({ item, away: Math.abs(measure(item)) }))
    .filter(({ away }) => away <= tolerance)
    .sort((a, b) => a.away - b.away)
    .at(0)?.item;

/** An opening moved by a distance along its wall, as far as there is room. */
const movedBy = (opening: Opening, by: number, range: Span): OpeningMove => {
  const width = opening.width.toJson();
  const before = opening.distanceAlongWall.toJson();
  const [low, high] = [Math.ceil(range.from + width / 2 - 1e-6), Math.floor(range.to - width / 2 + 1e-6)];
  return { distanceAlongWall: low > high ? before : clamp(Math.round(before + by), low, high), width };
};

/**
 * An opening with one end moved outwards by a distance, or both with `centred`, as far as there is room and no narrower
 * than its contents allow. Its width is rounded to whole steps of at least 2mm, so that its middle can be a whole number
 * of millimetres with the other end where it was, or the next whole millimetre.
 */
const resizedBy = (
  opening: Opening,
  { end, centred }: { end: LineEnd; centred?: boolean },
  by: number,
  range: Span,
  step: number,
): OpeningMove => {
  const span = openingSpan(opening);
  const centre = opening.distanceAlongWall.toJson();
  const width = opening.width.toJson();
  const fixed = end === "end" ? Math.ceil(span.from - 1e-6) : Math.floor(span.to + 1e-6);
  const room = centred
    ? 2 * Math.min(centre - range.from, range.to - centre)
    : end === "end"
      ? range.to - fixed
      : fixed - range.from;
  const most = Math.floor(room / 2 + 1e-6) * 2;
  const least = Math.ceil(Math.min(width, leastOpeningWidth(opening)) / 2 - 1e-6) * 2;
  if (most < least) return { distanceAlongWall: centre, width };
  const next = clamp(roundTo(width + by * (centred ? 2 : 1), step), least, most);
  if (centred) return { distanceAlongWall: centre, width: next };
  return { distanceAlongWall: fixed + (end === "end" ? next / 2 : -next / 2), width: next };
};

export type OpeningDragResult = { move: OpeningMove; guides: SnapGuide[]; readout: string[] };

/**
 * Works out the move for dragging an opening's handle from `start` to `cursor`, in plan metres. Unless `free`, it snaps
 * to the targets, the middle of the space it is in, and 10mm steps. It stops at the openings beside it and its wall's ends.
 */
export const openingDragMove = (
  wall: Wall,
  opening: Opening,
  handle: OpeningHandle,
  start: Point,
  cursor: Point,
  targets: OpeningSnapTargets,
  scale: number,
  free: boolean,
): OpeningDragResult => {
  const { from, direction } = lineFrame(wall);
  const { range } = targets;
  const tolerance = (SNAP_PIXELS / scale) * 1000;
  const by = dot(subtract(cursor, start), direction) * 1000;
  const centre = opening.distanceAlongWall.toJson();
  const width = opening.width.toJson();
  const span = openingSpan(opening);
  // What a snap aimed for, which the limits can keep the opening from reaching
  const reached = (at: number, edges: number[]) => edges.some((edge) => Math.abs(edge - at) <= 2);

  let move: OpeningMove;
  let snap: SnapPosition | undefined;
  if (handle.kind === "move") {
    move = movedBy(opening, by, range);
    if (!free) {
      const raw = spanOf(move);
      const [before, after] = gapsBeside(raw, targets);
      const middle = move.distanceAlongWall + (after - before) / 2;
      const options = [
        ...targets.positions.flatMap((position) =>
          (
            [
              ["start", span.from],
              ["centre", centre],
              ["end", span.to],
            ] as const
          )
            .filter(([part]) => part === position.part || (position.part === "either" && part !== "centre"))
            .map(([, own]) => ({ by: position.at - own, position })),
        ),
        {
          by: middle - centre,
          position: {
            part: "centre" as const,
            at: middle,
            guide: { kind: "point" as const, at: add(from, direction, middle / 1000) },
          },
        },
      ];
      const best = nearestTo(options, (option) => option.by - by, tolerance);
      snap = best?.position;
      move = movedBy(opening, best?.by ?? roundTo(by, STEP_MM), range);
    }
  } else {
    const outwards = handle.end === "end" ? 1 : -1;
    const edge = handle.end === "end" ? span.to : span.from;
    if (!free) {
      snap = nearestTo(
        targets.positions.filter(({ part }) => part === "either" || part === handle.end),
        ({ at }) => at - edge - by,
        tolerance,
      );
    }
    move = snap
      ? resizedBy(opening, handle, (snap.at - edge) * outwards, range, 2)
      : resizedBy(opening, handle, by * outwards, range, free ? 2 : STEP_MM);
  }

  const after = spanOf(move);
  const snapped = snap && reached(snap.at, snap.part === "centre" ? [move.distanceAlongWall] : [after.from, after.to]);
  // In the order they are seen on the screen: from the left, or from the top for an upright wall
  const gaps = gapsBeside(after, targets).map(formatMillimetres);
  const isReversed = Math.abs(direction.x) > 1e-6 ? direction.x < 0 : direction.y < 0;
  if (isReversed) gaps.reverse();
  return {
    move,
    guides: snap && snapped ? [snap.guide] : [],
    readout: [
      handle.kind === "move"
        ? `Moved ${formatMillimetres(Math.abs(move.distanceAlongWall - centre))} mm`
        : `Width ${formatMillimetres(move.width)} mm (${formatChange(move.width - width)})`,
      `Gaps ${gaps.join(" and ")} mm`,
    ],
  };
};

/**
 * The move for nudging with an arrow key, in the key's direction, using the last handle: by `step` millimetres, or for a
 * width, by at least 2. A key across the wall does nothing.
 */
export const openingNudgeMove = (
  wall: Wall,
  opening: Opening,
  handle: OpeningHandle,
  key: Point,
  step: number,
): OpeningMove | undefined => {
  const along = dot(key, lineFrame(wall).direction);
  if (Math.abs(along) < 0.01) return undefined;
  const range = openingRange(wall, opening);
  const sign = Math.sign(along);
  if (handle.kind === "move") return movedBy(opening, sign * step, range);
  const change = sign * (handle.end === "end" ? 1 : -1) * Math.max(2, step);
  return resizedBy(opening, handle, handle.centred ? change / 2 : change, range, 2);
};
