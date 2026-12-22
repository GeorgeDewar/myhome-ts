import { difference, type Polygon, type Ring } from "polygon-clipping";
import type { Level } from "../Level";
import { resolveCornice, resolveCorniceUnderSoffit, resolveSkirting, type TrimElement } from "../interiorTrim";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { liningOuterRectangle } from "./openingLining";
import type { IndoorSoffit } from "./roofFinishes";
import { framingOutline, roomInterior, wallLiningPieces, type WallLiningPiece } from "./wallLinings";

type Point = [number, number];

/**
 * A run of skirting or cornice along a room's finished wall faces, in plan metres. Its points are on the faces, and
 * the room is on the left of the way they run when `left` is true, otherwise on the right. A closed run goes right
 * round, back to its first point. `base` is the height the section is measured from, in metres above the level's
 * structural floor surface: for skirting, where the wall starts, which is below 0 along walls lowered for a room with a
 * lower floor, and the ceiling for a cornice.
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
 * The parts of a run inside any of the polygons. A closed run that is inside all the way round stays closed; the
 * others are open.
 */
export const keepInside = (
  points: readonly Point[],
  closed: boolean,
  polygons: readonly Polygon[],
): { points: Point[]; closed: boolean }[] => {
  const count = closed ? points.length : points.length - 1;
  const edges = polygons.flatMap((polygon) =>
    polygon.flatMap((ring) =>
      ring.slice(0, -1).map((p, index): [Point, Point] => [p as Point, ring[index + 1] as Point]),
    ),
  );
  const cross = (u: Point, v: Point) => u[0] * v[1] - u[1] * v[0];
  const runs: Point[][] = [];
  let current: Point[] | undefined;
  let whole = true;
  for (let index = 0; index < count; index++) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const ab: Point = [b[0] - a[0], b[1] - a[1]];
    // Where the segment crosses the polygons' edges
    const ts = [0, 1];
    for (const [p, q] of edges) {
      const pq: Point = [q[0] - p[0], q[1] - p[1]];
      const denominator = cross(ab, pq);
      if (Math.abs(denominator) < EPSILON) continue;
      const ap: Point = [p[0] - a[0], p[1] - a[1]];
      const t = cross(ap, pq) / denominator;
      const u = cross(ap, ab) / denominator;
      if (t > EPSILON && t < 1 - EPSILON && u >= -EPSILON && u <= 1 + EPSILON) ts.push(t);
    }
    ts.sort((first, second) => first - second);
    const at = (t: number): Point => [a[0] + ab[0] * t, a[1] + ab[1] * t];
    for (let step = 0; step + 1 < ts.length; step++) {
      const [start, end] = [ts[step], ts[step + 1]];
      if (end - start < EPSILON) continue;
      if (inPolygons(at((start + end) / 2), polygons)) {
        if (current) current.push(at(end));
        else current = [at(start), at(end)];
      } else {
        whole = false;
        if (current) runs.push(current);
        current = undefined;
      }
    }
  }
  if (current) runs.push(current);
  if (whole) return [{ points: [...points], closed }];
  if (closed && runs.length > 1) {
    // The run that reaches the end carries on into the one from the start
    const first = runs[0];
    const last = runs.at(-1)!;
    const end = last.at(-1)!;
    const atStart = (point: Point) => Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) < EPSILON;
    if (atStart(end) && atStart(first[0])) {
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
 * opening that reaches up to it. Glazed walls have no skirting. Outdoor rooms have none. In a room that an eaves soffit is carried across
 * (`indoorSoffits`), the soffit stands in for the ceiling: the cornice runs only where the soffit is, up against it.
 * The level's wall linings can be passed in if they have been worked out already.
 */
export const trimRuns = (
  level: Level,
  linings?: readonly WallLiningPiece[],
  soffits: ReadonlyMap<Room, IndoorSoffit> = new Map(),
): TrimRun[] => {
  const framing = framingOutline(level.walls);
  if (!framing) return [];
  const liningPieces = linings ?? wallLiningPieces(level);
  let solid: Polygon[] | undefined;
  const runs: TrimRun[] = [];
  for (const room of level.rooms) {
    if (room.outdoor) continue;
    const scopes = room.defaultsScopes();
    const soffit = soffits.get(room);
    const elements = [
      // Skirting sits where the wall starts, set for each edge below
      { element: "skirting" as const, trim: resolveSkirting(scopes), base: 0 },
      soffit
        ? { element: "cornice" as const, trim: resolveCorniceUnderSoffit(scopes), base: soffit.height }
        : {
            element: "cornice" as const,
            trim: resolveCornice(scopes),
            base: level.drawnRoomCeilingHeight(room).metres,
          },
    ].filter((entry): entry is typeof entry & { trim: TrimElement } => entry.trim !== undefined);
    if (elements.length === 0) continue;
    solid ??= [...framing.map(snap), ...liningPieces.map((piece) => snap(piece.polygon))];
    const lowered = room.floorOffset.metres > 0;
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
        const points = lowered ? splitAtDrops(level, cleanRing(ring)) : cleanRing(ring);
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
          return {
            left,
            walled: length > EPSILON && inPolygons(probe(left ? -1 : 1), solid!),
            glazed: wallBeside(level, middle)?.wall.glazed ?? false,
            floor: lowered ? wallBottomBeside(level, middle) : 0,
          };
        });
        return { points, edges };
      }),
    );
    for (const { trim, element, base: elementBase } of elements) {
      // Openings that reach the height of the element, widened to take in their lining, across the wall and beyond
      const cutsAt = (base: number) => {
        const bottom = element === "skirting" ? base : base - trim.height;
        const top = element === "skirting" ? base + trim.height : base;
        return level.walls.flatMap((wall) =>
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
      };
      const cutsByBase = new Map<number, Ring[]>();
      const cuts = (base: number) => {
        if (!cutsByBase.has(base)) cutsByBase.set(base, cutsAt(base));
        return cutsByBase.get(base)!;
      };
      for (const { points, edges } of outlines) {
        if (edges.length === 0) continue;
        const left = edges[0].left;
        const baseOf = (index: number) => (element === "skirting" ? edges[index].floor : elementBase);
        const add = (path: Point[], closed: boolean, base: number) => {
          const pieces =
            soffit && element === "cornice" ? keepInside(path, closed, soffit.polygons) : [{ points: path, closed }];
          for (const piece of pieces)
            for (const run of cutRun(piece.points, piece.closed, cuts(base)))
              runs.push({ room, element, trim, ...run, left, base });
        };
        // A run breaks where there is no wall beyond an edge, or where skirting changes height with the wall's bottom.
        // A glazed wall has no skirting, as its frame comes down to the floor.
        const walled = (index: number) => edges[index].walled && !(element === "skirting" && edges[index].glazed);
        const breaksBefore = (index: number) =>
          !walled(index) || baseOf(index) !== baseOf((index + edges.length - 1) % edges.length);
        const start = edges.findIndex((_, index) => breaksBefore(index));
        if (start === -1) {
          add(points, true, baseOf(0));
          continue;
        }
        // Gather the walled edges between the breaks
        let path: Point[] = [];
        let pathBase = 0;
        for (let step = 0; step < edges.length; step++) {
          const index = (start + step) % edges.length;
          if (path.length > 0 && breaksBefore(index)) {
            add(path, false, pathBase);
            path = [];
          }
          if (walled(index)) {
            if (path.length === 0) {
              path.push(points[index]);
              pathBase = baseOf(index);
            }
            path.push(points[(index + 1) % points.length]);
          }
        }
        if (path.length > 0) add(path, false, pathBase);
      }
    }
  }
  return runs;
};

/**
 * The wall beside a point on a room's finished face, and how far along it the point is, in metres, or undefined where
 * there is no wall close by.
 */
const wallBeside = (level: Level, [x, y]: Point) => {
  let nearest: { distance: number; wall: Wall; along: number } | undefined;
  for (const wall of level.walls) {
    if (wall.virtual) continue;
    const fromX = wall.from.x.metres;
    const fromY = wall.from.y.metres;
    const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
    if (length === 0) continue;
    const along = ((x - fromX) * (wall.to.x.metres - fromX) + (y - fromY) * (wall.to.y.metres - fromY)) / length;
    if (along < -EPSILON || along > length + EPSILON) continue;
    const distance =
      Math.abs((x - fromX) * (wall.to.y.metres - fromY) - (y - fromY) * (wall.to.x.metres - fromX)) / length;
    // The face is the wall's half width and a lining away from its line
    if (distance > wall.width.metres / 2 + 0.1 || (nearest && nearest.distance <= distance)) continue;
    nearest = { distance, wall, along };
  }
  return nearest;
};

/** How far along a wall a point is, in metres. */
const alongWall = (wall: Wall, [x, y]: Point) => {
  const fromX = wall.from.x.metres;
  const fromY = wall.from.y.metres;
  const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
  return ((x - fromX) * (wall.to.x.metres - fromX) + (y - fromY) * (wall.to.y.metres - fromY)) / length;
};

/**
 * Where the wall beside a point on a room's finished face starts, in metres from the level's floor: below 0 where the
 * wall is lowered for rooms with lower floors, or 0 where there is no wall close by.
 */
const wallBottomBeside = (level: Level, point: Point) => {
  const beside = wallBeside(level, point);
  if (!beside) return 0;
  const { wall, along } = beside;
  return 0 - (level.wallDrops(wall).find((stretch) => stretch.from <= along && stretch.to >= along)?.drop ?? 0);
};

/**
 * A ring of a room's finished face with a point added on each edge wherever the wall beside it changes where it
 * starts, as beside a garage door that reaches down to the garage's floor in a wall that stands higher, so that each
 * edge's skirting sits on one height.
 */
const splitAtDrops = (level: Level, points: Point[]): Point[] =>
  points.flatMap((a, index) => {
    const b = points[(index + 1) % points.length];
    const beside = wallBeside(level, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    if (!beside) return [a];
    const { wall } = beside;
    const start = alongWall(wall, a);
    const end = alongWall(wall, b);
    if (Math.abs(end - start) < EPSILON) return [a];
    const splits = level
      .wallDrops(wall)
      .slice(1)
      .map(({ from }) => (from - start) / (end - start))
      .filter((t) => t > EPSILON && t < 1 - EPSILON)
      .sort((first, second) => first - second);
    return [a, ...splits.map((t): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])];
  });
