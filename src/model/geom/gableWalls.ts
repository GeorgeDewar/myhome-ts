import type { Roof, RoofEdge } from "../Roof";
import type { Wall } from "../Wall";
import type { RoofGeometry } from "./roofGeometry";
import { roofProfileAlong } from "./roofGeometry";
import { frame } from "./wallLinings";

/**
 * Gable walls of their own: attic walls of the level above standing over a roof's gable, as where the gable is framed
 * differently from the wall below, or a little further out. They rise to the roof, and the wall below them stops at its
 * top plate.
 */

/** How far apart in plan a gable's own wall and the wall below it can be, in metres, between their middles. */
const OVER_METRES = 0.3;
// How far past a wall's ends it is cut off
const PAST_METRES = 0.05;
// Within this, in metres, they are in line
const IN_LINE_METRES = 0.0105;

/** A line of points [along a wall, height]. */
type Stretch = [number, number][];
type Line = readonly (readonly [number, number])[];

/**
 * Where an attic wall stands over the line of a wall below: how far it is from the line, and from where to where along
 * it, in metres from the wall below's start, which can be past its ends. Undefined if it isn't over the line.
 */
const spanOver = (wall: Wall, below: Wall) => {
  if (!wall.attic || wall.virtual || wall.glazed) return undefined;
  const { direction, fromX, fromY } = frame(below);
  const ends = [wall.from, wall.to].map((point) => {
    const [x, y] = [point.x.metres - fromX, point.y.metres - fromY];
    return { along: x * direction.x + y * direction.y, across: x * -direction.y + y * direction.x };
  });
  const offset = Math.abs(ends[0].across + ends[1].across) / 2;
  if (Math.abs(ends[0].across - ends[1].across) > IN_LINE_METRES || offset > OVER_METRES) return undefined;
  const along = ends.map((end) => end.along);
  return { offset, from: Math.min(...along), to: Math.max(...along) };
};

/** Whether an attic wall is a gable's own wall, out of line with the wall below and over most of it. */
const isGableWallOver = (wall: Wall, below: Wall) => {
  const span = spanOver(wall, below);
  if (!span || span.offset <= IN_LINE_METRES) return false;
  const { length } = frame(below);
  return Math.min(length, span.to) - Math.max(0, span.from) > length / 2;
};

/** The attic wall that a gable edge has of its own, out of line with the wall below, if it has one. */
export const ownGableWall = ({ type, wall: below }: RoofEdge, roof: Roof): Wall | undefined =>
  type === "gable" ? roof.level.levelAbove?.walls.find((wall) => isGableWallOver(wall, below)) : undefined;

/** Whether an attic wall stands over any of a wall below. */
export const isOverGable = (wall: Wall, below: Wall) => {
  const span = spanOver(wall, below);
  return span !== undefined && Math.min(frame(below).length, span.to) - Math.max(0, span.from) > 1e-6;
};

/** The gable walls of their own over a roof's gables. */
const wallsOver = ({ roof, gables }: RoofGeometry): Wall[] =>
  (roof.level.levelAbove?.walls ?? []).filter((wall) => gables.some((edge) => isOverGable(wall, edge.wall)));

const copy = (stretch: Line): Stretch => stretch.map(([x, y]) => [x, y]);

/** The part of a line of points between two places along it, or undefined if none of it is. */
const part = (stretch: Line, from: number, to: number): Stretch | undefined => {
  const points: Stretch = [];
  const add = (x: number, y: number) => {
    const last = points.at(-1);
    if (!last || Math.abs(last[0] - x) > 1e-9 || Math.abs(last[1] - y) > 1e-9) points.push([x, y]);
  };
  for (let index = 1; index < stretch.length; index++) {
    const [[x0, y0], [x1, y1]] = [stretch[index - 1], stretch[index]];
    const [a, b] = [Math.max(x0, from), Math.min(x1, to)];
    if (b < a || (x1 === x0 && (x0 <= from || x0 >= to))) continue;
    const at = (x: number) => (x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
    add(a, at(a));
    add(b, x1 === x0 ? y1 : at(b));
  }
  return points.length > 1 && points.at(-1)![0] - points[0][0] > 1e-6 ? points : undefined;
};

/**
 * Lines that a wall under a gable, or its cladding, rises to, where gables' own walls stand over it: left out there, or
 * with `cap`, no higher than it.
 */
export const underGableWalls = (
  geometry: RoofGeometry,
  wall: Wall,
  stretches: readonly Line[],
  cap?: number,
): Stretch[] => {
  const spans = wallsOver(geometry)
    .flatMap((over) => spanOver(over, wall) ?? [])
    .sort((a, b) => a.from - b.from);
  if (spans.length === 0) return stretches.map(copy);
  return stretches.flatMap((stretch) => {
    const parts: Stretch[] = [];
    let reached = -Infinity;
    for (const { from, to } of [...spans, { from: Infinity, to: Infinity }]) {
      const open = part(stretch, reached, from);
      if (open) parts.push(open);
      const covered = cap === undefined ? undefined : part(stretch, Math.max(reached, from), to);
      if (covered) parts.push(covered.map(([x, y]) => [x, Math.min(y, cap!)]));
      reached = Math.max(reached, to);
    }
    return parts;
  });
};

/** A gable's own wall, and the roof's line along it, as stretches of points above its level's floor. */
export type GableWall = { wall: Wall; geometry: RoofGeometry; stretches: Stretch[] };

/** The gable walls of their own on a building's roofs, each with the roof over it. */
export const gableWalls = (roofs: readonly RoofGeometry[]): GableWall[] =>
  roofs.flatMap((geometry) => {
    const rise = geometry.roof.level.height.metres;
    return wallsOver(geometry).flatMap((wall) => {
      const stretches = roofProfileAlong(geometry, wall).map((stretch) =>
        stretch.map(([along, height]): [number, number] => [along, height - rise]),
      );
      return stretches.some((stretch) => stretch.some(([, height]) => height > 1e-3))
        ? [{ wall, geometry, stretches }]
        : [];
    });
  });

/**
 * What a gable's own wall is cut off along: the roof's underside, `depth` below its planes, but no lower than the level's
 * floor, and down at the floor where the roof isn't over the wall, and a little past its ends, so that rounding leaves
 * nothing standing there.
 */
export const gableWallTops = ({ wall, stretches }: GableWall, depth: number): Stretch[] => {
  const { length } = frame(wall);
  const tops: Stretch[] = [];
  let reached = -PAST_METRES;
  const floorTo = (along: number) => {
    if (along - reached > 1e-6) {
      tops.push([
        [reached, 0],
        [along, 0],
      ]);
    }
  };
  for (const stretch of [...stretches].sort((a, b) => a[0][0] - b[0][0])) {
    floorTo(stretch[0][0]);
    tops.push(
      atLeast(
        stretch.map(([along, height]) => [along, height - depth]),
        0,
      ),
    );
    reached = stretch.at(-1)![0];
  }
  floorTo(length + PAST_METRES);
  return tops;
};

/** A line of points kept from going below a height, with a point where it reaches it. */
const atLeast = (stretch: Stretch, lowest: number): Stretch =>
  stretch.flatMap(([x, y], index): Stretch => {
    const kept: [number, number] = [x, Math.max(lowest, y)];
    const [px, py] = stretch[index - 1] ?? [x, y];
    if ((py - lowest) * (y - lowest) >= 0) return [kept];
    return [[px + ((x - px) * (lowest - py)) / (y - py), lowest], kept];
  });
