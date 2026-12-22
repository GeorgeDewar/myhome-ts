import type { Polygon } from "polygon-clipping";
import { cellOpening, frameCells, type FrameCell } from "../glazedFrame";
import type { Opening } from "../Opening";
import { framingEnds } from "./wallFraming";
import type { Wall } from "../Wall";
import { eavesSoffitHeight, roofEdgeFinishes } from "./roofFinishes";
import { roofGeometry, roofProfileAlong, type RoofGeometry } from "./roofGeometry";
import { frame } from "./wallLinings";

/*
 * Where a glazed wall's frame stands (docs/glazed-walls.md). Its top is the level's framing height, or an eaves
 * soffit's underside where one meets the wall, cut down to the underside of any roof lower than that. Unlike a timber
 * wall, it isn't raised under a gable: the gable is closed above it as where no wall stands. Heights are in metres above
 * the level's floor, and distances along the wall in metres from its start.
 */

/** An eaves soffit's plan and the height of its underside. */
export type EavesSoffit = { height: number; polygons: Polygon[] };

/** The eaves soffit of each roof that has one. */
export const eavesSoffits = (geometries: readonly RoofGeometry[]): Map<RoofGeometry, EavesSoffit> =>
  new Map(
    geometries.flatMap((geometry) => {
      const height = eavesSoffitHeight(geometry);
      if (height === undefined) return [];
      const polygons = roofEdgeFinishes(geometry)
        .filter((part) => part.kind === "eavesSoffit")
        .flatMap((part) => part.polygons);
      return polygons.length > 0 ? [[geometry, { height, polygons }] as const] : [];
    }),
  );

const inRing = (x: number, y: number, ring: readonly (readonly number[])[]) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};

const inPolygons = (x: number, y: number, polygons: readonly Polygon[]) =>
  polygons.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((hole) => inRing(x, y, hole)));

// How finely the top is followed between the roofs' own breaks, in metres
const STEP_METRES = 0.02;
// How far past a face to look for a soffit meeting it
const SOFFIT_PROBE_METRES = 0.02;

/** The height of a stretch of points at a distance along it, or undefined beyond its ends. */
const heightOn = (stretch: readonly (readonly [number, number])[], along: number) => {
  for (let index = 0; index < stretch.length - 1; index++) {
    const [x0, y0] = stretch[index];
    const [x1, y1] = stretch[index + 1];
    if (along >= x0 - 1e-9 && along <= x1 + 1e-9)
      return x1 - x0 < 1e-12 ? Math.min(y0, y1) : y0 + ((along - x0) / (x1 - x0)) * (y1 - y0);
  }
  return undefined;
};

/**
 * A glazed wall's top from `from` to `to` along it, as points [along, height], and its highest point: the level's
 * framing height, or the underside of an eaves soffit that meets either face, cut down to the underside of the roofs
 * over it, of the wall's level.
 */
export const glazedWallTop = (
  wall: Wall,
  from: number,
  to: number,
  roofs: readonly RoofGeometry[],
  soffits: ReadonlyMap<RoofGeometry, EavesSoffit>,
): { points: [number, number][]; highest: number } => {
  const level = wall.level;
  const plates = level?.framingHeight.metres ?? 2.4;
  const own = roofs.filter((geometry) => geometry.roof.level === level);
  const { at } = frame(wall);
  const probe = wall.width.metres / 2 + SOFFIT_PROBE_METRES;
  const undersides = own.flatMap((geometry) => {
    const depth = geometry.roof.undersideDepth().metres;
    return roofProfileAlong(geometry, wall, Math.max(0, -from, to - frame(wall).length) + 0.01).map((stretch) =>
      stretch.map(([along, height]): [number, number] => [along, height - depth]),
    );
  });
  const meeting = [...soffits].filter(([geometry]) => geometry.roof.level === level).map(([, soffit]) => soffit);
  const heightAt = (along: number) => {
    let top = plates;
    for (const soffit of meeting) {
      if (inPolygons(...at(along, probe), soffit.polygons) || inPolygons(...at(along, -probe), soffit.polygons))
        top = soffit.height;
    }
    for (const stretch of undersides) {
      const underside = heightOn(stretch, along);
      if (underside !== undefined) top = Math.min(top, underside);
    }
    return top;
  };
  const steps = Math.max(1, Math.ceil((to - from) / STEP_METRES));
  const breaks = undersides.flatMap((stretch) => stretch.map(([along]) => along)).filter((x) => x > from && x < to);
  const alongs = [
    ...new Set([...Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps), ...breaks]),
  ].sort((a, b) => a - b);
  const sampled = alongs.map((along): [number, number] => [along, heightAt(along)]);
  // Points where the top carries straight on are left out
  const points = sampled.filter((point, index) => {
    if (index === 0 || index === sampled.length - 1) return true;
    const [x0, y0] = sampled[index - 1];
    const [x1, y1] = sampled[index + 1];
    return Math.abs(y0 + ((point[0] - x0) / (x1 - x0)) * (y1 - y0) - point[1]) > 1e-6;
  });
  return { points, highest: Math.max(...points.map(([, height]) => height)) };
};

/**
 * A glazed wall's frame laid out from `from` to `to` along it and up to `height`: the cells of its parts, inside the
 * sill, head and jambs.
 */
export const glazedWallCells = (wall: Wall, from: number, to: number, height: number): FrameCell[] => {
  const member = wall.memberWidth.metres;
  return frameCells(
    wall.framePart,
    { left: from + member, right: to - member, bottom: member, top: height - member },
    member,
  );
};

/** The height at which the 2D plan shows what is in a glazed wall's frame, in metres above the floor. */
export const PLAN_CUT_METRES = 1;

/**
 * The parts of a glazed wall's frame that the 2D plan shows, as openings: those at `PLAN_CUT_METRES` above the floor.
 * The frame is laid out up to the level's framing height, as the plan doesn't follow the roofs; only parts above the
 * cut, which aren't shown, can differ from the 3D view.
 */
export const planCellOpenings = (wall: Wall): Opening[] => {
  const level = wall.level;
  if (!wall.glazed || !level) return [];
  const framed = level.walls.filter((other) => !other.virtual && !other.attic);
  const ends = framingEnds(wall, framed);
  return glazedWallCells(wall, -ends.start, frame(wall).length + ends.end, level.framingHeight.metres)
    .filter((cell) => cell.bottom <= PLAN_CUT_METRES && cell.top > PLAN_CUT_METRES && cell.right > cell.left)
    .map((cell) => cellOpening(wall, cell));
};

/**
 * Where a glazed wall's frame stands, worked out from its building's roofs as the 3D view does: from `from` to `to`
 * along the wall, past its ends to the walls it meets, under `top`.
 */
export const glazedWallLayout = (wall: Wall) => {
  const level = wall.level;
  const framed = level?.walls.filter((other) => !other.virtual && !other.attic) ?? [wall];
  const ends = framingEnds(wall, framed);
  const from = -ends.start;
  const to = frame(wall).length + ends.end;
  const roofs = (level?.building?.roofs ?? []).flatMap((roof) => roofGeometry(roof) ?? []);
  return { from, to, top: glazedWallTop(wall, from, to, roofs, eavesSoffits(roofs)) };
};
