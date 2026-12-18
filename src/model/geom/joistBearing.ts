import type { Polygon } from "polygon-clipping";
import type { Level } from "../Level";
import type { Wall } from "../Wall";
import type { FloorStructurePiece } from "./floorStructures";

/** How far, in metres, a joist's end can reach past the last wall under it before it is floating. */
export const JOIST_END_ALLOWANCE = 0.05;
/** How far, in metres, a wall below can miss a joist and still carry it, as plans drawn by hand can miss. */
export const SUPPORT_TOLERANCE = 0.01;

export type Vec = { x: number; y: number };

/** A joist piece in one room, along its centre line: from `start` to `end` along `along`, at `centre` across it. */
export type JoistSpan = {
  piece: FloorStructurePiece;
  polygon: Polygon;
  start: number;
  end: number;
  along: Vec;
  across: Vec;
  centre: number;
  width: number;
  spacing: number;
  /** The centre and width of the joist this is part of, as laid out. */
  line: number;
  lineWidth: number;
};

/**
 * A whole joist: the pieces, in rooms that meet, that are in line end to end or side by side, of the same size and
 * height. `centre` and `width` are the joist's as laid out, as a piece can be a lengthwise part of it.
 */
export type JoistRun = { spans: JoistSpan[]; start: number; end: number; centre: number; width: number };

/** The walls of the level below that carry a level's joists, or undefined for a lowest level. */
export const supportWalls = (level: Level): Wall[] | undefined =>
  level.building?.levels
    .find((other) => other.number === level.number - 1)
    ?.walls.filter((wall) => !wall.virtual && !wall.attic);

/**
 * A level's joists as whole joists: joists of neighbouring rooms that meet end to end, in line, of the same size and at
 * the same height, are one joist, as real joists don't stop where rooms do.
 */
export const joistRuns = (pieces: readonly FloorStructurePiece[]): JoistRun[] => {
  const lines = new Map<string, JoistSpan[]>();
  for (const piece of pieces) {
    const structure = piece.room.floorStructure;
    if (!piece.joists || structure?.type !== "joists") continue;
    // Directions are from 0 up to 180, so joists in line have the same one
    const angle = (structure.direction * Math.PI) / 180;
    // As `joistPolygons` lays them out: plan y increases downwards on screen, so anticlockwise turns towards negative y
    const along = { x: Math.cos(angle), y: -Math.sin(angle) };
    const across = { x: Math.sin(angle), y: Math.cos(angle) };
    for (const polygon of piece.joists.polygons) {
      const points = polygon[0].map(([x, y]) => ({ x, y }));
      const alongValues = points.map((point) => dot(point, along));
      const acrossValues = points.map((point) => dot(point, across));
      const centre = (Math.min(...acrossValues) + Math.max(...acrossValues)) / 2;
      const width = Math.max(...acrossValues) - Math.min(...acrossValues);
      // The line the joist was laid out on, as `joistPolygons` puts centres at multiples of the spacing from the origin:
      // a joist along the line between two rooms is split lengthwise between them
      const spacing = structure.centreSpacing.metres;
      const line = Math.round(centre / spacing) * spacing;
      const key = [structure.direction, line, structure.width.metres, piece.joists.top, piece.joists.bottom]
        .map((value) => Math.round(value * 1000))
        .join(";");
      const span: JoistSpan = {
        piece,
        polygon,
        start: Math.min(...alongValues),
        end: Math.max(...alongValues),
        along,
        across,
        centre,
        width,
        spacing,
        line,
        lineWidth: structure.width.metres,
      };
      lines.set(key, [...(lines.get(key) ?? []), span]);
    }
  }
  return [...lines.values()].flatMap((spans) => {
    spans.sort((first, second) => first.start - second.start);
    const runs: JoistRun[] = [];
    for (const span of spans) {
      const run = runs.at(-1);
      if (run && span.start <= run.end + SUPPORT_TOLERANCE) {
        run.spans.push(span);
        run.end = Math.max(run.end, span.end);
      } else {
        runs.push({ spans: [span], start: span.start, end: span.end, centre: span.line, width: span.lineWidth });
      }
    }
    return runs;
  });
};

/** The ends of whole joists (`joistRuns`), each as a line across the joist's end, from one side to the other. */
export const joistEnds = (pieces: readonly FloorStructurePiece[]): [Vec, Vec][] =>
  joistRuns(pieces).flatMap((run) => {
    const { across } = run.spans[0];
    const { width } = run;
    return [run.start, run.end].map((position): [Vec, Vec] => {
      const middle = pointAlong(run, position);
      return [-1, 1].map((side) => ({
        x: middle.x + (side * width * across.x) / 2,
        y: middle.y + (side * width * across.y) / 2,
      })) as [Vec, Vec];
    });
  });

/** The point on a joist's centre line at `position` along it. */
export const pointAlong = ({ spans: [{ along, across }], centre }: JoistRun, position: number): Vec => ({
  x: position * along.x + centre * across.x,
  y: position * along.y + centre * across.y,
});

/** Which ends of a joist reach more than `JOIST_END_ALLOWANCE` past the last of the walls under it. */
export const floatingEnds = (run: JoistRun, supports: readonly Wall[]) => {
  const length = run.end - run.start;
  const carried = stretchesOver(pointAlong(run, run.start), run.spans[0].along, length, supports);
  return {
    start: !carried.some(([near]) => near <= JOIST_END_ALLOWANCE),
    end: !carried.some(([, far]) => far >= length - JOIST_END_ALLOWANCE),
  };
};

/** The stretches of the line from `from` along `direction`, between 0 and `length`, over the tops of walls. */
export const stretchesOver = (from: Vec, direction: Vec, length: number, walls: readonly Wall[]) =>
  walls.flatMap((wall) => {
    const stretch = overWall(from, direction, length, wall);
    return stretch ? [stretch] : [];
  });

// The stretch of the line from `from` along `direction`, between 0 and `length`, over a wall's top, the wall's line
// widened by half its width and the tolerance each side and lengthened as much at each end; undefined if none
const overWall = (from: Vec, direction: Vec, length: number, wall: Wall): [number, number] | undefined => {
  const a = { x: wall.from.x.metres, y: wall.from.y.metres };
  const b = { x: wall.to.x.metres, y: wall.to.y.metres };
  const wallLength = Math.hypot(b.x - a.x, b.y - a.y);
  if (wallLength === 0) return undefined;
  const u = { x: (b.x - a.x) / wallLength, y: (b.y - a.y) / wallLength };
  const v = { x: -u.y, y: u.x };
  const reach = wall.width.metres / 2 + SUPPORT_TOLERANCE;
  // In the wall's frame, the line is p + t·d, and must stay within the box's four sides
  const p = { x: from.x - a.x, y: from.y - a.y };
  let low = 0;
  let high = length;
  for (const [axis, min, max] of [
    [u, -reach, wallLength + reach],
    [v, -reach, reach],
  ] as const) {
    const position = dot(p, axis);
    const rate = dot(direction, axis);
    if (Math.abs(rate) < 1e-12) {
      if (position < min || position > max) return undefined;
      continue;
    }
    const t1 = (min - position) / rate;
    const t2 = (max - position) / rate;
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
    if (low > high) return undefined;
  }
  return [low, high];
};

export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
