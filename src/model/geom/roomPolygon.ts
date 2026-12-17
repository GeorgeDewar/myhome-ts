import type { Room } from "../Room";
import type { Wall } from "../Wall";

type Point = { x: number; y: number };

const intersection = (first: Wall, second: Wall): Point | undefined => {
  if (first === second) return undefined;
  const shared = [first.from, first.to].filter((point) => point.equals(second.from) || point.equals(second.to));
  if (shared.length === 1) return { x: shared[0].x.metres, y: shared[0].y.metres };
  const a = { x: first.from.x.metres, y: first.from.y.metres };
  const b = { x: first.to.x.metres, y: first.to.y.metres };
  const c = { x: second.from.x.metres, y: second.from.y.metres };
  const d = { x: second.to.x.metres, y: second.to.y.metres };
  const denominator = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (denominator === 0) return undefined;
  const determinantA = a.x * b.y - a.y * b.x;
  const determinantB = c.x * d.y - c.y * d.x;
  return {
    x: (determinantA * (c.x - d.x) - (a.x - b.x) * determinantB) / denominator,
    y: (determinantA * (c.y - d.y) - (a.y - b.y) * determinantB) / denominator,
  };
};

export const pointInPolygon = (point: Point, polygon: readonly Point[]) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
};

/**
 * The corners of an outline made of walls in order: where each wall meets the next, at their shared end or where their
 * lines cross. Walls that meet neither way give no corner.
 */
export const wallsPolygon = (walls: readonly Wall[]): Point[] =>
  walls
    .map((wall, index) => intersection(wall, walls[(index + 1) % walls.length]))
    .filter((corner): corner is Point => corner !== undefined);

export const roomPolygon = (room: Room): Point[] => wallsPolygon(room.walls);

const SAMPLE_SPACING_METRES = 0.1;

/**
 * Whether two polygons share some area, found by sampling points inside the first on a grid; polygons that only touch
 * along an edge don't overlap. Overlaps narrower than the grid spacing (100mm) may be missed.
 */
export const polygonsOverlap = (first: readonly Point[], second: readonly Point[]) => {
  if (first.length < 3 || second.length < 3) return false;
  const bounds = (polygon: readonly Point[]) => ({
    minX: Math.min(...polygon.map((point) => point.x)),
    maxX: Math.max(...polygon.map((point) => point.x)),
    minY: Math.min(...polygon.map((point) => point.y)),
    maxY: Math.max(...polygon.map((point) => point.y)),
  });
  const a = bounds(first);
  const b = bounds(second);
  const minX = Math.max(a.minX, b.minX);
  const maxX = Math.min(a.maxX, b.maxX);
  const minY = Math.max(a.minY, b.minY);
  const maxY = Math.min(a.maxY, b.maxY);
  if (!(minX < maxX && minY < maxY)) return false;
  // Offset by half a step, so that points don't land on edges that lie on the grid
  for (let x = minX + SAMPLE_SPACING_METRES / 2; x < maxX; x += SAMPLE_SPACING_METRES) {
    for (let y = minY + SAMPLE_SPACING_METRES / 2; y < maxY; y += SAMPLE_SPACING_METRES) {
      const point = { x, y };
      if (pointInPolygon(point, first) && pointInPolygon(point, second)) return true;
    }
  }
  return false;
};
