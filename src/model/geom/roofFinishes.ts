import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import type { Roofing } from "../Roof";
import {
  faceHeight,
  polygonOf,
  segmentParts,
  type RoofFace,
  type RoofGeometry,
  type RoofLine,
  type RoofOutlineLine,
} from "./roofGeometry";
import type { Vec } from "./roofSkeleton";
import { pointInPolygon, roomPolygon } from "./roomPolygon";
import type { Room } from "../Room";
import type { Wall } from "../Wall";
import { isFreeEnd } from "./wallFraming";
import { frame, framingOutline, strip } from "./wallLinings";

/**
 * The finishes round a roof's edges, worked out from its planes and its settings: the fascia along the eaves, barge
 * boards along the verges, the soffit lining under them, and flashings where the roof meets a wall that rises through
 * it. Each is a set of plan outlines in metres, with heights above the roof's level's floor that vary linearly across
 * them, so that they can be drawn as prisms with sloping tops and bottoms. They don't depend on the roof's framing,
 * which isn't modelled yet: if that later changes how high the roof sits, they move with its planes.
 */

/** A height that varies linearly in plan: `a + x·p.x + y·p.y`, in metres above the roof's level's floor. */
export type Linear = { a: number; x: number; y: number };

export const heightAt = (linear: Linear, point: Vec) => linear.a + linear.x * point.x + linear.y * point.y;

const level = (a: number): Linear => ({ a, x: 0, y: 0 });
const raise = (linear: Linear, by: number): Linear => ({ ...linear, a: linear.a + by });

export type RoofFinishKind =
  | "fascia"
  | "barge"
  | "eavesSoffit"
  | "vergeSoffit"
  | "soffitEnd"
  | "flashing"
  | "ridgeFlashing"
  | "polycarbonate"
  | "glazingBar";

/** A finish: plan outlines, which may have holes, between a bottom and a top. */
export type RoofFinishPart = { kind: RoofFinishKind; polygons: Polygon[]; bottom: Linear; top: Linear };

/** How thick the soffit lining is drawn, in metres. Fixed until there's a reason to set it. */
export const SOFFIT_THICKNESS_METRES = 0.006;
/** Flashings: the sheet's thickness, how far up the wall it goes, and how far it reaches out over the roofing. */
export const FLASHING_THICKNESS_METRES = 0.00055;
export const FLASHING_UPSTAND_METRES = 0.1;
// How far the upstand is set into the framing, as drawn in the plane of the cladding's back, which of them shows from
// inside is arbitrary
const UPSTAND_SET_IN_METRES = 0.0002;
export const FLASHING_COVER_METRES = 0.15;
/** How far each side of a ridge or hip flashing reaches down the slope: New Zealand's standard ridge. */
export const RIDGE_FLASHING_COVER_METRES = 0.13;
// How far past a ridge's end at a verge or wall its flashing is drawn before it's cut off there, in covers
const RIDGE_FLASHING_PAST = 4;
// How far past the ends of the roofing's crests a ridge or hip's flashing carries on at the eaves, to cover them
const RIDGE_FLASHING_LAP_METRES = 0.005;
/** How far above the roofing cladding stops, where a roof meets the wall, as is usual in New Zealand. */
export const CLADDING_ROOF_CLEARANCE_METRES = 0.035;

const snapValue = (value: number) => Math.round(value * 1e6) / 1e6;
const ring = (points: readonly Vec[]): Ring => {
  const result = points.map(({ x, y }): [number, number] => [snapValue(x), snapValue(y)]);
  return [...result, result[0]];
};
const snapPolygons = (polygons: Polygon[]): Polygon[] =>
  polygons.map((polygon) => polygon.map((r) => r.map(([x, y]): [number, number] => [snapValue(x), snapValue(y)])));
const signedArea = (points: readonly Vec[]) =>
  points.reduce(
    (sum, p, i) => sum + p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y,
    0,
  ) / 2;
const polygonArea = (polygons: Polygon[]) =>
  polygons.reduce(
    (sum, polygon) =>
      sum +
      polygon.reduce((inner, r, index) => {
        const area = Math.abs(signedArea(r.slice(0, -1).map(([x, y]) => ({ x, y }))));
        return inner + (index === 0 ? area : -area);
      }, 0),
    0,
  );

// Clipping can fail on nearly touching edges; a failed step leaves nothing rather than something wrong
const safely = (operation: () => Polygon[]): Polygon[] => {
  try {
    return snapPolygons(operation());
  } catch {
    return [];
  }
};
const meet = (a: Polygon[], b: Polygon[]) => (a.length === 0 || b.length === 0 ? [] : safely(() => intersection(a, b)));
const minus = (a: Polygon[], b: Polygon[]) => (a.length === 0 || b.length === 0 ? a : safely(() => difference(a, b)));
const MIN_AREA = 1e-8;
const kept = (polygons: Polygon[]) => (polygonArea(polygons) > MIN_AREA ? polygons : []);

/** The plane of a face, as a linear height. */
export const facePlane = (geometry: RoofGeometry, face: RoofFace): Linear => ({
  a: geometry.base - face.c / face.speed,
  x: face.n.x / face.speed,
  y: face.n.y / face.speed,
});

/** How far a roof's roofing stands above its plane, measured upright, on a face: the sheet's depth, on the slope. */
const crestHeight = (roofing: Roofing | undefined, face: RoofFace) =>
  roofing ? (roofing.depth.metres * Math.hypot(face.speed, 1)) / face.speed : 0;

/**
 * The stretches of a segment over each of a roof's faces, before the roof is cut away, as distances in metres along it
 * from `from`, with the face over each.
 */
export const faceSpansAlong = (
  geometry: RoofGeometry,
  from: Vec,
  to: Vec,
  { cut = false } = {},
): { a: number; b: number; face: RoofFace }[] => {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const spans: { a: number; b: number; face: RoofFace }[] = [];
  for (const face of geometry.faces) {
    for (const piece of cut ? face.pieces : face.whole) {
      for (const [a, b] of segmentParts(from, to, [piece], (point) => pointInPolygon(point, piece))) {
        if ((b - a) * length > 1e-9) spans.push({ a: a * length, b: b * length, face });
      }
    }
  }
  return spans.sort((p, q) => p.a - q.a);
};

/**
 * The height of a roof's roofing above its level's floor along a segment, as stretches of points [along, height]: its
 * planes, raised by the roofing's crests. Where it is, is found along the segment moved by `probe`, and only where the
 * roof hasn't been cut away, as just outside a wall that rises through it.
 */
export const roofingProfileAlong = (
  geometry: RoofGeometry,
  from: Vec,
  to: Vec,
  probe: Vec = { x: 0, y: 0 },
): [number, number][][] => {
  const roofing = geometry.roof.roofing();
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const at = (along: number) => ({
    x: from.x + ((to.x - from.x) * along) / length,
    y: from.y + ((to.y - from.y) * along) / length,
  });
  const moved = (point: Vec) => ({ x: point.x + probe.x, y: point.y + probe.y });
  const stretches: [number, number][][] = [];
  for (const { a, b, face } of faceSpansAlong(geometry, moved(from), moved(to), { cut: true })) {
    const crest = crestHeight(roofing, face);
    const ha = faceHeight(geometry, face, at(a)) + crest;
    const hb = faceHeight(geometry, face, at(b)) + crest;
    const last = stretches.at(-1);
    const end = last?.at(-1);
    if (last && end && Math.abs(end[0] - a) < 1e-6) {
      if (Math.abs(end[1] - ha) > 1e-6) last.push([a, ha]);
      last.push([b, hb]);
    } else {
      stretches.push([
        [a, ha],
        [b, hb],
      ]);
    }
  }
  return stretches;
};

type Segment = { line: RoofOutlineLine; from: Vec; to: Vec };

/**
 * The polygon where a roof's outline lines meet, each moved in by `offset(line)` from its eaves or verge, with which
 * line each of its sides lies on; sides that step between parallel lines lie on none.
 */
export const outlineAt = (lines: readonly RoofOutlineLine[], offset: (line: RoofOutlineLine) => number) => {
  const moved = lines.map((line) => ({ ...line, c: line.c + offset(line) }));
  const points = polygonOf(moved);
  const sides = points.map((from, index): Segment | undefined => {
    const to = points[(index + 1) % points.length];
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const line = moved.findIndex(
      (candidate) => Math.abs(candidate.n.x * middle.x + candidate.n.y * middle.y - candidate.c) < 1e-6,
    );
    return line < 0 ? undefined : { line: lines[line], from, to };
  });
  return { points, sides };
};

/** How far the roofing carries on past the fascia, to drain into the gutter. */
export const ROOFING_INTO_GUTTER_METRES = 0.05;

/** The part of a convex polygon where `value`, which is linear, isn't below 0. */
const clipTo = (polygon: readonly Vec[], value: (point: Vec) => number): Vec[] =>
  polygon.flatMap((p, index) => {
    const q = polygon[(index + 1) % polygon.length];
    const [a, b] = [value(p), value(q)];
    const crossing = { x: p.x + ((q.x - p.x) * a) / (a - b), y: p.y + ((q.y - p.y) * a) / (a - b) };
    return [...(a >= 0 ? [p] : []), ...(a >= 0 !== b >= 0 ? [crossing] : [])];
  });

/**
 * The pieces of a face that are roofed: its own, and where the eaves have a gutter, the strip that carries on past the
 * fascia into it. Beside another plane the strip ends where the two planes meet, carried on past the hip or valley.
 */
export const roofingPieces = (geometry: RoofGeometry, face: RoofFace): Vec[][] =>
  piecesPastEaves(geometry, face, roofingPastEaves(geometry));

const roofingPastEaves = ({ roof }: RoofGeometry) =>
  Math.min(ROOFING_INTO_GUTTER_METRES, (roof.gutter()?.width.metres ?? 0) / 2);

/** A face's pieces, and the strip that carries on `past` its eaves, as `roofingPieces` describes. */
const piecesPastEaves = (geometry: RoofGeometry, face: RoofFace, past: number): Vec[][] => {
  if (past <= 0) return face.pieces;
  const lines = geometry.outlineLines;
  const { sides } = outlineAt(lines, () => 0);
  const index = sides.findIndex((side) => side?.line.edges === face.edges);
  const side = sides[index];
  if (!side) return face.pieces;
  const { line, from, to } = side;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const d = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const height = (of: RoofOutlineLine, p: Vec) => (of.n.x * p.x + of.n.y * p.y - of.c) / of.speed;
  // Long enough to reach past a mitre at any usual corner
  const reach = past * 20;
  const at = (along: number, out: number) => ({
    x: from.x + d.x * along - line.n.x * out,
    y: from.y + d.y * along - line.n.y * out,
  });
  let strip: Vec[] = [at(-reach, 0), at(length + reach, 0), at(length + reach, past), at(-reach, past)];
  const keepMiddle = (value: (p: Vec) => number) => {
    const sign = value(middle) < 0 ? -1 : 1;
    strip = clipTo(strip, (p) => sign * value(p));
  };
  for (const [neighbour, end] of [
    [sides[(index - 1 + sides.length) % sides.length], from],
    [sides[(index + 1) % sides.length], to],
  ] as const) {
    const other = neighbour?.line;
    if (!other || Math.abs(other.n.x * d.x + other.n.y * d.y) < 1e-9) {
      keepMiddle((p) => (p.x - end.x) * d.x + (p.y - end.y) * d.y);
    } else if (other.speed === 0) {
      keepMiddle((p) => other.n.x * p.x + other.n.y * p.y - other.c);
    } else {
      keepMiddle((p) => height(line, p) - height(other, p));
      // At an outside corner, no further than the other eaves' roofing
      const beyond = (p: Vec) => other.n.x * p.x + other.n.y * p.y - other.c;
      if (beyond(middle) > 0) strip = clipTo(strip, (p) => beyond(p) + past);
    }
  }
  // Cutting a corner through leaves its point twice
  strip = strip.filter((p, i) => {
    const q = strip[(i + 1) % strip.length];
    return Math.hypot(q.x - p.x, q.y - p.y) > 1e-6;
  });
  if (strip.length < 3) return face.pieces;
  const cuts = geometry.cuts.map((cut): Polygon => [ring(cut)]);
  const left = cuts.length > 0 ? kept(minus([[ring(strip)]], cuts)) : [[ring(strip)]];
  return [...face.pieces, ...left.map(([outer]) => outer.slice(0, -1).map(([x, y]) => ({ x, y })))];
};

/** A point moved square to a line of the outline to where `n·p = c`. */
const movedOnto = ({ n }: RoofOutlineLine, [x, y]: [number, number], c: number): Vec => {
  const by = c - (n.x * x + n.y * y);
  return { x: x + n.x * by, y: y + n.y * by };
};

/** A quadrilateral between two parallel lines across a segment, at `a` and `b` along it, reaching `far` either side. */
const across = (from: Vec, to: Vec, a: number, b: number, far: number): Polygon[] => {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const d = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const n = { x: -d.y, y: d.x };
  const at = (along: number, out: number) => ({
    x: from.x + d.x * along + n.x * out,
    y: from.y + d.y * along + n.y * out,
  });
  return [[ring([at(a, -far), at(b, -far), at(b, far), at(a, far)])]];
};

/**
 * A stretch of a gable, in the plane of its wall, where no wall stands under it: over a verandah's virtual wall, or
 * past the corner of the building, over the eaves. It is between `from` and `to`, in metres along `wall` from its start
 * and past its ends, and needs closing from the eaves soffit up to the verge soffit. `wall` is the longest of the
 * gable's walls, or of its virtual walls if it has no others, and `sign` is 1 where its face A is outside, or else -1.
 * `from` and `to` are at the outside of the cladding, and `fromBack` and `toBack` at its back, which differ where it
 * meets cladding mitred round a corner.
 */
export type GableGap = {
  line: RoofOutlineLine;
  wall: Wall;
  sign: 1 | -1;
  from: number;
  to: number;
  fromBack: number;
  toBack: number;
};

/**
 * The stretches of a roof's gables, out to the backs of the fascias, that its walls and their cladding don't close, as
 * over a verandah or a glazed wall, which stops under the soffit.
 */
export const gableGaps = (geometry: RoofGeometry): GableGap[] => {
  const { roof, outlineLines: lines } = geometry;
  const thickness = roof.fascia().thickness.metres;
  const cladding = roof.claddingDepth().metres;
  const framed = roof.level.walls.filter((wall) => !wall.virtual);
  return outlineAt(lines, () => thickness).sides.flatMap((side): GableGap[] => {
    if (!side || side.line.speed !== 0) return [];
    const { line } = side;
    const walls = line.edges.map((edge) => edge.wall);
    // A glazed wall stops under the soffit, so it doesn't close the gable above it
    const standing = walls.filter((wall) => !wall.virtual);
    const wall = (standing.length > 0 ? standing : walls).reduce((longest, candidate) =>
      frame(candidate).length > frame(longest).length ? candidate : longest,
    );
    const closing = standing.filter((other) => !other.glazed);
    const { direction, fromX, fromY } = frame(wall);
    const along = (x: number, y: number) => (x - fromX) * direction.x + (y - fromY) * direction.y;
    const ends = [along(side.from.x, side.from.y), along(side.to.x, side.to.y)];
    const last = Math.max(...ends);
    // What the walls and their cladding close, round the corners they meet other walls at
    const closed = closing
      .map((other) => {
        const { length, at } = frame(other);
        const half = other.width.metres / 2;
        const mitre = (atEnd: boolean) => (isFreeEnd(other, atEnd, framed) ? 0 : cladding);
        const start = { at: along(...at(-half - mitre(false), 0)), mitre: mitre(false) };
        const end = { at: along(...at(length + half + mitre(true), 0)), mitre: mitre(true) };
        return start.at < end.at ? { start, end } : { start: end, end: start };
      })
      .sort((a, b) => a.start.at - b.start.at);
    // Face A is on the side of the wall's normal, and the line's normal is inwards
    const sign = -direction.y * line.n.x + direction.x * line.n.y < 0 ? 1 : -1;
    const gaps: GableGap[] = [];
    const edge = { at: last, mitre: 0 };
    let from = { at: Math.min(...ends), mitre: 0 };
    for (const { start, end } of [...closed, { start: edge, end: edge }]) {
      const to = start.at < last ? start : edge;
      if (to.at - from.at > 1e-6) {
        gaps.push({
          line,
          wall,
          sign,
          from: from.at,
          to: to.at,
          fromBack: from.at - from.mitre,
          toBack: to.at + to.mitre,
        });
      }
      if (end.at > from.at) from = end;
      if (from.at >= last) break;
    }
    return gaps;
  });
};

/**
 * Whether one of a roof's eaves lines on a virtual wall runs along a room, as one of its walls, or crosses it, as where
 * the house's walls carry on under the eave past the eaves line.
 */
const underEaves = (room: Room, eavesWalls: readonly Wall[]) => {
  const corners = roomPolygon(room);
  if (corners.length < 3) return false;
  // Crossing: somewhere along it, the room is on both sides of it, which it isn't where the wall only meets its edge
  const inside = ([x, y]: [number, number]) => pointInPolygon({ x, y }, corners);
  const crosses = (wall: Wall) => {
    const { length, at } = frame(wall);
    const steps = Math.max(1, Math.ceil(length / 0.1));
    for (let step = 0; step <= steps; step++) {
      const along = (length * step) / steps;
      if (inside(at(along, 0.005)) && inside(at(along, -0.005))) return true;
    }
    return false;
  };
  return eavesWalls.some((wall) => wall.virtual && (room.walls.includes(wall) || crosses(wall)));
};

/**
 * The rooms of a roof's level that its eaves soffit carries on back across, to their walls: the outdoor rooms under it,
 * which it lines, and the rooms with no ceiling that an eaves line on a virtual wall crosses or runs along, as a room
 * built under an eave leaves the soffit there. A room's ceiling hides it, so it isn't carried over one. None without a
 * soffit.
 */
export const soffitRooms = (geometry: RoofGeometry): Room[] => {
  if (!geometry.roof.soffit()) return [];
  const eavesWalls = eavesLineWalls(geometry);
  return geometry.roof.level.rooms.filter(
    (room) => room.outdoor || (!room.ceilingLining && underEaves(room, eavesWalls)),
  );
};

const eavesLineWalls = (geometry: RoofGeometry) =>
  geometry.outlineLines.filter((line) => line.speed > 0).flatMap((line) => line.edges.map((edge) => edge.wall));

/**
 * Whether a roof's eaves soffit would be carried across an indoor room of its level if the room had no ceiling, as
 * where one of its eaves lines on a virtual wall crosses or runs along the room.
 */
export const soffitWouldCross = (geometry: RoofGeometry, room: Room) =>
  geometry.roof.soffit() !== undefined && !room.outdoor && underEaves(room, eavesLineWalls(geometry));

/**
 * A roof's fascia, barge boards and soffits. The fascia runs along each sloped edge's eaves, plumb, with its outer face
 * on the outline and its top at the plane; the barge boards do the same along the verges, following the rake. They meet
 * with mitres at the outline's corners, and stop where the roof is cut away, where a board closes the verge's end. The eaves soffit is level, the lip above
 * the fascia's bottom edge, from the outside face of the walls' framing (virtual walls' included), over the top of their
 * cladding, out to the back of the fascia. Under each verge, from the gable wall out to the back of the barge and between the outline's
 * corners, the verge soffit follows the rake instead, the lip above the barge's bottom edge, and soffit ends close the
 * step between it and the level eaves soffit where no wall stands under the gable (`gableGaps`). The eaves soffit carries on back across
 * the rooms under the eaves to their walls (`soffitRooms`). Without a soffit, only the boards.
 */
export const roofEdgeFinishes = (geometry: RoofGeometry): RoofFinishPart[] => {
  const { roof, outlineLines: lines, base } = geometry;
  const fascia = roof.fascia();
  const soffit = roof.soffit();
  const depth = fascia.depth.metres;
  const thickness = fascia.thickness.metres;
  const cladding = roof.claddingDepth().metres;
  const parts: RoofFinishPart[] = [];
  const outer = outlineAt(lines, () => 0);
  const inner = outlineAt(lines, () => thickness);
  if (outer.points.length !== inner.points.length || outer.points.length < 3) return parts;
  const cuts: Polygon[] = geometry.cuts.map((cut) => [ring(cut)]);
  const cutAway = (polygons: Polygon[]) =>
    cuts.length > 0 ? minus(polygons, union(cuts[0], ...cuts.slice(1))) : polygons;
  // How far a line's verge is from its wall's cladding
  const reach = (line: RoofOutlineLine) => line.face - cladding - line.c;
  const far = Math.max(...lines.map(reach)) * 2 + 1;

  // Each verge's stretches over the faces next to it, and the plane over each
  const vergeSpans = new Map<RoofOutlineLine, { a: number; b: number; plane: Linear }[]>();
  outer.sides.forEach((side) => {
    if (!side || side.line.speed !== 0) return;
    // Just inside the verge, where the faces are
    const nudge = { x: side.line.n.x * 1e-4, y: side.line.n.y * 1e-4 };
    const from = { x: side.from.x + nudge.x, y: side.from.y + nudge.y };
    const to = { x: side.to.x + nudge.x, y: side.to.y + nudge.y };
    vergeSpans.set(
      side.line,
      faceSpansAlong(geometry, from, to).map(({ a, b, face }) => ({ a, b, plane: facePlane(geometry, face) })),
    );
  });

  // The boards, between the outline and the outline moved in by their thickness
  outer.sides.forEach((side, index) => {
    if (!side) return;
    const next = (index + 1) % outer.points.length;
    const board = cutAway([[ring([outer.points[index], outer.points[next], inner.points[next], inner.points[index]])]]);
    if (side.line.speed > 0) {
      const polygons = kept(board);
      if (polygons.length > 0) parts.push({ kind: "fascia", polygons, bottom: level(base - depth), top: level(base) });
      return;
    }
    for (const { a, b, plane } of vergeSpans.get(side.line) ?? []) {
      const polygons = kept(meet(board, across(side.from, side.to, a, b, far)));
      if (polygons.length > 0) parts.push({ kind: "barge", polygons, bottom: raise(plane, -depth), top: plane });
    }
  });
  if (!soffit) return parts;

  // Between the walls' framing and the backs of the boards, less where the roof is cut away: over the top of the walls'
  // cladding, which runs up to its underside, as a weatherboard is thinner at its top than the cladding's depth
  const walls = outlineAt(lines, (line) => line.face - line.c);
  if (walls.points.length < 3) return parts;
  const under = cutAway(minus([[ring(inner.points)]], [[ring(walls.points)]]));
  const lip = soffit.lip.metres;
  const eavesUnderside = eavesSoffitHeight(geometry) ?? base - depth + lip;
  const gaps = gableGaps(geometry);
  let eaves = under;
  // Under the verges, out from the gable walls' framing
  const verges: Polygon[][] = [];
  outer.sides.forEach((side) => {
    if (!side || side.line.speed !== 0) return;
    const { n } = side.line;
    const r = reach(side.line);
    // Between the verge's corners, from one distance in from the outline to another
    const band = (from: number, to: number): Polygon[] => [
      [
        ring([
          { x: side.from.x + n.x * from, y: side.from.y + n.y * from },
          { x: side.to.x + n.x * from, y: side.to.y + n.y * from },
          { x: side.to.x + n.x * to, y: side.to.y + n.y * to },
          { x: side.from.x + n.x * to, y: side.from.y + n.y * to },
        ]),
      ],
    ];
    const strip = band(0, r + cladding);
    verges.push(strip);
    const verge = meet(under, strip);
    eaves = minus(eaves, strip);
    // The ends of the verge where it is cut away, as against a storey above in line with the gable, closed by a board
    // from the barge back to the wall: what is within its thickness of the cut
    const length = Math.hypot(side.to.x - side.from.x, side.to.y - side.from.y);
    const open = cutAway(band(thickness, r + cladding));
    const returns = [1, -1].flatMap((way) => {
      const dx = ((side.to.x - side.from.x) / length) * thickness * way;
      const dy = ((side.to.y - side.from.y) / length) * thickness * way;
      return cuts.flatMap((cut) =>
        meet(open, snapPolygons([cut.map((r) => r.map(([x, y]): [number, number] => [x + dx, y + dy]))])),
      );
    });
    // The step up from the eaves soffit to the verge soffit, in line with the outside of the gable wall's cladding
    const ends = cutAway(
      gaps
        .filter(({ line }) => line === side.line)
        .map(({ wall, from, to }): Polygon => {
          const { at } = frame(wall);
          const corner = (along: number, inwards: number) =>
            movedOnto(side.line, at(along, 0), side.line.face - cladding + inwards);
          const thickness = SOFFIT_THICKNESS_METRES;
          return [ring([corner(from, 0), corner(to, 0), corner(to, thickness), corner(from, thickness)])];
        }),
    );
    for (const { a, b, plane } of vergeSpans.get(side.line) ?? []) {
      const slab = across(side.from, side.to, a, b, far);
      const underside = raise(plane, -depth + lip);
      const polygons = kept(meet(verge, slab));
      if (polygons.length > 0) {
        parts.push({
          kind: "vergeSoffit",
          polygons,
          bottom: underside,
          top: raise(underside, SOFFIT_THICKNESS_METRES),
        });
      }
      const end = kept(meet(returns, slab));
      if (end.length > 0) parts.push({ kind: "barge", polygons: end, bottom: raise(plane, -depth), top: plane });
      const closing = kept(meet(ends, slab));
      if (closing.length > 0) {
        parts.push({
          kind: "soffitEnd",
          polygons: closing,
          // Where the soffit is higher than the lip puts it, from the verge soffit's lowest
          bottom: level(Math.min(eavesUnderside, base - depth + lip)),
          top: raise(underside, SOFFIT_THICKNESS_METRES),
        });
      }
    }
  });
  // Carried back across the rooms under an eave to their walls: those an eaves line on a virtual wall crosses or runs
  // along, as a room built under the eave leaves the soffit there, and the outdoor rooms under the roof, such as
  // verandahs, which it lines. From each room's outline out past its virtual walls to the eaves soffit, less the
  // framing. Not over a room's ceiling, which hides it.
  const outdoor: Polygon[] = [];
  for (const room of soffitRooms(geometry)) {
    const corners = roomPolygon(room);
    if (corners.length < 3) continue;
    outdoor.push([ring(corners)]);
    for (const wall of room.walls) {
      if (!wall.virtual) continue;
      const half = wall.width.metres / 2 + cladding + 0.01;
      // Round the corners where virtual walls meet
      const past = (atEnd: boolean) =>
        room.walls.some((other) => other !== wall && other.virtual && !isFreeEnd(wall, atEnd, [other])) ? half : 0;
      outdoor.push([strip(wall, -half, half, 0, -past(false), frame(wall).length + past(true))]);
    }
  }
  if (outdoor.length > 0) {
    const framing = framingOutline(roof.level.walls);
    let across = meet(
      safely(() => union(outdoor[0], ...outdoor.slice(1))),
      [[ring(inner.points)]],
    );
    if (framing) across = minus(across, snapPolygons(framing));
    for (const verge of verges) across = minus(across, verge);
    across = cutAway(across);
    if (across.length > 0) eaves = eaves.length > 0 ? safely(() => union(eaves, across)) : across;
  }
  // And under the gables' cladding where it carries on with no wall under it
  const underGaps = cutAway(
    gaps.map(({ line, wall, from, to }): Polygon => {
      const { at } = frame(wall);
      const corner = (along: number, inwards: number) => movedOnto(line, at(along, 0), line.face - cladding + inwards);
      return [ring([corner(from, 0), corner(to, 0), corner(to, cladding), corner(from, cladding)])];
    }),
  );
  const polygons = [...kept(eaves), ...kept(underGaps)];
  if (polygons.length > 0) {
    parts.push({
      kind: "eavesSoffit",
      polygons,
      bottom: level(eavesUnderside),
      top: level(eavesUnderside + SOFFIT_THICKNESS_METRES),
    });
  }
  return parts;
};

/**
 * The height of the eaves soffit's underside above the roof's level's floor, which the cladding of the walls under the
 * eaves runs up to, or undefined if the roof has no soffit.
 */
export const eavesSoffitHeight = (geometry: RoofGeometry): number | undefined => geometry.soffitHeight;

/**
 * The indoor rooms that roofs' eaves soffits are carried across (`soffitRooms`), with the height of the soffit's
 * underside above their level's floor, which their linings run up to and their space reaches.
 */
export const indoorSoffitHeights = (geometries: readonly RoofGeometry[]): Map<Room, number> => {
  const heights = new Map<Room, number>();
  for (const geometry of geometries) {
    const height = eavesSoffitHeight(geometry);
    if (height === undefined) continue;
    for (const room of soffitRooms(geometry)) if (!room.outdoor) heights.set(room, height);
  }
  return heights;
};

/** An eaves soffit carried across an indoor room: its underside's height above the level's floor, and its plan. */
export type IndoorSoffit = { height: number; polygons: Polygon[] };

/**
 * The indoor rooms that roofs' eaves soffits are carried across (`soffitRooms`), with the soffit over them, which
 * stands in for their ceiling for cornices.
 */
export const indoorSoffits = (geometries: readonly RoofGeometry[]): Map<Room, IndoorSoffit> => {
  const soffits = new Map<Room, IndoorSoffit>();
  for (const geometry of geometries) {
    const height = eavesSoffitHeight(geometry);
    const rooms = soffitRooms(geometry).filter((room) => !room.outdoor);
    if (height === undefined || rooms.length === 0) continue;
    const polygons = roofEdgeFinishes(geometry)
      .filter((part) => part.kind === "eavesSoffit")
      .flatMap((part) => part.polygons);
    for (const room of rooms) soffits.set(room, { height, polygons });
  }
  return soffits;
};

/**
 * How far below the roof's plane the verge soffit's underside is, which the cladding of a gable wall runs up to, or
 * undefined if the roof has no soffit.
 */
export const vergeSoffitDrop = (geometry: RoofGeometry): number | undefined => {
  const soffit = geometry.roof.soffit();
  if (!soffit) return undefined;
  return geometry.roof.fascia().depth.metres - soffit.lip.metres;
};

/**
 * A roof's flashings: along every line where it is cut away by a wall rising through it, an upstand up the wall's
 * framing face and a cover lying on the roofing, clear of its crests, in the roofing's colour. None without roofing.
 */
export const roofFlashings = (geometry: RoofGeometry): RoofFinishPart[] => {
  const roofing = geometry.roof.roofing();
  if (!roofing) return [];
  const parts: RoofFinishPart[] = [];
  const outline = geometry.outline;
  const cladding = geometry.roof.claddingDepth().metres;
  const standing: Polygon[] = [
    [ring(outlineAt(geometry.outlineLines, (line) => line.face - cladding - line.c).points)],
  ];
  for (const cut of geometry.wallCuts) {
    const others = geometry.cuts.filter((other) => other !== cut);
    const sign = signedArea(cut) > 0 ? 1 : -1;
    const inside = (point: Vec) =>
      pointInPolygon(point, outline) && !others.some((other) => pointInPolygon(point, other));
    cut.forEach((start, corner) => {
      const end = cut[(corner + 1) % cut.length];
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      if (length < 1e-9) return;
      // Away from the cut, onto the roof
      const out = { x: (sign * (end.y - start.y)) / length, y: (sign * -(end.x - start.x)) / length };
      for (const [p, q] of segmentParts(start, end, [outline, ...others], inside)) {
        const from = { x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p };
        const to = { x: start.x + (end.x - start.x) * q, y: start.y + (end.y - start.y) * q };
        const nudged = (point: Vec) => ({ x: point.x + out.x * 1e-4, y: point.y + out.y * 1e-4 });
        const partLength = Math.hypot(to.x - from.x, to.y - from.y);
        for (const { a, b, face } of faceSpansAlong(geometry, nudged(from), nudged(to))) {
          const at = (along: number) => ({
            x: from.x + ((to.x - from.x) * along) / partLength,
            y: from.y + ((to.y - from.y) * along) / partLength,
          });
          const pa = at(a);
          const pb = at(b);
          const offset = (point: Vec, distance: number) => ({
            x: point.x + out.x * distance,
            y: point.y + out.y * distance,
          });
          const onRoof = raise(facePlane(geometry, face), crestHeight(roofing, face));
          const faceArea: Polygon[] = face.whole.map((piece) => [ring(piece)]);
          const cover = kept(
            meet(
              [[ring([pa, pb, offset(pb, FLASHING_COVER_METRES), offset(pa, FLASHING_COVER_METRES)])]],
              faceArea.length > 1 ? safely(() => union(faceArea[0], ...faceArea.slice(1))) : faceArea,
            ),
          );
          if (cover.length > 0) {
            parts.push({
              kind: "flashing",
              polygons: cover,
              bottom: onRoof,
              top: raise(onRoof, FLASHING_THICKNESS_METRES),
            });
          }
          // Only where there is a wall for it to stand against, not out across a verge
          const upstand = kept(
            meet(
              [
                [
                  ring([
                    offset(pa, -UPSTAND_SET_IN_METRES),
                    offset(pb, -UPSTAND_SET_IN_METRES),
                    offset(pb, FLASHING_THICKNESS_METRES),
                    offset(pa, FLASHING_THICKNESS_METRES),
                  ]),
                ],
              ],
              standing,
            ),
          );
          if (upstand.length > 0) {
            parts.push({
              kind: "flashing",
              polygons: upstand,
              bottom: onRoof,
              top: raise(onRoof, FLASHING_UPSTAND_METRES),
            });
          }
        }
      }
    });
  }
  return parts;
};

/**
 * A roof's ridge and hip flashings: along every line where two planes fall away from each other, a cap folded over the
 * line, in the roofing's colour. Each plane's side of it lies on the crests of the corrugations, with its edges turned
 * down into them, and the sides along a plane's ridges and hips are one part, so that they don't overlap where they
 * meet. It laps over the flashings of walls that rise through the roof. None without roofing.
 */
export const roofRidgeFlashings = (geometry: RoofGeometry): RoofFinishPart[] => {
  const roofing = geometry.roof.roofing();
  if (roofing?.type !== "profiledMetal") return [];
  const strips = new Map<RoofFace, Polygon[]>();
  const meets = (point: Vec, line: RoofLine) =>
    [line.from, line.to].some((end) => Math.hypot(end.x - point.x, end.y - point.y) < 1e-5);
  for (const line of geometry.lines) {
    const { from, to } = line;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length < 1e-6) continue;
    const d = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const sides = [1, -1].flatMap((sign) => {
      const out = { x: -d.y * sign, y: d.x * sign };
      const probe = { x: middle.x + out.x * 1e-3, y: middle.y + out.y * 1e-3 };
      const face = geometry.faces.find(({ whole }) => whole.some((piece) => pointInPolygon(probe, piece)));
      return face ? [{ out, face, rise: (face.n.x * out.x + face.n.y * out.y) / face.speed }] : [];
    });
    // Not in a valley, nor where there's a plane on only one side
    if (sides.length < 2 || sides[0].rise + sides[1].rise > -1e-6) continue;
    const steepening = Math.hypot(length, line.toHeight - line.fromHeight) / length;
    for (const { out, face } of sides) {
      // The cover in plan, as it is measured on the slope, square to the line
      const width = (RIDGE_FLASHING_COVER_METRES * steepening * face.speed) / Math.hypot(face.speed, 1);
      // On past an end at a verge or a wall, which may be at an angle to the line, to be cut off there
      const past = (end: Vec) =>
        geometry.lines.some((other) => other !== line && meets(end, other)) ? 0 : width * RIDGE_FLASHING_PAST;
      const at = (along: number, outwards: number) => ({
        x: from.x + d.x * along + out.x * outwards,
        y: from.y + d.y * along + out.y * outwards,
      });
      const [start, end] = [-past(from), length + past(to)];
      // From a little over the line, to be cut back to it by the plane's own edge, as clipping can fail on edges that
      // nearly match
      const strip: Polygon = [ring([at(start, -0.01), at(end, -0.01), at(end, width), at(start, width)])];
      strips.set(face, [...(strips.get(face) ?? []), strip]);
    }
  }
  // As high over every plane as over the steepest, whose crests are highest, so that the sides meet at the fold
  const height =
    Math.max(0, ...[...strips.keys()].map((face) => crestHeight(roofing, face))) + 2 * FLASHING_THICKNESS_METRES;
  // The crests stand square to the slope, so at the eaves they lean out past the sheet's edge in plan
  const lean = Math.max(0, ...[...strips.keys()].map(({ speed }) => roofing.depth.metres / Math.hypot(speed, 1)));
  const pastEaves = roofingPastEaves(geometry) + lean + RIDGE_FLASHING_LAP_METRES;
  return [...strips].flatMap(([face, [first, ...rest]]): RoofFinishPart[] => {
    const [piece, ...pieces] = piecesPastEaves(geometry, face, pastEaves).map((points): Polygon => [ring(points)]);
    const polygons = kept(
      meet(
        safely(() => union(first, ...rest)),
        safely(() => union(piece, ...pieces)),
      ),
    );
    const plane = facePlane(geometry, face);
    return polygons.length > 0 ? [{ kind: "ridgeFlashing", polygons, bottom: plane, top: raise(plane, height) }] : [];
  });
};

// How thick the caps on polycarbonate roofing's glazing bars are, over the sheet
const GLAZING_BAR_CAP_METRES = 0.006;

/**
 * Polycarbonate roofing: on each plane, a flat sheet over its roofed pieces (`roofingPieces`), and glazing bars down the
 * slope under it, as wide as set, at no more than their centres apart, evenly across the plane from edge to edge, so that
 * there is one along each side, each with a cap over the sheet. Thicknesses are square to the slope. Empty for other
 * roofing.
 */
export const roofPolycarbonate = (geometry: RoofGeometry): RoofFinishPart[] => {
  const roofing = geometry.roof.roofing();
  if (roofing?.type !== "polycarbonate") return [];
  const { bars } = roofing;
  const width = bars.width.metres;
  return geometry.faces.flatMap((face): RoofFinishPart[] => {
    const plane = facePlane(geometry, face);
    // Vertical heights of thicknesses square to the plane
    const vertical = (thickness: number) => (thickness * Math.hypot(face.speed, 1)) / face.speed;
    const sheetTop = raise(plane, vertical(roofing.thickness.metres));
    const roofed = roofingPieces(geometry, face).map((piece): Polygon => [ring(piece)]);
    const sheet = roofed.length > 1 ? safely(() => union(roofed[0], ...roofed.slice(1))) : roofed;
    const parts: RoofFinishPart[] = [];
    if (sheet.length > 0) parts.push({ kind: "polycarbonate", polygons: sheet, bottom: plane, top: sheetTop });
    // Across the slope, along the eaves, and up it
    const across = { x: face.n.y, y: -face.n.x };
    const us = face.pieces.flatMap((piece) => piece.map((point) => point.x * across.x + point.y * across.y));
    const vs = face.pieces.flatMap((piece) => piece.map((point) => point.x * face.n.x + point.y * face.n.y));
    const [low, high] = [Math.min(...us), Math.max(...us)];
    const [bottom, top] = [Math.min(...vs) - 1, Math.max(...vs) + 1];
    if (high - low < width) return parts;
    const count = Math.max(1, Math.ceil((high - low - width) / bars.centreSpacing.metres));
    const at = (u: number, v: number) => ({ x: across.x * u + face.n.x * v, y: across.y * u + face.n.y * v });
    const area: Polygon[] = face.pieces.map((piece) => [ring(piece)]);
    const strips = Array.from({ length: count + 1 }, (_, index) => {
      const centre = low + width / 2 + ((high - low - width) * index) / count;
      const [a, b] = [centre - width / 2, centre + width / 2];
      return kept(meet([[ring([at(a, bottom), at(b, bottom), at(b, top), at(a, top)])]], area));
    }).filter((strip) => strip.length > 0);
    for (const strip of strips) {
      parts.push({
        kind: "glazingBar",
        polygons: strip,
        bottom: raise(plane, -vertical(bars.depth.metres)),
        top: plane,
      });
      parts.push({
        kind: "glazingBar",
        polygons: strip,
        bottom: sheetTop,
        top: raise(sheetTop, vertical(GLAZING_BAR_CAP_METRES)),
      });
    }
    return parts;
  });
};
