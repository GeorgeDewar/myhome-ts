import { difference, type Polygon, type Ring } from "polygon-clipping";
import type { Level } from "../Level";
import { resolveCornice, resolveSkirting, type TrimElement } from "../interiorTrim";
import type { Room } from "../Room";
import { liningOuterRectangle } from "./openingLining";
import { framingOutline, roomInterior, wallLiningPieces, type WallLiningPiece } from "./wallLinings";

type Point = [number, number];

/**
 * A run of skirting or cornice along a room's finished wall faces, in plan metres. Its points are on the faces, and
 * the room is on the left of the way they run when `left` is true, otherwise on the right. A closed run goes right
 * round, back to its first point. `base` is the height the section is measured from, in metres above the level's
 * structural floor surface: the floor for skirting, and the ceiling for a cornice.
 */
export type TrimRun = {
  room: Room;
  element: "skirting" | "cornice";
  trim: TrimElement;
  points: Point[];
  closed: boolean;
  left: boolean;
  base: number;
};

// As for floors, outlines are snapped to the nearest micrometre so that clipping doesn't fail on edges that nearly meet
const snapPoint = ([x, y]: Point): Point => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6];
const snap = (polygon: Polygon): Polygon => polygon.map((ring) => ring.map(snapPoint));

const inRing = ([x, y]: Point, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};

const inPolygons = (point: Point, polygons: readonly Polygon[]) =>
  polygons.some(([outer, ...holes]) => inRing(point, outer) && !holes.some((hole) => inRing(point, hole)));

/**
 * A ring's corners without the spikes that clipping can leave, where the outline doubles back on itself, nor corners
 * where it carries straight on or that repeat the corner before.
 */
export const cleanRing = (ring: Ring): Point[] => {
  let points: Point[] = ring.slice(0, -1);
  for (let changed = true; changed && points.length >= 3;) {
    changed = false;
    for (let index = 0; index < points.length && points.length >= 3; index++) {
      const before = points[(index + points.length - 1) % points.length];
      const at = points[index];
      const after = points[(index + 1) % points.length];
      const inward: Point = [at[0] - before[0], at[1] - before[1]];
      const outward: Point = [after[0] - at[0], after[1] - at[1]];
      const lengths = Math.hypot(...inward) * Math.hypot(...outward);
      const sine = (inward[0] * outward[1] - inward[1] * outward[0]) / lengths;
      const cosine = (inward[0] * outward[0] + inward[1] * outward[1]) / lengths;
      // No length either side, no turn, or turning back the way it came, within a small fraction of a degree
      if (lengths < EPSILON * EPSILON || Math.abs(sine) < 1e-9 || (cosine < 0 && Math.abs(sine) < 1e-3)) {
        points = points.filter((_, other) => other !== index);
        changed = true;
        index--;
      }
    }
  }
  return points.length >= 3 ? points : [];
};

// How far off an edge to probe which side the room is on, and whether a wall is beyond it
const PROBE = 1e-3;
const EPSILON = 1e-9;

/**
 * The parts of a segment from a to b, as fractions of its length, inside a convex ring.
 */
const insideConvex = (a: Point, b: Point, ring: Ring): [number, number] | undefined => {
  const corners = ring.slice(0, -1);
  const centre = corners.reduce<Point>(
    (sum, [x, y]) => [sum[0] + x / corners.length, sum[1] + y / corners.length],
    [0, 0],
  );
  let [start, end] = [0, 1];
  for (let index = 0; index < corners.length; index++) {
    const p = corners[index];
    const q = corners[(index + 1) % corners.length];
    // A normal pointing inwards, towards the centre
    let normal: Point = [-(q[1] - p[1]), q[0] - p[0]];
    if ((centre[0] - p[0]) * normal[0] + (centre[1] - p[1]) * normal[1] < 0) normal = [-normal[0], -normal[1]];
    const atA = (a[0] - p[0]) * normal[0] + (a[1] - p[1]) * normal[1];
    const along = (b[0] - a[0]) * normal[0] + (b[1] - a[1]) * normal[1];
    if (Math.abs(along) < EPSILON) {
      if (atA < 0) return undefined;
      continue;
    }
    const t = -atA / along;
    if (along > 0) start = Math.max(start, t);
    else end = Math.min(end, t);
    if (start >= end) return undefined;
  }
  return [start, end];
};

/**
 * Splits a run where it passes through any of the cuts, which are convex rings. A closed run that no cut reaches stays
 * closed; the others are open.
 */
export const cutRun = (
  points: readonly Point[],
  closed: boolean,
  cuts: readonly Ring[],
): { points: Point[]; closed: boolean }[] => {
  const count = closed ? points.length : points.length - 1;
  const runs: Point[][] = [];
  let current: Point[] | undefined;
  let cutAny = false;
  for (let index = 0; index < count; index++) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const removed = cuts
      .map((cut) => insideConvex(a, b, cut))
      .filter((interval): interval is [number, number] => interval !== undefined && interval[1] - interval[0] > EPSILON)
      .sort((first, second) => first[0] - second[0]);
    if (removed.length > 0) cutAny = true;
    const kept: [number, number][] = [];
    let from = 0;
    for (const [start, end] of removed) {
      if (start > from + EPSILON) kept.push([from, start]);
      from = Math.max(from, end);
    }
    if (from < 1 - EPSILON) kept.push([from, 1]);
    const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const [start, end] of kept) {
      if (current && start < EPSILON) current.push(at(end));
      else {
        if (current) runs.push(current);
        current = [at(start), at(end)];
      }
      if (end < 1 - EPSILON) {
        runs.push(current);
        current = undefined;
      }
    }
    if (kept.length === 0 && current) {
      runs.push(current);
      current = undefined;
    }
  }
  if (current) runs.push(current);
  if (!cutAny) return [{ points: [...points], closed }];
  if (closed && runs.length > 1) {
    // The run that reaches the end carries on into the one from the start
    const first = runs[0];
    const last = runs.at(-1)!;
    const end = last.at(-1)!;
    if (Math.hypot(end[0] - first[0][0], end[1] - first[0][1]) < EPSILON) {
      runs[0] = [...last, ...first.slice(1)];
      runs.pop();
    }
  }
  return runs.map((run) => ({ points: run, closed: false }));
};

/**
 * The skirting and cornice runs of a level's rooms. They follow each room's finished wall faces: its outline inside
 * the wall framing and its own wall linings, along edges with a wall beyond them, so not along virtual walls. They
 * stop where an opening, with its lining, reaches the height they are at: skirting at doors, and a cornice at an
 * opening that reaches up to it. Outdoor rooms have none. The level's wall linings can be passed in if they have
 * been worked out already.
 */
export const trimRuns = (level: Level, linings?: readonly WallLiningPiece[]): TrimRun[] => {
  const framing = framingOutline(level.walls);
  if (!framing) return [];
  const liningPieces = linings ?? wallLiningPieces(level);
  let solid: Polygon[] | undefined;
  const runs: TrimRun[] = [];
  for (const room of level.rooms) {
    if (room.outdoor) continue;
    const scopes = room.defaultsScopes();
    const elements = [
      { element: "skirting" as const, trim: resolveSkirting(scopes), base: 0 },
      { element: "cornice" as const, trim: resolveCornice(scopes), base: level.drawnRoomCeilingHeight(room).metres },
    ].filter((entry): entry is typeof entry & { trim: TrimElement } => entry.trim !== undefined);
    if (elements.length === 0) continue;
    solid ??= [...framing.map(snap), ...liningPieces.map((piece) => snap(piece.polygon))];
    let finished: Polygon[];
    try {
      const own = liningPieces.filter((piece) => piece.room === room).map((piece) => snap(piece.polygon));
      const inside = roomInterior(room, framing).map(snap);
      finished = own.length > 0 && inside.length > 0 ? difference(inside, ...own) : inside;
    } catch {
      continue;
    }
    const outlines = finished.flatMap((polygon) =>
      polygon.map((ring) => {
        const points = cleanRing(ring);
        const edges = points.map((a, index) => {
          const b = points[(index + 1) % points.length];
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const leftward: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
          const probe = (sign: number): Point => [
            middle[0] + leftward[0] * PROBE * sign,
            middle[1] + leftward[1] * PROBE * sign,
          ];
          const left = inPolygons(probe(1), finished);
          return { left, walled: length > EPSILON && inPolygons(probe(left ? -1 : 1), solid!) };
        });
        return { points, edges };
      }),
    );
    for (const { trim, element, base } of elements) {
      // Openings that reach the height of the element, widened to take in their lining, across the wall and beyond
      const bottom = element === "skirting" ? 0 : base - trim.height;
      const top = element === "skirting" ? trim.height : base;
      const cuts = level.walls.flatMap((wall) =>
        wall.virtual
          ? []
          : wall.openings.flatMap((opening): Ring[] => {
              const outer = liningOuterRectangle(opening);
              if (outer.bottom >= top - EPSILON || outer.top <= bottom + EPSILON) return [];
              const fromX = wall.from.x.metres;
              const fromY = wall.from.y.metres;
              const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
              const along: Point = [(wall.to.x.metres - fromX) / length, (wall.to.y.metres - fromY) / length];
              const across = wall.width.metres / 2 + 0.1 + trim.out;
              const corner = (distance: number, offset: number): Point => [
                fromX + along[0] * distance - along[1] * offset,
                fromY + along[1] * distance + along[0] * offset,
              ];
              return [
                [
                  corner(outer.left, -across),
                  corner(outer.right, -across),
                  corner(outer.right, across),
                  corner(outer.left, across),
                  corner(outer.left, -across),
                ],
              ];
            }),
      );
      for (const { points, edges } of outlines) {
        if (edges.length === 0) continue;
        const left = edges[0].left;
        const add = (path: Point[], closed: boolean) => {
          for (const run of cutRun(path, closed, cuts)) runs.push({ room, element, trim, ...run, left, base });
        };
        const start = edges.findIndex((edge) => !edge.walled);
        if (start === -1) {
          add(points, true);
          continue;
        }
        // Gather the walled edges between the edges with no wall beyond them
        let path: Point[] = [];
        for (let step = 1; step <= edges.length; step++) {
          const index = (start + step) % edges.length;
          if (edges[index].walled) {
            if (path.length === 0) path.push(points[index]);
            path.push(points[(index + 1) % points.length]);
          } else if (path.length > 0) {
            add(path, false);
            path = [];
          }
        }
        if (path.length > 0) add(path, false);
      }
    }
  }
  return runs;
};
