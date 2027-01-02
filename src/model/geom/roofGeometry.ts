import { difference, union, type Polygon, type Ring } from "polygon-clipping";
import type { Roof, RoofEdge } from "../Roof";
import type { Level } from "../Level";
import type { Wall } from "../Wall";
import { pointInPolygon, wallsPolygon } from "./roomPolygon";
import { frame } from "./wallLinings";
import { straightSkeleton, type SkeletonLine, type Vec } from "./roofSkeleton";

/**
 * A roof's planes, worked out from its edges. Heights are in metres above the level's floor; plan positions in metres.
 * Each sloped edge's plane rises at the edge's pitch from its eaves, the overhang past the outside face of the
 * cladding, where it is at the height of the next level's floor, as the joists carry on out level to the fascia. A
 * gable edge's plane is vertical, at the verge. The planes are found by a straight skeleton (`straightSkeleton`), and the
 * roof is cut away inside the walls that carry the roofs of higher levels, which rise through it.
 */

/** One plane of a roof: where it is, in plan, as convex pieces, and how it rises. */
export type RoofFace = {
  /** The edges whose plane this is: several, where edges lie on one line. */
  edges: RoofEdge[];
  /** The plane: height above the level's floor is `base + (n·p - c) / speed`. */
  n: Vec;
  c: number;
  speed: number;
  pieces: Vec[][];
  /** The plane's pieces before the roof is cut away by the walls of higher roofs. */
  whole: Vec[][];
};

/**
 * One line of a roof's outline, as the roof takes it: its edges (several where they lie on one line), the inward normal
 * `n`, with the eaves or verge where `n·p = c` and the outside face of its wall's framing where `n·p = face`, and the
 * speed its plane rises at, 0 for a gable.
 */
export type RoofOutlineLine = { edges: RoofEdge[]; n: Vec; c: number; face: number; speed: number; joint: Vec };

export type RoofLineKind = "hip" | "valley" | "ridge";
/** A line where planes meet, with heights above the level's floor. */
export type RoofLine = { kind: RoofLineKind; from: Vec; to: Vec; fromHeight: number; toHeight: number };

export type RoofGeometry = {
  roof: Roof;
  /**
   * The height above the level's floor from which the planes rise at the walls' outside faces: its plates and the joists
   * on them.
   */
  base: number;
  /** The height of the eaves soffit's underside above the level's floor, or undefined without one. */
  soffitHeight?: number;
  faces: RoofFace[];
  /** The edges that are gables, with those in line with a longer gable. */
  gables: RoofEdge[];
  lines: RoofLine[];
  /** The eaves and verges, in plan. */
  outline: Vec[];
  /** Where the roof is cut away: inside the walls of higher roofs, and under other roofs' eaves (`roofCuts`). */
  cuts: Vec[][];
  /** The cuts inside the walls of higher roofs, which rise through the roof, and are flashed. */
  wallCuts: Vec[][];
  /** The lines of the outline, in order round it. */
  outlineLines: RoofOutlineLine[];
};

/** The height above the level's floor of a face's plane at a point. */
export const faceHeight = (geometry: RoofGeometry, face: RoofFace, point: Vec) =>
  geometry.base + (face.n.x * point.x + face.n.y * point.y - face.c) / face.speed;

const snap = (value: number) => Math.round(value * 1e6) / 1e6;
const toRing = (points: readonly Vec[]): Ring => {
  const ring = points.map(({ x, y }): [number, number] => [snap(x), snap(y)]);
  return [...ring, ring[0]];
};
const fromRing = (ring: Ring): Vec[] => ring.slice(0, -1).map(([x, y]) => ({ x, y }));
const area = (points: readonly Vec[]) =>
  points.reduce(
    (sum, p, i) => sum + p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y,
    0,
  ) / 2;

type EdgeLine = {
  edges: RoofEdge[];
  /** The longest of the edges, which gives the line its type, pitch and overhang. */
  main: RoofEdge;
  n: Vec;
  c: number;
  speed: number;
  joint: Vec;
  /** Where the wall's outside framing face is, n·x = face. */
  face: number;
  /** How long the wall's part of the outline is, from corner to corner. */
  length: number;
};

/** The corners of a roof's walls round its outline, where each meets the next, as the roof takes them. */
export const roofWallCorners = (roof: Roof): Vec[] => edgeCorners(roof.edges);

const edgeCorners = (edges: readonly RoofEdge[]): Vec[] => {
  const walls = edges.map((edge) => edge.wall);
  return walls.flatMap((wall, index) => corner(wall, walls[(index + 1) % walls.length]) ?? []);
};

/** For each edge, its wall's outside framing face and the line the roof starts from, or undefined for no outline. */
const edgeLines = (roof: Roof): EdgeLine[] | undefined => {
  // A plan can list them either way round, but the skeleton takes them with the inside on their left
  const edges = area(roofWallCorners(roof)) < 0 ? [...roof.edges].reverse() : roof.edges;
  const corners = edgeCorners(edges);
  if (corners.length !== edges.length || corners.length < 3) return undefined;
  const cladding = roof.claddingDepth().metres;
  const lines = edges.map((edge, index): EdgeLine => {
    // Wall `index` runs from the corner before it to its own
    const from = corners[(index - 1 + corners.length) % corners.length];
    const to = corners[index];
    // Along the wall, the way the outline goes, so that walls in line give parallel lines
    let dx = edge.wall.to.x.metres - edge.wall.from.x.metres;
    let dy = edge.wall.to.y.metres - edge.wall.from.y.metres;
    if (dx * (to.x - from.x) + dy * (to.y - from.y) < 0) {
      dx = -dx;
      dy = -dy;
    }
    const length = Math.hypot(dx, dy);
    const n = { x: -dy / length, y: dx / length };
    const face = n.x * edge.wall.from.x.metres + n.y * edge.wall.from.y.metres - edge.wall.width.metres / 2;
    const reach = cladding + roof.overhang(edge).metres;
    const common = {
      edges: [edge],
      main: edge,
      n,
      joint: from,
      face,
      length: Math.hypot(to.x - from.x, to.y - from.y),
    };
    // At the eaves or verge to start with
    const speed = edge.type === "gable" ? 0 : 1 / Math.tan((roof.pitch(edge) * Math.PI) / 180);
    return { ...common, c: face - reach, speed };
  });
  // Neighbouring edges in line, as where a wall carries on as a virtual wall, are one edge, of the type, pitch and
  // overhang of the longest of them
  const groups: EdgeLine[][] = [];
  for (const line of lines) {
    const last = groups.at(-1);
    if (last && inLine(last[0], line)) last.push(line);
    else groups.push([line]);
  }
  if (groups.length > 1 && inLine(groups[0][0], groups.at(-1)![0])) groups[0].unshift(...groups.pop()!);
  const joined = groups.map((group): EdgeLine => {
    const longest = group.reduce((best, line) => (line.length > best.length ? line : best));
    return { ...longest, edges: group.flatMap((line) => line.edges), joint: group[0].joint };
  });
  return joined.length >= 3 ? joined : undefined;
};

// How far apart, in metres, walls' ends or lines can be and still meet, as for enclosed spaces, as plans drawn by hand
// can miss by a few millimetres
const MEET_METRES = 0.0105;

/**
 * Where a wall meets the next round an outline: as for a room, or where they are parallel, with ends that nearly meet,
 * between those ends.
 */
const corner = (wall: Wall, next: Wall): Vec | undefined => {
  const [meeting] = wallsPolygon([wall, next]);
  if (meeting) return meeting;
  const ends = (item: Wall) => [item.from, item.to].map((point) => ({ x: point.x.metres, y: point.y.metres }));
  const pairs = ends(wall).flatMap((a) => ends(next).map((b) => ({ a, b, gap: Math.hypot(a.x - b.x, a.y - b.y) })));
  const nearest = pairs.reduce((best, pair) => (pair.gap < best.gap ? pair : best));
  if (nearest.gap > MEET_METRES) return undefined;
  return { x: (nearest.a.x + nearest.b.x) / 2, y: (nearest.a.y + nearest.b.y) / 2 };
};

const inLine = (a: EdgeLine, b: EdgeLine) =>
  a.n.x * b.n.x + a.n.y * b.n.y > 1 - 1e-9 && Math.abs(a.face - b.face) < MEET_METRES;

const meet = (a: { n: Vec; c: number }, b: { n: Vec; c: number }): Vec | undefined => {
  const determinant = a.n.x * b.n.y - a.n.y * b.n.x;
  if (Math.abs(determinant) < 1e-12) return undefined;
  return { x: (a.c * b.n.y - a.n.y * b.c) / determinant, y: (a.n.x * b.c - a.c * b.n.x) / determinant };
};

/** The polygon where lines, in order, meet their neighbours. */
export const polygonOf = (lines: readonly { n: Vec; c: number; joint: Vec }[]) =>
  lines.flatMap((line, index) => {
    const previous = lines[(index - 1 + lines.length) % lines.length];
    const met = meet(previous, line);
    if (met) return [met];
    // Parallel lines step from one to the other across their joint
    const onto = ({ n, c }: { n: Vec; c: number }) => {
      const offset = c - (n.x * line.joint.x + n.y * line.joint.y);
      return { x: line.joint.x + n.x * offset, y: line.joint.y + n.y * offset };
    };
    return [onto(previous), onto(line)];
  });

/** A side of a space inside a roof, as an attic: the edges along it, the longest first taken as `main`, and its ends. */
export type RoofEdgeSide = { edges: RoofEdge[]; main: RoofEdge; from: Vec; to: Vec };

/**
 * The sides of the space inside a roof, as the levels above see it: along the eaves at sloped edges, and along the middle
 * of the wall at gables, as the space under a verge is outside. `ownWall` gives the wall that a gable has of its own over
 * the one below, whose middle it's along instead. Empty for a roof whose edges don't make an outline.
 */
export const roofEdgeSides = (roof: Roof, ownWall: (edge: RoofEdge) => Wall | undefined): RoofEdgeSide[] => {
  const lines = edgeLines(roof)?.map((line) => {
    if (line.speed !== 0) return line;
    const own = ownWall(line.main);
    const middle = own && {
      x: (own.from.x.metres + own.to.x.metres) / 2,
      y: (own.from.y.metres + own.to.y.metres) / 2,
    };
    const c = middle ? line.n.x * middle.x + line.n.y * middle.y : line.face + line.main.wall.width.metres / 2;
    return { ...line, c };
  });
  return (lines ?? []).map((line, index) => {
    const previous = lines!.at(index - 1)!;
    const next = lines![(index + 1) % lines!.length];
    // Where it meets its neighbours, or steps across to a parallel one at their joint, as in `polygonOf`
    const onto = ({ x, y }: Vec): Vec => {
      const offset = line.c - (line.n.x * x + line.n.y * y);
      return { x: x + line.n.x * offset, y: y + line.n.y * offset };
    };
    const from = meet(previous, line) ?? onto(line.joint);
    return { edges: line.edges, main: line.main, from, to: meet(line, next) ?? onto(next.joint) };
  });
};

/** The outline of a roof's walls' outside framing faces. */
const facePolygon = (lines: readonly EdgeLine[]) =>
  polygonOf(lines.map((line) => ({ n: line.n, c: line.face, joint: line.joint })));

// How far in from the edge of a roof's walls a wall of a higher roof can stand and still be taken as at the edge, as in
// line with the wall below, so that the cut carries out through the overhang beside it
const EDGE_METRES = 0.05;

/** How far a point is from the nearest side of a polygon. */
const distanceToOutline = (point: Vec, polygon: readonly Vec[]) =>
  Math.min(
    ...polygon.map((a, index) => {
      const b = polygon[(index + 1) % polygon.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
      return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
    }),
  );

/**
 * Where a roof is cut away: inside the outside faces of the walls of higher roofs, which rise through it. Where those
 * walls stand at the edge of this roof's walls, as an upper storey's wall in line with a gable below, the cut carries
 * on out through the overhang beside them, so that the verge or eaves stop against them too.
 */
const cutsFor = (roof: Roof, lines: readonly EdgeLine[]): Vec[][] => {
  const footprint = facePolygon(lines);
  const reach = roof.claddingDepth().metres + Math.max(...roof.edges.map((edge) => roof.overhang(edge).metres)) + 0.05;
  return (roof.building?.roofs ?? [])
    .filter((other) => other !== roof && other.level.number > roof.level.number)
    .flatMap((other) => {
      const otherLines = edgeLines(other);
      if (!otherLines) return [];
      const polygon = facePolygon(otherLines);
      if (polygon.length < 3) return [];
      // Each side of the walls that stands at the edge of this roof's walls carried straight out by the overhang,
      // beyond them; a side further in, under the roof, isn't, however wide the eaves in front of it
      const sign = area(polygon) > 0 ? 1 : -1;
      const atEdge = (a: Vec, b: Vec) =>
        [a, b, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }].every(
          (point) => distanceToOutline(point, footprint) < EDGE_METRES || !pointInPolygon(point, footprint),
        );
      const bands = (distance: number) =>
        polygon.flatMap((a, index): Polygon[] => {
          const b = polygon[(index + 1) % polygon.length];
          if (!atEdge(a, b)) return [];
          const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          const out = { x: (sign * (b.y - a.y)) / length, y: (sign * -(b.x - a.x)) / length };
          return [
            [
              toRing([
                a,
                b,
                { x: b.x + out.x * distance, y: b.y + out.y * distance },
                { x: a.x + out.x * distance, y: a.y + out.y * distance },
              ]),
            ],
          ];
        });
      const [first, ...rest] = bands(reach);
      if (!first) return [polygon];
      try {
        // The walls' faces can be a little in from this roof's walls', as with thinner framing, and the cut carries on
        // across the gap: a sliver of roof left there would be flashed inside the storey above
        const beyond = [...difference(union(first, ...rest), [toRing(footprint)]), ...bands(EDGE_METRES)];
        const kept = union([toRing(polygon)], ...beyond);
        return kept.map((part) => fromRing(part[0]));
      } catch {
        return [polygon];
      }
    });
};

/** The parts of a segment inside a polygon set by `inside`, as fractions along it. */
export const segmentParts = (from: Vec, to: Vec, polygons: readonly Vec[][], inside: (point: Vec) => boolean) => {
  const cuts = [0, 1];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  for (const polygon of polygons) {
    polygon.forEach((a, index) => {
      const b = polygon[(index + 1) % polygon.length];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const determinant = dx * ey - dy * ex;
      if (Math.abs(determinant) < 1e-15) return;
      const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / determinant;
      const u = ((a.x - from.x) * dy - (a.y - from.y) * dx) / determinant;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    });
  }
  cuts.sort((a, b) => a - b);
  const parts: [number, number][] = [];
  for (let index = 0; index < cuts.length - 1; index++) {
    const [a, b] = [cuts[index], cuts[index + 1]];
    if (b - a < 1e-9) continue;
    const middle = { x: from.x + dx * ((a + b) / 2), y: from.y + dy * ((a + b) / 2) };
    if (!inside(middle)) continue;
    const last = parts.at(-1);
    if (last && Math.abs(last[1] - a) < 1e-12) last[1] = b;
    else parts.push([a, b]);
  }
  return parts;
};

/** The height of a level's floor above another's, in metres, as levels are stacked by their heights. */
const levelRise = (from: Level, to: Level) => {
  const levels = from.building?.levels ?? [from, to];
  const between = (level: Level) =>
    level.number >= Math.min(from.number, to.number) && level.number < Math.max(from.number, to.number);
  const rise = levels.filter(between).reduce((sum, level) => sum + level.height.metres, 0);
  return to.number >= from.number ? rise : -rise;
};

/** Where another roof's eaves pass over a roof's outline: the other roof, its fascia's top and bottom above this roof's level's floor, and points along its sloped eaves lines over the outline. */
export type EavesMeeting = { other: Roof; fasciaTop: number; fasciaBottom: number; points: Vec[] };

/**
 * For each other roof of the building, the points of its sloped eaves lines over a roof's outline, where the roof
 * would run into its fascia: the ends and middle of each stretch over the outline.
 */
export const eavesMeetings = (roof: Roof, outline: Vec[]): EavesMeeting[] =>
  (roof.building?.roofs ?? []).flatMap((other) => {
    if (other === roof) return [];
    const otherLines = edgeLines(other);
    if (!otherLines) return [];
    // The top and bottom of the other's fascia, above this roof's level's floor
    const fasciaTop = levelRise(roof.level, other.level) + other.effectiveEavesHeight.metres;
    const fasciaBottom = fasciaTop - other.fascia().depth.metres;
    const inside = (point: Vec) => pointInPolygon(point, outline);
    // Each line's side of the outline, between where it meets its neighbours, or steps across to a parallel one at its
    // joint, as in `polygonOf`
    const onto = (line: EdgeLine, joint: Vec) => {
      const offset = line.c - (line.n.x * joint.x + line.n.y * joint.y);
      return { x: joint.x + line.n.x * offset, y: joint.y + line.n.y * offset };
    };
    const count = otherLines.length;
    const points = otherLines.flatMap((line, index) => {
      if (line.speed === 0) return [];
      const previous = otherLines[(index - 1 + count) % count];
      const next = otherLines[(index + 1) % count];
      const start = meet(previous, line) ?? onto(line, line.joint);
      const end = meet(line, next) ?? onto(line, next.joint);
      return segmentParts(start, end, [outline], inside).flatMap(([a, b]) =>
        [a, (a + b) / 2, b].map((t) => ({ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t })),
      );
    });
    return points.length > 0 ? [{ other, fasciaTop, fasciaBottom, points }] : [];
  });

/**
 * The outlines of the other roofs of the building whose eaves a roof would run into: where, at their eaves lines, over
 * it, it is between the bottom and the top of their fascias. It is cut away under them, so that it stops at their
 * fascias, under their gutters, as a lean-to does under the eaves of the house. A roof that passes below another's
 * eaves, as a skirt roof does under an upper storey's, isn't, nor one that passes over them.
 */
const roofCutsFor = (roof: Roof, outline: Vec[], height: (point: Vec) => number | undefined): Vec[][] =>
  eavesMeetings(roof, outline).flatMap(({ other, fasciaTop, fasciaBottom, points }) => {
    const runsInto = points.some((point) => {
      const here = height(point);
      return here !== undefined && here > fasciaBottom + 1e-3 && here < fasciaTop + 1e-3;
    });
    if (!runsInto) return [];
    const otherLines = edgeLines(other);
    const otherOutline = otherLines ? polygonOf(otherLines) : [];
    return otherOutline.length < 3 ? [] : [otherOutline];
  });

/** A roof's planes and lines, or undefined if its edges don't make an outline or none of them slopes. */
export const roofGeometry = (roof: Roof): RoofGeometry | undefined => {
  const lines = edgeLines(roof);
  if (!lines) return undefined;
  const sloped = lines.filter((line) => line.speed > 0);
  if (sloped.length === 0) return undefined;
  const skeletonLines: SkeletonLine[] = lines.map(({ n, c, speed, joint }) => ({ n, c, speed, joint }));
  const skeleton = straightSkeleton(skeletonLines, 0);
  // Where each edge's eaves or verge are
  const outline = polygonOf(lines);
  if (outline.length < 3) return undefined;
  // At the eaves, on the joists that carry the level above, which carry on out past the walls: so the next level's
  // floor, unless the roof sets its own eaves height
  const base = roof.effectiveEavesHeight.metres;
  // The planes' height at a point, before any cuts, nudged in a little so that a point on the outline is found
  const wholeHeight = (point: Vec) => {
    for (const quad of skeleton.quads) {
      // The skeleton adds edges of its own, after the roof's, where walls in line step from one face to another
      const line = lines.at(quad.edge);
      if (!line || line.speed === 0) continue;
      if (!pointInPolygon(point, quad.points) && distanceToOutline(point, quad.points) > 1e-6) continue;
      return base + (line.n.x * point.x + line.n.y * point.y - line.c) / line.speed;
    }
    return undefined;
  };
  const wallCuts = cutsFor(roof, lines);
  const cuts = [...wallCuts, ...roofCutsFor(roof, outline, wholeHeight)];
  const keep = (points: Vec[]): Vec[][] => {
    let polygons: Polygon[] = [[toRing(points)]];
    try {
      if (cuts.length > 0) polygons = difference(polygons as Polygon[], ...cuts.map((cut) => [toRing(cut)]));
    } catch {
      // Clipping can fail on nearly touching edges; the piece is kept whole then
    }
    return polygons.flatMap((polygon) => (polygon.length === 1 ? [fromRing(polygon[0])] : polygon.map(fromRing)));
  };
  const faces: RoofFace[] = [];
  lines.forEach((line, index) => {
    if (line.speed === 0) return;
    const pieces = skeleton.quads
      .filter((quad) => quad.edge === index)
      .flatMap((quad) => keep(quad.points))
      .filter((piece) => Math.abs(area(piece)) > 1e-9);
    const whole = skeleton.quads.filter((quad) => quad.edge === index).map((quad) => quad.points);
    if (pieces.length > 0) faces.push({ edges: line.edges, n: line.n, c: line.c, speed: line.speed, pieces, whole });
  });
  const inside = (point: Vec) => !cuts.some((cut) => pointInPolygon(point, cut));
  const roofLines: RoofLine[] = [];
  const addLine = (kind: RoofLineKind, from: Vec, to: Vec, fromTime: number, toTime: number) => {
    for (const [a, b] of segmentParts(from, to, [outline, ...cuts], inside)) {
      const at = (t: number) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
      roofLines.push({
        kind,
        from: at(a),
        to: at(b),
        fromHeight: base + fromTime + (toTime - fromTime) * a,
        toHeight: base + fromTime + (toTime - fromTime) * b,
      });
    }
  };
  for (const path of skeleton.paths) {
    if (path.verge || Math.hypot(path.to.x - path.from.x, path.to.y - path.from.y) < 1e-9) continue;
    addLine(path.reflex ? "valley" : "hip", path.from, path.to, path.fromTime, path.toTime);
  }
  for (const ridge of skeleton.ridges) addLine("ridge", ridge.from, ridge.to, ridge.time, ridge.time);
  const gables = lines.filter((line) => line.speed === 0).flatMap((line) => line.edges);
  const outlineLines = lines.map(({ edges, n, c, face, speed, joint }) => ({ edges, n, c, face, speed, joint }));
  return {
    roof,
    base,
    soffitHeight: roof.soffitHeight?.metres,
    faces,
    gables,
    lines: roofLines,
    outline,
    cuts,
    wallCuts,
    outlineLines,
  };
};

/**
 * The roof's height above the level's floor along a wall's line, from its start, as stretches of points [along,
 * height], where the roof is over it; nothing where it is cut away or not over the wall. The line carries on `past`
 * metres beyond each end of the wall.
 */
export const roofProfileAlong = (geometry: RoofGeometry, wall: Wall, past = 0): [number, number][][] => {
  const { length: wallLength, direction } = frame(wall);
  const from = { x: wall.from.x.metres - direction.x * past, y: wall.from.y.metres - direction.y * past };
  const to = { x: wall.to.x.metres + direction.x * past, y: wall.to.y.metres + direction.y * past };
  const length = wallLength + 2 * past;
  const spans: { a: number; b: number; ha: number; hb: number }[] = [];
  for (const face of geometry.faces) {
    for (const piece of face.pieces) {
      for (const [a, b] of segmentParts(from, to, [piece], (point) => pointInPolygon(point, piece))) {
        const at = (t: number) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
        spans.push({
          a: a * length - past,
          b: b * length - past,
          ha: faceHeight(geometry, face, at(a)),
          hb: faceHeight(geometry, face, at(b)),
        });
      }
    }
  }
  spans.sort((p, q) => p.a - q.a);
  const stretches: [number, number][][] = [];
  for (const span of spans) {
    const last = stretches.at(-1);
    const end = last?.at(-1);
    if (last && end && Math.abs(end[0] - span.a) < 1e-6) {
      if (Math.abs(end[1] - span.ha) > 1e-6) last.push([span.a, span.ha]);
      last.push([span.b, span.hb]);
    } else {
      stretches.push([
        [span.a, span.ha],
        [span.b, span.hb],
      ]);
    }
  }
  return stretches;
};
