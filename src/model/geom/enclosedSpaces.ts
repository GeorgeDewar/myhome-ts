import type { Level } from "../Level";
import { Room } from "../Room";
import type { Wall } from "../Wall";
import { pointInPolygon, polygonsOverlap, roomPolygon } from "./roomPolygon";

type Point = { x: number; y: number };

/**
 * A space enclosed by walls that no room covers yet: the walls around it, in order, as a room lists them, and its
 * outline in plan metres.
 */
export type EnclosedSpace = { level: Level; walls: Wall[]; polygon: Point[] };

// How near, in millimetres, the end of a wall must be to another wall or its end to count as meeting it, as plans drawn
// by hand can miss by a few millimetres
const MEET_MILLIMETRES = 10;
// Spaces smaller than this, in square metres, aren't offered
const MIN_AREA = 0.01;

const signedArea = (points: readonly Point[]) =>
  points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0) / 2;

const key = ({ x, y }: Point) => `${Math.round(x * 100)},${Math.round(y * 100)}`;

/**
 * The spaces enclosed by a level's walls, virtual and attic walls included, that no room on the level already covers.
 * Wall ends within 10mm of each other meet, walls are split where others end on them (within 10mm) or cross them, wall
 * ends that lead nowhere are left out, and each smallest area the rest enclose is a space. A space is left out if a
 * room overlaps it (`polygonsOverlap`, so overlaps narrower than 100mm are missed), or if a room listing its walls
 * wouldn't have its outline.
 */
export const enclosedSpaces = (level: Level): EnclosedSpace[] => {
  const rooms = level.rooms.map(roomPolygon).filter((points) => points.length >= 3);
  return tracedAreas(level).flatMap(({ points, sides, area }) => {
    if (area < MIN_AREA) return [];
    return spaceAround(level, points, sides, area, rooms) ?? [];
  });
};

/** One of the smallest areas a level's walls enclose, rooms or not; `id` stays the same while its walls do. */
export type WallArea = { id: string; polygon: Point[]; area: number; group: number };

type Piece = { from: string; to: string; point: Point; wall: Wall };

/**
 * The smallest areas a level's walls enclose, joined as for `enclosedSpaces`, whether or not rooms cover them, with the
 * group of joined walls each is in, for picking the areas a roof covers. `outline` gives the walls round some of them,
 * in order, or undefined unless they make one area without holes.
 */
export const wallAreas = (
  level: Level,
): { areas: WallArea[]; outline: (ids: ReadonlySet<string>) => EnclosedSpace | undefined } => {
  const traced = tracedAreas(level);
  // Groups of joined walls, by the vertices they share
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    const up = parent.get(key) ?? key;
    if (up === key) return key;
    const root = find(up);
    parent.set(key, root);
    return root;
  };
  for (const { keys } of traced) for (const key of keys.slice(1)) parent.set(find(key), find(keys[0]));
  const roots: string[] = [];
  const spaces = traced.filter(({ area }) => area >= MIN_AREA);
  const areas = spaces.map(({ keys, points, area }): WallArea => {
    const root = find(keys[0]);
    if (!roots.includes(root)) roots.push(root);
    return {
      id: [...keys].sort().join(";"),
      polygon: points.map(({ x, y }) => ({ x: x / 1000, y: y / 1000 })),
      area,
      group: roots.indexOf(root),
    };
  });
  const outline = (ids: ReadonlySet<string>) => {
    const picked = spaces.filter((_, index) => ids.has(areas[index].id));
    if (picked.length === 0) return undefined;
    // The pieces round the picked areas that no other picked area shares
    const pieces = new Map<string, Piece>();
    for (const { keys, points, sides } of picked) {
      keys.forEach((from, index) => {
        const to = keys[(index + 1) % keys.length];
        pieces.set(`${from}>${to}`, { from, to, point: points[index], wall: sides[index] });
      });
    }
    const boundary = [...pieces.values()].filter(({ from, to }) => !pieces.has(`${to}>${from}`));
    const next = new Map<string, Piece>();
    for (const piece of boundary) {
      // Areas meeting only at a corner don't make one outline
      if (next.has(piece.from)) return undefined;
      next.set(piece.from, piece);
    }
    const points: Point[] = [];
    const sides: Wall[] = [];
    let piece: Piece | undefined = boundary[0];
    while (piece && points.length < boundary.length) {
      points.push(piece.point);
      sides.push(piece.wall);
      piece = next.get(piece.to);
      if (piece === boundary[0]) break;
    }
    // A hole, or areas apart, leave pieces over
    if (points.length !== boundary.length || piece !== boundary[0]) return undefined;
    return spaceAround(level, points, sides, signedArea(points) / 1e6, []);
  };
  return { areas, outline };
};

/** The ids of the areas inside an outline in plan metres, as a roof's, judged by a point just inside each. */
export const areasWithin = (areas: readonly WallArea[], outline: readonly Point[]) =>
  areas
    .filter(({ polygon }) => pointInside(polygon) && pointInPolygon(pointInside(polygon)!, outline))
    .map(({ id }) => id);

// A point 10mm inside a polygon in metres, beside the middle of its longest side
const pointInside = (polygon: readonly Point[]) => {
  const sides = polygon.map((a, index) => [a, polygon[(index + 1) % polygon.length]] as const);
  const length = ([a, b]: readonly [Point, Point]) => Math.hypot(b.x - a.x, b.y - a.y);
  const [a, b] = sides.reduce((longest, side) => (length(side) > length(longest) ? side : longest));
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return [1, -1]
    .map((side) => ({
      x: middle.x - (side * (b.y - a.y) * 0.01) / length([a, b]),
      y: middle.y + (side * (b.x - a.x) * 0.01) / length([a, b]),
    }))
    .find((point) => pointInPolygon(point, polygon));
};

// Each area that the level's walls trace out, with it on the left of every piece: enclosed spaces have positive areas,
// in square metres, and the outsides of groups of joined walls negative ones
const tracedAreas = (level: Level) => {
  const walls = level.walls;
  // Ends that nearly meet are taken as at the first of them
  const joined: Point[] = [];
  const join = (point: Point) => {
    const near = joined.find((other) => Math.hypot(other.x - point.x, other.y - point.y) <= MEET_MILLIMETRES);
    if (near) return near;
    joined.push(point);
    return point;
  };
  const wallEnds = new Map(
    walls.map((wall) => {
      const [fromX, fromY] = wall.from.toJson();
      const [toX, toY] = wall.to.toJson();
      return [wall, [join({ x: fromX, y: fromY }), join({ x: toX, y: toY })] as const];
    }),
  );
  const ends = (wall: Wall) => wallEnds.get(wall)!;

  // The points along each wall where it meets others, and the pieces between them
  const vertices = new Map<string, Point>();
  const edges = new Map<string, { a: string; b: string; wall: Wall }>();
  for (const wall of walls) {
    const [start, end] = ends(wall);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    const length = Math.sqrt(lengthSquared);
    const along: { t: number; point: Point }[] = [
      { t: 0, point: start },
      { t: 1, point: end },
    ];
    for (const other of walls) {
      if (other === wall) continue;
      const [otherStart, otherEnd] = ends(other);
      // Ends of the other wall on this one
      for (const point of [otherStart, otherEnd]) {
        const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
        const off = Math.abs((point.x - start.x) * dy - (point.y - start.y) * dx) / length;
        const margin = MEET_MILLIMETRES / length;
        if (t > margin && t < 1 - margin && off <= MEET_MILLIMETRES) along.push({ t, point });
      }
      // Crossings through both walls
      const ex = otherEnd.x - otherStart.x;
      const ey = otherEnd.y - otherStart.y;
      const denominator = dx * ey - dy * ex;
      if (denominator === 0) continue;
      const t = ((otherStart.x - start.x) * ey - (otherStart.y - start.y) * ex) / denominator;
      const u = ((otherStart.x - start.x) * dy - (otherStart.y - start.y) * dx) / denominator;
      const margin = MEET_MILLIMETRES / length;
      const otherMargin = MEET_MILLIMETRES / Math.hypot(ex, ey);
      if (t > margin && t < 1 - margin && u > otherMargin && u < 1 - otherMargin) {
        along.push({ t, point: { x: start.x + t * dx, y: start.y + t * dy } });
      }
    }
    along.sort((first, second) => first.t - second.t);
    let previous: string | undefined;
    for (const { point } of along) {
      const id = key(point);
      if (!vertices.has(id)) vertices.set(id, point);
      if (previous !== undefined && previous !== id) {
        const pair = previous < id ? `${previous}|${id}` : `${id}|${previous}`;
        if (!edges.has(pair)) edges.set(pair, { a: previous, b: id, wall });
      }
      previous = id;
    }
  }

  // Leave out pieces that lead nowhere, as a wall's free end does
  const neighbours = new Map<string, Set<string>>();
  for (const pair of edges.keys()) {
    const { a, b } = edges.get(pair)!;
    if (!neighbours.has(a)) neighbours.set(a, new Set());
    if (!neighbours.has(b)) neighbours.set(b, new Set());
    neighbours.get(a)!.add(pair);
    neighbours.get(b)!.add(pair);
  }
  const loose = [...neighbours.keys()].filter((id) => neighbours.get(id)!.size === 1);
  while (loose.length > 0) {
    const id = loose.pop()!;
    const [pair] = neighbours.get(id) ?? [];
    if (pair === undefined) continue;
    const { a, b } = edges.get(pair)!;
    edges.delete(pair);
    for (const end of [a, b]) {
      const set = neighbours.get(end)!;
      set.delete(pair);
      if (set.size === 1) loose.push(end);
    }
  }

  // Each vertex's pieces, by the direction they leave it in, anticlockwise
  const outgoing = new Map<string, { to: string; wall: Wall; angle: number }[]>();
  for (const { a, b, wall } of edges.values()) {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const start = vertices.get(from)!;
      const end = vertices.get(to)!;
      const list = outgoing.get(from) ?? [];
      list.push({ to, wall, angle: Math.atan2(end.y - start.y, end.x - start.x) });
      outgoing.set(from, list);
    }
  }
  for (const list of outgoing.values()) list.sort((first, second) => first.angle - second.angle);

  // Trace each area with it on the left of every piece, turning as sharply left as possible at each vertex
  const visited = new Set<string>();
  const areas: { points: Point[]; keys: string[]; sides: Wall[]; area: number }[] = [];
  for (const [start, list] of outgoing) {
    for (const first of list) {
      if (visited.has(`${start}>${first.to}`)) continue;
      const points: Point[] = [];
      const keys: string[] = [];
      const sides: Wall[] = [];
      let from = start;
      let step = first;
      while (!visited.has(`${from}>${step.to}`)) {
        visited.add(`${from}>${step.to}`);
        points.push(vertices.get(from)!);
        keys.push(from);
        sides.push(step.wall);
        const choices = outgoing.get(step.to)!;
        const back = choices.findIndex((choice) => choice.to === from);
        from = step.to;
        step = choices[(back - 1 + choices.length) % choices.length];
      }
      areas.push({ points, keys, sides, area: signedArea(points) / 1e6 });
    }
  }
  return areas;
};

const spaceAround = (
  level: Level,
  points: Point[],
  sides: Wall[],
  area: number,
  rooms: Point[][],
): EnclosedSpace | undefined => {
  // Pieces of the same wall in a row are one side; start at a change of wall so that a run isn't split
  const startAt = sides.findIndex((wall, index) => wall !== sides[(index - 1 + sides.length) % sides.length]);
  if (startAt < 0) return;
  const walls: Wall[] = [];
  for (let index = 0; index < sides.length; index++) {
    const wall = sides[(startAt + index) % sides.length];
    if (wall !== walls[walls.length - 1]) walls.push(wall);
  }
  if (walls.length < 3) return;
  // A room listing these walls must have this outline, which a wall bounding it along two stretches, as either side of
  // a notch, still can
  const outline = roomPolygon(new Room("", walls));
  if (outline.length < 3 || Math.abs(Math.abs(signedArea(outline)) - area) > Math.max(MIN_AREA, area * 1e-3)) return;
  const polygon = points.map(({ x, y }) => ({ x: x / 1000, y: y / 1000 }));
  if (rooms.some((room) => polygonsOverlap(polygon, room))) return;
  return { level, walls, polygon };
};
