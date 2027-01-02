import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { Wall } from "../Wall";
import { gableWalls, gableWallTops, underGableWalls } from "./gableWalls";
import { glazedWallLayout } from "./glazedWalls";
import { archPoints, openingArch, openingRectangle } from "./openingLining";
import { roofProfileAlong, type RoofGeometry } from "./roofGeometry";
import { frame } from "./wallLinings";

// Past any wall's top, in metres above its level's floor
const ABOVE_METRES = 1000;
const MIN_DIFFERENCE_METRES = 1e-3;

const closed = (points: Ring): Polygon => [[...points, points[0]]];

/** What is between points along a wall and a level line. */
const between = (points: readonly [number, number][], height: number): Polygon =>
  closed([...points, [points.at(-1)![0], height], [points[0][0], height]]);

/**
 * A wall seen square on, from one end of its line to the other, before its openings are cut out: points [along the
 * wall, height above the level's floor] in metres. As in the 3D view, it stands on the floors beside it, reaches the
 * level's framing height, rises to the roof under a gable, and is cut down under a roof lower than that. Where a gable
 * has a wall of its own (`gableWalls`), that rises to the roof instead. `roofs` are those of its building.
 */
export const wallElevation = (wall: Wall, roofs: readonly RoofGeometry[]): Polygon[] => {
  const level = wall.level;
  if (!level) return [];
  const { length } = frame(wall);
  if (wall.glazed) {
    const { points } = glazedWallLayout(wall).top;
    return intersection(
      [between(points, 0)],
      closed([
        [0, 0],
        [length, 0],
        [length, ABOVE_METRES],
        [0, ABOVE_METRES],
      ]),
    );
  }
  const own = wall.attic ? gableWalls(roofs).filter((gable) => gable.wall === wall) : [];
  if (own.length > 0) {
    const tops = own.flatMap((gable) => gableWallTops(gable, gable.geometry.roof.undersideDepth().metres));
    const under = tops.filter((points) => points.some(([, height]) => height > 0)).map((points) => between(points, 0));
    return under.length > 0 ? union(under[0], ...under.slice(1)) : [];
  }
  const plates = level.framingHeight.metres;
  const parts = level.wallDrops(wall).map(({ from, to, drop }) =>
    closed([
      [from, -drop],
      [to, -drop],
      [to, plates],
      [from, plates],
    ]),
  );
  const cuts: Polygon[] = [];
  for (const geometry of roofs) {
    if (geometry.roof.level !== level) continue;
    const isGable = geometry.gables.some((edge) => edge.wall === wall);
    const depth = geometry.roof.undersideDepth().metres;
    const profile = roofProfileAlong(geometry, wall);
    for (const stretch of isGable ? underGableWalls(geometry, wall, profile) : []) {
      if (stretch.some(([, height]) => height > plates + MIN_DIFFERENCE_METRES)) parts.push(between(stretch, 0));
    }
    for (const stretch of profile) {
      const under = stretch.map(([along, height]): [number, number] => [along, height - depth]);
      if (under.some(([, height]) => height < plates - MIN_DIFFERENCE_METRES)) cuts.push(between(under, ABOVE_METRES));
    }
  }
  const whole = union(parts[0], ...parts.slice(1));
  return cuts.length > 0 ? difference(whole, ...cuts) : whole;
};

/** A wall's elevation less its openings' clear sizes. */
export const withoutOpenings = (wall: Wall, elevation: Polygon[]): Polygon[] => {
  if (elevation.length === 0 || wall.openings.length === 0) return elevation;
  const holes = wall.openings.map((opening) => {
    const { left, right, bottom, top } = openingRectangle(opening);
    const arch = openingArch(opening);
    return closed([
      [left, bottom],
      [right, bottom],
      ...(arch
        ? archPoints(arch)
        : ([
            [right, top],
            [left, top],
          ] as Ring)),
    ]);
  });
  return difference(elevation, ...holes);
};
