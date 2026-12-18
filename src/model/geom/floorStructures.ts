import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { JsonColourRef } from "../json/Document";
import type { Level } from "../Level";
import type { FloorStructure, Joists } from "../levelStructure";
import type { Room } from "../Room";
import {
  floatingEnds,
  joistRuns,
  pointAlong,
  stretchesOver,
  SUPPORT_TOLERANCE,
  supportWalls,
  type JoistSpan,
} from "./joistBearing";
import { pointInPolygon, roomPolygon } from "./roomPolygon";
import { framingOutline } from "./wallLinings";

/**
 * A room's floor structure, laid out in plan metres. Heights are in metres relative to the level's structural floor
 * surface, so they are negative: decking or a slab reaches down from the room's floor surface, which is the level's
 * unless the room's floor is lower, and joists or a footing hang below that.
 */
export type FloorStructurePiece = {
  room: Room;
  /** What the decking covers: the room's outline, and the wall framing it reaches under. */
  decking?: Layer & { outline: Polygon[] };
  joists?: Layer & { polygons: Polygon[] };
  /** What the slab covers, as for decking. */
  slab?: Layer & { outline: Polygon[] };
  /**
   * In a room whose floor is lower than its level's, the strip of its slab or decking under walls that stand on the
   * level's floor, as outside walls do, from its floor up to the level's.
   */
  raised?: Layer & { polygons: Polygon[] };
  /** The slab's thickening along its edges under walls with no floor beyond them, below the slab. */
  footing?: Layer & { polygons: Polygon[] };
};

type Layer = { top: number; bottom: number; colour: JsonColourRef };

const toPolygon = (corners: readonly { x: number; y: number }[]): Polygon => [
  [...corners.map(({ x, y }): [number, number] => [x, y]), [corners[0].x, corners[0].y]],
];

/**
 * Joists under an outline, as rectangles cut to it. They run in the structure's direction, measured anticlockwise on
 * screen from the plan's x axis, with their centres on lines spaced from the plan's origin, so that rooms with the same
 * settings line up.
 */
export const joistPolygons = (outline: Polygon, structure: Joists): Polygon[] => {
  const angle = (structure.direction * Math.PI) / 180;
  // Plan y increases downwards on screen, so anticlockwise turns towards negative y
  const along = { x: Math.cos(angle), y: -Math.sin(angle) };
  const across = { x: Math.sin(angle), y: Math.cos(angle) };
  const points = outline[0];
  const project = (axis: { x: number; y: number }) => points.map(([x, y]) => x * axis.x + y * axis.y);
  const alongValues = project(along);
  const acrossValues = project(across);
  const start = Math.min(...alongValues) - 1;
  const end = Math.max(...alongValues) + 1;
  const spacing = structure.centreSpacing.metres;
  const half = structure.width.metres / 2;
  const first = Math.ceil((Math.min(...acrossValues) - half) / spacing);
  const last = Math.floor((Math.max(...acrossValues) + half) / spacing);
  const corner = (a: number, c: number): [number, number] => [a * along.x + c * across.x, a * along.y + c * across.y];
  const joists: Polygon[] = [];
  for (let index = first; index <= last; index++) {
    const centre = index * spacing;
    const rectangle: Ring = [
      corner(start, centre - half),
      corner(end, centre - half),
      corner(end, centre + half),
      corner(start, centre + half),
      corner(start, centre - half),
    ];
    joists.push(...intersection([rectangle], outline));
  }
  return joists;
};

type Point = { x: number; y: number };

/**
 * Where a room's floor can reach under its walls: a band outwards from each edge of its outline, which runs along a
 * wall's line, to that wall's far face. At the room's outside corners the bands reach past the corner to the far face
 * of the wall they meet, to fill the corner of the framing. `widths` are the widths of the walls along the edges, each
 * edge running from a corner to the next.
 */
const reach = (corners: readonly Point[], widths: readonly number[]): Polygon[] => {
  const count = corners.length;
  // Positive for corners anticlockwise in plan coordinates
  const turning = corners.reduce((sum, a, index) => {
    const b = corners[(index + 1) % count];
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  const sign = Math.sign(turning);
  const convex = (index: number) => {
    const before = corners[(index + count - 1) % count];
    const at = corners[index];
    const after = corners[(index + 1) % count];
    const cross = (at.x - before.x) * (after.y - at.y) - (at.y - before.y) * (after.x - at.x);
    return cross * sign > 1e-9;
  };
  return corners.map((a, index) => {
    const b = corners[(index + 1) % count];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    // Outwards, away from the room
    const out = { x: direction.y * sign, y: -direction.x * sign };
    const width = widths[index] / 2;
    const start = convex(index) ? widths[(index + count - 1) % count] / 2 : 0;
    const end = convex((index + 1) % count) ? widths[(index + 1) % count] / 2 : 0;
    const point = (along: number, across: number): [number, number] => [
      a.x + direction.x * along + out.x * across,
      a.y + direction.y * along + out.y * across,
    ];
    return [
      [point(-start, 0), point(length + end, 0), point(length + end, width), point(-start, width), point(-start, 0)],
    ];
  });
};

// Clipping fails on edges that nearly but don't quite meet, as where walls are worked out from different corners, so
// outlines are snapped to the nearest micrometre
const snap = (polygon: Polygon): Polygon =>
  polygon.map((ring) => ring.map(([x, y]): [number, number] => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));

const unionAll = (polygons: readonly Polygon[]) =>
  polygons.length === 0 ? [] : union(polygons[0], ...polygons.slice(1));

type LaidOutRoom = {
  room: Room;
  structure: FloorStructure;
  outline: Polygon;
  corners: Point[];
  widths: number[];
  reach: Polygon[];
  /** The height of the room's floor surface: 0, or below for a room whose floor is lower than its level's. */
  floor: number;
};

/**
 * Takes for each room in turn the part of the framing within its reach, if no other room has it, and returns what each
 * room took. Rooms with higher floors go first, and a room can take framing under walls with none of the rooms in
 * `rooms` on the far side, or only rooms with lower floors, so that the higher floor reaches under the whole wall and
 * the step down is at the lower room's face of it.
 */
const claimFraming = (rooms: readonly LaidOutRoom[], framing: ReturnType<typeof framingOutline>) => {
  const claims = new Map<Room, Polygon[]>();
  if (!framing || rooms.length === 0) return claims;
  const snappedFraming = framing.map(snap);
  const ordered = [...rooms].sort((a, b) => b.floor - a.floor);
  let taken: Polygon[] = [];
  const spareAt = new Map<number, Polygon[]>();
  for (const { room, floor, reach: band } of ordered) {
    if (!spareAt.has(floor)) {
      const level = rooms.filter((other) => other.floor >= floor - 1e-9).map(({ outline }) => outline);
      spareAt.set(floor, difference(snappedFraming, ...level).map(snap));
    }
    const base = spareAt.get(floor)!;
    const spare = taken.length > 0 ? difference(base, ...taken).map(snap) : base;
    if (spare.length === 0) continue;
    const claim = intersection(spare, unionAll(band.map(snap))).map(snap);
    if (claim.length === 0) continue;
    claims.set(room, claim);
    taken = [...taken, ...claim];
  }
  return claims;
};

const insidePolygons = (point: Point, polygons: readonly Polygon[]) =>
  polygons.some(
    ([outer, ...holes]) =>
      pointInPolygon(point, ringPoints(outer)) && !holes.some((hole) => pointInPolygon(point, ringPoints(hole))),
  );

const ringPoints = (ring: Ring): Point[] => ring.map(([x, y]) => ({ x, y }));

/**
 * Bands along the edges of a room's outline where its floor reaches under the wall, which are the slab's edges: from
 * the wall's far face inwards by the footing's width. Each is lengthened past the room's outside corners to the far
 * face of the wall it meets, and past its inside corners by the footing's width, to fill the corners.
 */
const footingBands = (corners: readonly Point[], widths: readonly number[], footing: number, free: boolean[]) => {
  const count = corners.length;
  const turning = corners.reduce((sum, a, index) => {
    const b = corners[(index + 1) % count];
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  const sign = Math.sign(turning);
  const convex = (index: number) => {
    const before = corners[(index + count - 1) % count];
    const at = corners[index];
    const after = corners[(index + 1) % count];
    const cross = (at.x - before.x) * (after.y - at.y) - (at.y - before.y) * (after.x - at.x);
    return cross * sign > 1e-9;
  };
  return corners.flatMap((a, index): Polygon[] => {
    if (!free[index]) return [];
    const b = corners[(index + 1) % count];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const out = { x: direction.y * sign, y: -direction.x * sign };
    const outer = widths[index] / 2;
    // Past an outside corner to the far face of the wall it meets, or past an inside corner by the footing's width
    const extend = (corner: number, neighbour: number) => (convex(corner) ? widths[neighbour] / 2 : footing);
    const start = extend(index, (index + count - 1) % count);
    const end = extend((index + 1) % count, (index + 1) % count);
    const point = (along: number, across: number): [number, number] => [
      a.x + direction.x * along + out.x * across,
      a.y + direction.y * along + out.y * across,
    ];
    const inner = outer - footing;
    return [
      [
        [
          point(-start, inner),
          point(length + end, inner),
          point(length + end, outer),
          point(-start, outer),
          point(-start, inner),
        ],
      ],
    ];
  });
};

/**
 * The floor structures of a level's rooms: decking or a slab from the room's floor surface down, and joists below
 * decking or a footing below a slab's edges. A room's floor covers its outline, which meets other rooms at the middle
 * of the walls between them. Where a wall has no floor on its far side, the floor runs under the whole wall to its far
 * face: decking or a slab where the far side has neither, such as outside or an attic space, or has a lower floor, and
 * joists where the far side has no floor structure. Joists that would rise into another room's decking or slab there,
 * as an attic's without decking do, are cut back from it. A slab's footing runs along the edges where it reaches under
 * a wall, inwards from the wall's far face.
 */
export const floorStructurePieces = (level: Level): FloorStructurePiece[] => {
  let pieces: FloorStructurePiece[];
  try {
    pieces = layOutFloors(level, framingOutline(level.walls));
  } catch {
    // If clipping fails all the same, floors cover their rooms' outlines alone, rather than not being drawn
    pieces = layOutFloors(level, undefined);
  }
  try {
    return extendJoists(level, pieces);
  } catch {
    return pieces;
  }
};

/**
 * The parts of each room's decking under the framing of the level's walls (not virtual or attic walls, which aren't
 * drawn in 3D), by room: what the walls' bottom plates stand on, for drawing when the decking is otherwise hidden, so
 * that the walls don't float over the joists.
 */
export const deckingUnderWalls = (level: Level, pieces: readonly FloorStructurePiece[]): Map<Room, Polygon[]> => {
  const result = new Map<Room, Polygon[]>();
  const framing = framingOutline(level.walls.filter((wall) => !wall.attic));
  if (!framing) return result;
  for (const piece of pieces) {
    if (!piece.decking) continue;
    try {
      const under = intersection(piece.decking.outline.map(snap), framing.map(snap));
      if (under.length > 0) result.set(piece.room, under);
    } catch {
      // Without it the walls float over the joists, as before
    }
  }
  return result;
};

/**
 * Extends each joist end that reaches more than `JOIST_END_ALLOWANCE` past the last wall below it, along its line, to
 * the far side of the next wall below, however far that is, as joists run on past the room above to the wall that
 * carries them; a long way may mean there's really a beam, which isn't modelled yet. Deeper joists take the space: an end isn't extended if another room's joists at least
 * as deep are in the way, and an extended joist cuts back other rooms' shallower joists, across the whole of its
 * spacing, as an upper floor's joists do an attic's on the strip between the upper storey's wall and the wall below.
 * Decking stays within its room.
 */
const extendJoists = (level: Level, pieces: FloorStructurePiece[]): FloorStructurePiece[] => {
  const supports = supportWalls(level);
  if (!supports) return pieces;
  const runs = joistRuns(pieces);
  const depth = (piece: FloorStructurePiece) => (piece.joists ? piece.joists.top - piece.joists.bottom : 0);
  const spans = runs.flatMap((run) => run.spans);
  const grown = new Map<Polygon, Polygon>();
  const cuts: { room: Room; depth: number; region: Polygon }[] = [];
  for (const run of runs) {
    const floats = floatingEnds(run, supports);
    for (const end of ["start", "end"] as const) {
      if (!floats[end]) continue;
      const at = end === "start" ? run.start : run.end;
      // The pieces that reach the end, as a joist along a room's edge is split lengthwise between the rooms
      const ending = run.spans.filter(
        (span) => Math.abs((end === "start" ? span.start : span.end) - at) <= SUPPORT_TOLERANCE,
      );
      const { along, across, spacing } = run.spans[0];
      const sign = end === "start" ? -1 : 1;
      const direction = { x: along.x * sign, y: along.y * sign };
      const from = pointAlong(run, at);
      // The far side of the first wall below the line beyond the end, less the tolerance for walls that miss
      const reached = stretchesOver(from, direction, Infinity, supports).sort(
        (first, second) => first[0] - second[0],
      )[0];
      if (!reached) continue;
      const mine = Math.max(...ending.map((span) => depth(span.piece)));
      const blocked = spans.some(
        (other) =>
          !run.spans.includes(other) &&
          !ending.some((span) => span.piece.room === other.piece.room) &&
          depth(other.piece) >= mine - 1e-9 &&
          crossesStrip(from, direction, reached[0], other),
      );
      if (blocked) continue;
      const to = at + sign * Math.max(reached[0], reached[1] - SUPPORT_TOLERANCE);
      const strip = (centre: number, half: number) =>
        snap(
          toPolygon(
            [
              [at, centre - half],
              [to, centre - half],
              [to, centre + half],
              [at, centre + half],
            ].map(([a, c]) => ({ x: a * along.x + c * across.x, y: a * along.y + c * across.y })),
          ),
        );
      for (const span of ending) {
        const polygon = grown.get(span.polygon) ?? span.polygon;
        grown.set(span.polygon, union(snap(polygon), strip(span.centre, span.width / 2))[0] ?? polygon);
        cuts.push({ room: span.piece.room, depth: mine, region: strip(run.centre, spacing / 2) });
      }
    }
  }
  if (grown.size === 0) return pieces;
  return pieces.map((piece) => {
    if (!piece.joists) return piece;
    const others = cuts
      .filter(({ room, depth: other }) => room !== piece.room && other > depth(piece) + 1e-9)
      .map(({ region }) => region);
    const polygons = piece.joists.polygons.flatMap((polygon) => {
      const kept = grown.get(polygon) ?? polygon;
      return others.length > 0 ? difference(snap(kept), ...others) : [kept];
    });
    return { ...piece, joists: { ...piece.joists, polygons } };
  });
};

// Whether the line from `from` along `direction` crosses another joist's strip, its length by its spacing, between just
// past its start and `length`
const crossesStrip = (from: Point, direction: Point, length: number, other: JoistSpan) => {
  let low = SUPPORT_TOLERANCE;
  let high = length;
  for (const [axis, min, max] of [
    [other.along, other.start, other.end],
    [other.across, other.centre - other.spacing / 2, other.centre + other.spacing / 2],
  ] as const) {
    const position = from.x * axis.x + from.y * axis.y;
    const rate = direction.x * axis.x + direction.y * axis.y;
    if (Math.abs(rate) < 1e-12) {
      if (position <= min || position >= max) return false;
      continue;
    }
    const t1 = (min - position) / rate;
    const t2 = (max - position) / rate;
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
    if (low >= high) return false;
  }
  return true;
};

const hasSurface = (structure: FloorStructure) => structure.type === "slab" || structure.decking !== undefined;

const surfaceThickness = (structure: FloorStructure) =>
  structure.type === "slab" ? structure.thickness.metres : (structure.decking?.thickness.metres ?? 0);

const layOutFloors = (level: Level, framing: ReturnType<typeof framingOutline>): FloorStructurePiece[] => {
  const widest = Math.max(0, ...level.walls.filter((wall) => !wall.virtual).map((wall) => wall.width.metres));
  const rooms = level.rooms.flatMap((room): LaidOutRoom[] => {
    const structure = room.floorStructure;
    if (!structure) return [];
    const outlineCorners = roomPolygon(room);
    if (outlineCorners.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return [];
    // Each corner is where a wall meets the next, so the edge from it runs along the next wall; if any walls didn't
    // meet, the widest wall's width stands in for them all
    const { walls } = room;
    const edgeWidths =
      outlineCorners.length === walls.length
        ? outlineCorners.map((_, index) => walls[(index + 1) % walls.length].width.metres)
        : outlineCorners.map(() => widest);
    // A corner repeated, as where a wall runs into the room and back, makes an edge with no length and no direction,
    // which would spoil the clipping of the whole level
    const kept = outlineCorners.flatMap((corner, index) => {
      const next = outlineCorners[(index + 1) % outlineCorners.length];
      return Math.hypot(next.x - corner.x, next.y - corner.y) > 1e-9 ? [index] : [];
    });
    const corners = kept.map((index) => outlineCorners[index]);
    const widths = kept.map((index) => edgeWidths[index]);
    if (corners.length < 3) return [];
    return [
      {
        room,
        structure,
        outline: snap(toPolygon(corners)),
        corners,
        widths,
        reach: reach(corners, widths),
        floor: 0 - room.floorOffset.metres,
      },
    ];
  });
  const surfaceClaims = claimFraming(
    rooms.filter(({ structure }) => hasSurface(structure)),
    framing,
  );
  const joistClaims = claimFraming(rooms, framing);
  const bottoms = new Map(rooms.map(({ room, structure, floor }) => [room, floor - surfaceThickness(structure)]));
  // Other rooms' decking or slabs reaching under a wall lower than the top of a room's joists
  const surfacesAgainst = (room: Room, top: number) =>
    [...surfaceClaims].flatMap(([other, claim]) =>
      other !== room && (bottoms.get(other) ?? 0) < top - 1e-9 ? claim : [],
    );
  return rooms.map(({ room, structure, outline, corners, widths, floor }) => {
    const claim = surfaceClaims.get(room) ?? [];
    const surface = unionAll([outline, ...claim]);
    const othersClaims = [...surfaceClaims].flatMap(([other, otherClaim]) => (other === room ? [] : otherClaim));
    const raised = raisedStrip(level, room, surface, othersClaims, widest, structure);
    if (structure.type === "slab") {
      const bottom = floor - structure.thickness.metres;
      const piece: FloorStructurePiece = {
        room,
        slab: { outline: surface, top: floor, bottom, colour: structure.colour },
        ...(raised && { raised }),
      };
      const { footing } = structure;
      if (!footing || claim.length === 0) return piece;
      // An edge is the slab's own where the slab reaches under its wall, which a point just outside its middle shows
      const sign = Math.sign(
        corners.reduce((sum, p, i) => {
          const q = corners[(i + 1) % corners.length];
          return sum + p.x * q.y - q.x * p.y;
        }, 0),
      );
      const free = corners.map((a, index) => {
        const b = corners[(index + 1) % corners.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length === 0) return false;
        const out = { x: ((b.y - a.y) / length) * sign, y: (-(b.x - a.x) / length) * sign };
        const across = widths[index] / 4;
        return insidePolygons({ x: (a.x + b.x) / 2 + out.x * across, y: (a.y + b.y) / 2 + out.y * across }, claim);
      });
      const bands = footingBands(corners, widths, footing.width.metres, free);
      if (bands.length === 0) return piece;
      const polygons = intersection(unionAll(bands.map(snap)), surface);
      if (polygons.length === 0) return piece;
      return {
        ...piece,
        footing: { polygons, top: bottom, bottom: floor - footing.depth.metres, colour: structure.colour },
      };
    }
    const top = floor - (structure.decking?.thickness.metres ?? 0);
    // Where another room's decking or slab reaches under a wall, it takes the place of the top of this room's joists,
    // which are cut back from there
    const others = surfacesAgainst(room, top);
    const joisted = unionAll([outline, ...(joistClaims.get(room) ?? [])]);
    const joistOutline = others.length > 0 ? difference(joisted, ...others) : joisted;
    return {
      room,
      ...(structure.decking
        ? { decking: { outline: surface, top: floor, bottom: top, colour: structure.decking.colour } }
        : {}),
      ...(raised && { raised }),
      joists: {
        polygons: joistOutline.flatMap((polygon) => joistPolygons(polygon, structure)),
        top,
        bottom: top - structure.depth.metres,
        colour: structure.colour,
      },
    };
  });
};

/**
 * The part of a lowered room's slab or decking, `surface`, that is under stretches of its walls standing higher than
 * its floor, other than where other rooms' slabs or decking reach under them, `others`, as at a step up into a higher
 * room. The stretches reach past the ends of their walls by half the widest wall, to fill the corners of the framing.
 */
const raisedStrip = (
  level: Level,
  room: Room,
  surface: Polygon[],
  others: readonly Polygon[],
  widest: number,
  structure: FloorStructure,
): FloorStructurePiece["raised"] => {
  const offset = room.floorOffset.metres;
  if (offset <= 0 || !hasSurface(structure)) return undefined;
  const bands = room.walls.flatMap((wall): Polygon[] => {
    if (wall.virtual) return [];
    const from = { x: wall.from.x.metres, y: wall.from.y.metres };
    const length = Math.hypot(wall.to.x.metres - from.x, wall.to.y.metres - from.y);
    if (length === 0) return [];
    const along = { x: (wall.to.x.metres - from.x) / length, y: (wall.to.y.metres - from.y) / length };
    const half = wall.width.metres / 2;
    const point = (t: number, across: number): [number, number] => [
      from.x + along.x * t - along.y * across,
      from.y + along.y * t + along.x * across,
    ];
    return level.wallDrops(wall).flatMap(({ from: start, to: end, drop }): Polygon[] => {
      if (drop >= offset - 1e-9) return [];
      const a = start <= 1e-9 ? -widest / 2 : start;
      const b = end >= length - 1e-9 ? length + widest / 2 : end;
      return [snap([[point(a, -half), point(b, -half), point(b, half), point(a, half), point(a, -half)]])];
    });
  });
  if (bands.length === 0) return undefined;
  const under = intersection(unionAll(bands), surface).map(snap);
  const polygons = others.length > 0 && under.length > 0 ? difference(under, ...others) : under;
  if (polygons.length === 0) return undefined;
  const colour = structure.type === "slab" ? structure.colour : structure.decking!.colour;
  return { polygons, top: 0, bottom: 0 - offset, colour };
};
