import type { Polygon } from "polygon-clipping";
import type { Level } from "../Level";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { floorStructurePieces, type FloorStructurePiece } from "./floorStructures";

/** How far, in metres, a joist's end can reach past the last wall under it before it is floating. */
export const JOIST_END_ALLOWANCE = 0.05;
/** How far, in metres, a wall below can miss a joist and still carry it, as plans drawn by hand can miss. */
const SUPPORT_TOLERANCE = 0.01;

/**
 * A piece of a joist with an end that nothing carries, in one room: its outline in plan metres, and which of the whole
 * joist's ends float.
 */
export type FloatingJoist = { polygon: Polygon; ends: ("start" | "end")[] };

type Vec = { x: number; y: number };

/**
 * The joists of a level's rooms with an end that reaches more than `JOIST_END_ALLOWANCE` past the last wall under it,
 * by room. Joists of neighbouring rooms that meet end to end, in line, of the same size and at the same height, are
 * one joist, as real joists don't stop where rooms do. Walls of the level below carry joists, but not virtual or attic
 * walls; a lowest level's joists sit on foundations that aren't modelled, so none of them float. A joist with nothing
 * under it floats at both ends.
 */
export const floatingJoists = (
  level: Level,
  pieces: readonly FloorStructurePiece[] = floorStructurePieces(level),
): Map<Room, FloatingJoist[]> => {
  const below = level.building?.levels.find((other) => other.number === level.number - 1);
  const result = new Map<Room, FloatingJoist[]>();
  if (!below) return result;
  const supports = below.walls.filter((wall) => !wall.virtual && !wall.attic);
  // Each joist piece along its centre line, grouped with those it could join
  const lines = new Map<string, Span[]>();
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
      const key = [structure.direction, centre, width, piece.joists.top, piece.joists.bottom]
        .map((value) => Math.round(value * 1000))
        .join(";");
      const span: Span = {
        room: piece.room,
        polygon,
        start: Math.min(...alongValues),
        end: Math.max(...alongValues),
        along,
        across,
        centre,
      };
      lines.set(key, [...(lines.get(key) ?? []), span]);
    }
  }
  for (const spans of lines.values()) {
    spans.sort((first, second) => first.start - second.start);
    // Runs of pieces that meet end to end
    const runs: Span[][] = [];
    for (const span of spans) {
      const run = runs.at(-1);
      if (run && span.start <= Math.max(...run.map(({ end }) => end)) + SUPPORT_TOLERANCE) run.push(span);
      else runs.push([span]);
    }
    for (const run of runs) {
      const { along, across, centre } = run[0];
      const start = run[0].start;
      const end = Math.max(...run.map((span) => span.end));
      const from = { x: start * along.x + centre * across.x, y: start * along.y + centre * across.y };
      const length = end - start;
      // The stretches of the centre line, from 0 to its length, over walls below
      const carried = supports.flatMap((wall) => {
        const stretch = overWall(from, along, length, wall);
        return stretch ? [stretch] : [];
      });
      const floats = {
        start: !carried.some(([near]) => near <= JOIST_END_ALLOWANCE),
        end: !carried.some(([, far]) => far >= length - JOIST_END_ALLOWANCE),
      };
      const ends: FloatingJoist["ends"] = [];
      if (floats.start) ends.push("start");
      if (floats.end) ends.push("end");
      // All of the joist, in every room it runs through
      if (ends.length > 0) {
        for (const span of run) {
          result.set(span.room, [...(result.get(span.room) ?? []), { polygon: span.polygon, ends }]);
        }
      }
    }
  }
  return result;
};

type Span = { room: Room; polygon: Polygon; start: number; end: number; along: Vec; across: Vec; centre: number };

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

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
