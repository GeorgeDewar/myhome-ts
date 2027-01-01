import { difference, intersection, type Polygon, type Ring } from "polygon-clipping";
import type { Roof, RoofFraming, RoofTrusses } from "../Roof";
import { eavesSoffitHeight, faceSpansAlong, facePlane, outlineAt, SOFFIT_THICKNESS_METRES } from "./roofFinishes";
import type { Linear } from "./roofFinishes";
import { faceHeight, type RoofFace, type RoofGeometry, type RoofOutlineLine } from "./roofGeometry";
import type { Vec } from "./roofSkeleton";

/**
 * The trusses and purlins that hold a roof up, worked out from its planes, which they hang under (docs/roofs.md, Phase
 * 4). At each truss's position the roof is cut across, and the truss is shaped to fit the cut: a full truss under a
 * ridge, one with a flat top under a hip end's plane, or half of one against the wall of the storey above.
 *
 * Heights are in metres above the roof's level's floor, and plan positions in metres.
 */

/**
 * One timber of a truss: a shape in the upright plane through `origin` along `along`, as points [distance along,
 * height], in order round it and convex, half its thickness to each side of the plane.
 */
export type TrussMember = {
  kind: "topChord" | "bottomChord" | "web";
  origin: Vec;
  along: Vec;
  polygon: [number, number][];
  thickness: number;
};

/** What a truss is: a full or half one across the roof, a girder that carries a hip end, or one of its short ones. */
export type TrussKind = "truss" | "girder" | "jack" | "hip";
export type Truss = { kind: TrussKind; members: TrussMember[]; outline: Polygon };

/** Purlins on one plane: their plan outlines, between the planes of their underside and top. */
export type Purlins = { polygons: Polygon[]; bottom: Linear; top: Linear };

export type RoofFramingPieces = { trusses: Truss[]; purlins: Purlins[] };

// The most a stretch of top chord spans between webs, as laid out to look right
const PANEL_METRES = 2.4;
// How much longer a stretch can be, as a part of that, so that the two halves of a girder are webbed alike
const PANEL_SLACK = 0.05;
// Webs shorter than this, between the chords, are left out
const MIN_WEB_METRES = 0.2;
const MIN_BOTTOM_CHORD_METRES = 0.3;
// How short a valley can be and still be left out of account, as where walls are drawn slightly out of line
const VALLEY_METRES = 0.05;
const TOLERANCE = 1e-3;

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
const plus = (a: Vec, b: Vec, scale: number): Vec => ({ x: a.x + b.x * scale, y: a.y + b.y * scale });
const quarterTurn = ({ x, y }: Vec): Vec => ({ x: -y, y: x });

/** A line in a truss's plane: its height is `at0 + slope * along`. */
type Line = { at0: number; slope: number };
const heightOn = (line: Line, along: number) => line.at0 + line.slope * along;
const lowered = (line: Line, by: number): Line => ({ ...line, at0: line.at0 - by });
/** The distance along where two lines cross, or `otherwise` for parallel ones. */
const crossing = (a: Line, b: Line, otherwise: number) =>
  Math.abs(a.slope - b.slope) < 1e-9 ? otherwise : (b.at0 - a.at0) / (a.slope - b.slope);

type Shape = [number, number][];
/** The part of a convex shape where `value`, which is linear, isn't below 0. */
const clip = (shape: Shape, value: (along: number, height: number) => number): Shape =>
  shape.flatMap((p, index): Shape => {
    const q = shape[(index + 1) % shape.length];
    const [a, b] = [value(...p), value(...q)];
    const t = a / (a - b);
    const met: [number, number] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    return [...(a >= 0 ? [p] : []), ...(a >= 0 !== b >= 0 ? [met] : [])];
  });
const shapeArea = (shape: Shape) =>
  Math.abs(
    shape.reduce((sum, [x, y], index) => {
      const [nx, ny] = shape[(index + 1) % shape.length];
      return sum + x * ny - nx * y;
    }, 0),
  ) / 2;

/** A stretch of a truss's line under one plane of the roof. */
type Slope = { from: number; to: number; face: RoofFace };

/** How one end of a truss stops: past the wall at the eaves, against a wall or another truss, or against a hip. */
type End = { along: number; kind: "eaves" | "wall" | "hip" };

type Section = {
  kind: TrussKind;
  origin: Vec;
  along: Vec;
  /** The top of the top chords, by the plane they are under, and where each gives way to the next. */
  chords: { top: Line; joint: number }[];
  ends: [End, End];
};

const ringOf = (points: readonly Vec[]): Ring => {
  const snapped = points.map(({ x, y }): [number, number] => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
  return [...snapped, snapped[0]];
};

const stripPolygon = (origin: Vec, along: Vec, from: number, to: number, halfWidth: number): Polygon => {
  const across = quarterTurn(along);
  const corner = (distance: number, side: number) => plus(plus(origin, along, distance), across, side * halfWidth);
  return [ringOf([corner(from, -1), corner(to, -1), corner(to, 1), corner(from, 1)])];
};

/** The members of a truss: its chords cut against each other, and webs between them. */
const trussFor = (
  { kind, origin, along, chords, ends: [start, end] }: Section,
  sizes: RoofTrusses,
  plates: number,
  tailsAbove: number | undefined,
): Truss => {
  const thickness = sizes.thickness.metres;
  const depth = sizes.chordDepth.metres;
  const webDepth = sizes.webDepth.metres;
  const members: TrussMember[] = [];
  const add = (memberKind: TrussMember["kind"], polygon: Shape) => {
    if (polygon.length >= 3 && shapeArea(polygon) > 1e-5) {
      members.push({ kind: memberKind, origin, along, polygon, thickness });
    }
  };
  const undersides = chords.map(({ top }) => lowered(top, depth * Math.hypot(1, top.slope)));
  chords.forEach(({ top }, index) => {
    // Where neighbouring chords' tops and undersides meet, so that they mitre
    const joint = (line: (at: number) => Line, at: number) => crossing(line(at - 1), line(at), chords[at - 1].joint);
    const tops = (at: number) => chords[at].top;
    const unders = (at: number) => undersides[at];
    const [t0, u0] = index === 0 ? [start.along, start.along] : [joint(tops, index), joint(unders, index)];
    const last = index === chords.length - 1;
    const [t1, u1] = last ? [end.along, end.along] : [joint(tops, index + 1), joint(unders, index + 1)];
    let shape: Shape = [
      [u0, heightOn(undersides[index], u0)],
      [u1, heightOn(undersides[index], u1)],
      [t1, heightOn(top, t1)],
      [t0, heightOn(top, t0)],
    ];
    // The tails are trimmed to fit over a soffit
    if (tailsAbove !== undefined) shape = clip(shape, (_, height) => height - tailsAbove);
    add("topChord", shape);
  });
  const chordTop = plates + depth;
  // The bottom chord carries on past the walls until it runs into the top chord, or to the back of the fascia
  const heel = (line: Line, end: End, inwards: 1 | -1) =>
    end.kind !== "eaves" || line.slope * inwards < 1e-6
      ? end.along
      : inwards * Math.max(inwards * end.along, (inwards * (chordTop - line.at0)) / line.slope);
  const [from, to] = [heel(undersides[0], start, 1), heel(undersides.at(-1)!, end, -1)];
  if (to - from > MIN_BOTTOM_CHORD_METRES) {
    const underChords = (shape: Shape) =>
      undersides.reduce((part, line) => clip(part, (at, height) => heightOn(line, at) - height), shape);
    add(
      "bottomChord",
      underChords([
        [start.along, plates],
        [end.along, plates],
        [end.along, chordTop],
        [start.along, chordTop],
      ]),
    );
    const underside = (at: number) => Math.min(...undersides.map((line) => heightOn(line, at)));
    const web = (a: [number, number], b: [number, number]) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) return;
      const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const corner = ([x, y]: [number, number], past: number, side: number): [number, number] => [
        x + dx * past - (dy * side * webDepth) / 2,
        y + dy * past + (dx * side * webDepth) / 2,
      ];
      // Carried on past both ends, then cut to the chords
      const reach = depth * 2;
      let shape = underChords([corner(a, -reach, -1), corner(b, reach, -1), corner(b, reach, 1), corner(a, -reach, 1)]);
      shape = clip(shape, (_, height) => height - chordTop);
      shape = clip(shape, (at) => at - from);
      shape = clip(shape, (at) => to - at);
      add("web", shape);
    };
    const upright = (at: number, least = MIN_WEB_METRES) => {
      if (underside(at) - chordTop > least) web([at, chordTop], [at, underside(at)]);
    };
    // At the fascia, where the chords don't meet before it, and against a wall
    if (start.kind !== "hip") upright(from + webDepth / 2, start.kind === "eaves" ? 0.02 : undefined);
    if (end.kind !== "hip") upright(to - webDepth / 2, end.kind === "eaves" ? 0.02 : undefined);
    // Where webs meet the top chords: at their joints, and between them so that no stretch is too long. A chord that
    // runs up to a wall is halved at least, for a brace down to the foot of the upright there.
    const nodes: number[] = [];
    chords.forEach(({ joint }, index) => {
      const left = Math.max(from, index === 0 ? from : chords[index - 1].joint);
      const right = Math.min(to, index === chords.length - 1 ? to : joint);
      if (right <= left) return;
      const toWall = (index === 0 && start.kind === "wall") || (index === chords.length - 1 && end.kind === "wall");
      const panels = Math.max(
        Math.ceil((right - left) / PANEL_METRES - PANEL_SLACK),
        toWall && right - left > 1 ? 2 : 1,
      );
      for (let panel = 1; panel < panels; panel++) nodes.push(left + ((right - left) * panel) / panels);
      if (index < chords.length - 1 && joint > from && joint < to) nodes.push(joint);
    });
    const tall = (at: number) => underside(at) - chordTop > MIN_WEB_METRES;
    const top = (at: number): [number, number] => [at, underside(at)];
    if (nodes.length === 1 && start.kind === "eaves" && end.kind === "eaves") upright(nodes[0]);
    else {
      for (let index = 0; index < nodes.length - 1; index++) {
        const foot: [number, number] = [(nodes[index] + nodes[index + 1]) / 2, chordTop];
        for (const node of [nodes[index], nodes[index + 1]]) if (tall(node)) web(top(node), foot);
      }
      if (nodes.length > 0 && start.kind === "wall" && tall(nodes[0])) web(top(nodes[0]), [from + webDepth, chordTop]);
      const lastNode = nodes.at(-1);
      if (lastNode !== undefined && end.kind === "wall" && tall(lastNode)) {
        web(top(lastNode), [to - webDepth, chordTop]);
      }
    }
  }
  return { kind, members, outline: stripPolygon(origin, along, start.along, end.along, thickness / 2) };
};

/**
 * The members of a truss where it reaches a roof's eaves, for a section through them: under a plane that rises by
 * `slope` for each metre in from the face of the fascia, as far in as `reach`.
 */
export const eavesTruss = (roof: Roof, framing: RoofFraming, slope: number, reach: number): TrussMember[] => {
  const purlinDepth = framing.purlins?.depth.metres ?? 0;
  const top = { at0: roof.effectiveEavesHeight.metres - purlinDepth * Math.hypot(1, slope), slope };
  const soffit = roof.soffitHeight;
  return trussFor(
    {
      kind: "truss",
      origin: { x: 0, y: 0 },
      along: { x: 1, y: 0 },
      chords: [{ top, joint: reach }],
      ends: [
        { along: roof.fascia().thickness.metres, kind: "eaves" },
        { along: reach, kind: "hip" },
      ],
    },
    framing.trusses,
    roof.level.framingHeight.metres,
    soffit && soffit.metres + SOFFIT_THICKNESS_METRES,
  ).members;
};

/** Whether a roof is free of valleys, under which trusses aren't worked out yet. */
export const hasNoValleys = (geometry: RoofGeometry) =>
  !geometry.lines.some(
    ({ kind, from, to }) => kind === "valley" && Math.hypot(to.x - from.x, to.y - from.y) > VALLEY_METRES,
  );

/** The way a roof's trusses run: as set, or else across its longest ridge, or down its largest plane. */
const trussDirection = (geometry: RoofGeometry, sizes: RoofTrusses): Vec => {
  if (sizes.direction !== undefined) {
    const angle = (sizes.direction * Math.PI) / 180;
    // Plan y increases downwards on screen, so anticlockwise turns towards negative y, as for joists
    return { x: Math.cos(angle), y: -Math.sin(angle) };
  }
  // A ridge between walls slightly out of square is worked out as a hip that is nearly level
  const ridges = geometry.lines
    .map((line) => ({ line, length: Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y) }))
    .filter(({ line, length }) => length > 0.1 && Math.abs(line.toHeight - line.fromHeight) < length * 0.02);
  if (ridges.length > 0) {
    const { line, length } = ridges.reduce((best, ridge) => (ridge.length > best.length ? ridge : best));
    return quarterTurn({ x: (line.to.x - line.from.x) / length, y: (line.to.y - line.from.y) / length });
  }
  const size = (face: RoofFace) =>
    face.whole.reduce((sum, piece) => sum + shapeArea(piece.map(({ x, y }): [number, number] => [x, y])), 0);
  return geometry.faces.reduce((best, face) => (size(face) > size(best) ? face : best)).n;
};

/** How far below a plane the tops of the trusses under it are, measured upright. */
const chordDrop = (face: RoofFace, purlinDepth: number) => purlinDepth * Math.hypot(1, 1 / face.speed);

const trusses = (geometry: RoofGeometry, framing: RoofFraming, sizes: RoofTrusses): Truss[] => {
  const { roof, outline, outlineLines } = geometry;
  const thickness = sizes.thickness.metres;
  const spacing = sizes.centreSpacing.metres;
  const purlinDepth = framing.purlins?.depth.metres ?? 0;
  const fascia = roof.fascia().thickness.metres;
  const plates = roof.level.framingHeight.metres;
  const soffit = eavesSoffitHeight(geometry);
  const tailsAbove = soffit === undefined ? undefined : soffit + SOFFIT_THICKNESS_METRES;
  const build = (section: Section) => trussFor(section, sizes, plates, tailsAbove);

  /** The top of a chord under a plane, along a line, low enough for all of its thickness to be under the plane. */
  const chordTop = (face: RoofFace, origin: Vec, along: Vec): Line => ({
    at0:
      faceHeight(geometry, face, origin) -
      chordDrop(face, purlinDepth) -
      (Math.abs(cross(along, face.n)) / face.speed) * (thickness / 2),
    slope: dot(face.n, along) / face.speed,
  });

  /** The roof over a line, as stretches that aren't cut away, each a list of the planes it is under. */
  const slopesAlong = (origin: Vec, along: Vec): Slope[][] => {
    const distances = outline.map((point) => dot({ x: point.x - origin.x, y: point.y - origin.y }, along));
    const from = Math.min(...distances) - 0.1;
    const to = Math.max(...distances) + 0.1;
    const stretches: Slope[][] = [];
    for (const span of faceSpansAlong(geometry, plus(origin, along, from), plus(origin, along, to), { cut: true })) {
      const slope = { from: span.a + from, to: span.b + from, face: span.face };
      const last = stretches.at(-1)?.at(-1);
      if (!last || slope.from - last.to > 1e-4) stretches.push([slope]);
      else if (last.face === slope.face) last.to = slope.to;
      else stretches.at(-1)!.push(slope);
    }
    // A plane that a line only clips makes no chord of its own
    return stretches
      .map((stretch) => stretch.filter((slope) => stretch.length === 1 || slope.to - slope.from > 0.06))
      .filter((stretch) => stretch.length > 0 && stretch.at(-1)!.to - stretch[0].from > 0.1);
  };

  /** How a truss stops at a point where the roof does: at the back of the fascia, or against what cuts the roof. */
  const endAt = (origin: Vec, along: Vec, distance: number, inwards: 1 | -1): End => {
    const point = plus(origin, along, distance);
    const line = outlineLines.find(
      ({ n, c }) => Math.abs(dot(n, point) - c) < TOLERANCE && dot(n, along) * inwards > 0.1,
    );
    return line
      ? { along: distance + (inwards * fascia) / Math.abs(dot(line.n, along)), kind: "eaves" }
      : { along: distance, kind: "wall" };
  };

  /** The trusses across the roof on a line: one for each stretch of roof over it. */
  const across = (kind: TrussKind, origin: Vec, along: Vec): Truss[] =>
    slopesAlong(origin, along).flatMap((slopes) => {
      const chords = slopes.map((slope) => ({ top: chordTop(slope.face, origin, along), joint: slope.to }));
      // Only under planes that fall away from each other: a valley between them isn't worked out yet
      if (chords.some(({ top }, index) => index > 0 && top.slope > chords[index - 1].top.slope + 1e-6)) return [];
      const ends: [End, End] = [endAt(origin, along, slopes[0].from, 1), endAt(origin, along, slopes.at(-1)!.to, -1)];
      return [build({ kind, origin, along, chords, ends })];
    });

  const along = trussDirection(geometry, sizes);
  const over = { x: along.y, y: -along.x };
  const result: Truss[] = [];

  /** Where the trusses start from one end of the roof: over a gable's wall, or at the girder that carries a hip end. */
  const startFrom = (inwards: Vec) => {
    const line = outlineLines
      .filter(({ n }) => dot(n, inwards) > 0.95)
      .reduce<RoofOutlineLine | undefined>((best, next) => (best && best.face <= next.face ? best : next), undefined);
    if (!line) return undefined;
    if (line.speed === 0) {
      const wall = line.edges.find((edge) => !edge.wall.virtual)?.wall;
      // A gable's wall is framed up to the roof, in place of a truss
      return wall
        ? { line, at: line.face + wall.width.metres / 2, truss: false }
        : { line, at: line.face + thickness / 2, truss: true };
    }
    const face = geometry.faces.find((candidate) => candidate.edges === line.edges);
    if (!face) return { line, at: line.face, truss: false };
    // Up to where the hips meet, if they do before the girder's place
    const deepest = Math.max(...face.whole.flat().map((point) => dot(face.n, point))) - line.face;
    return { line, face, at: line.face + Math.min(sizes.hipGirderDistance.metres, deepest), truss: true };
  };
  const low = startFrom(over);
  const high = startFrom({ x: -over.x, y: -over.y });
  if (!low || !high) return [];
  // Along the ridge, from the low end to the high one
  let [first, last] = [low.at, -high.at];
  // A roof too short for two girders has one, in the middle
  const single = low.truss && high.truss && last - first < 2 * thickness;
  if (single) first = last = (first + last) / 2;
  const originAt = (position: number) => ({ x: over.x * position, y: over.y * position });
  const ends = [
    { ...low, position: first, sign: 1 as const },
    { ...high, position: last, sign: -1 as const },
  ];
  for (const [index, { truss, face, position }] of ends.entries()) {
    if (!truss || (single && index > 0)) continue;
    // A girder is two trusses side by side
    if (face) {
      for (const side of [-0.5, 0.5]) result.push(...across("girder", originAt(position + side * thickness), along));
    } else result.push(...across("truss", originAt(position), along));
  }
  for (let position = first + spacing; position < last - 2 * thickness; position += spacing) {
    // Clear of the end of a wall that cuts the roof, which would otherwise run into half of the truss
    const stretches = (at: number) => slopesAlong(originAt(at), along).length;
    const clear = (at: number) => stretches(at - thickness / 2) === stretches(at + thickness / 2);
    const shifts = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1].map((shift) => position + shift * thickness);
    result.push(...across("truss", originAt(shifts.find(clear) ?? position), along));
  }

  // Beyond each girder, a member under each hip, and short trusses out to the end wall and the side walls
  for (const { line, face, position, sign } of ends) {
    if (!face) continue;
    const { n } = line;
    // How far in from the end the girder's near face is, and the tangent along the end wall
    const reach = (sign * position - thickness) / Math.abs(dot(n, over));
    const tangent = quarterTurn(n);
    const hips = geometry.lines
      .filter(({ kind }) => kind === "hip")
      .map((hip) =>
        hip.fromHeight <= hip.toHeight
          ? { from: hip.from, to: hip.to, height: hip.fromHeight, top: hip.toHeight }
          : { from: hip.to, to: hip.from, height: hip.toHeight, top: hip.fromHeight },
      )
      .filter(({ from }) => Math.abs(dot(n, from) - line.c) < TOLERANCE)
      .map((hip) => {
        const length = Math.hypot(hip.to.x - hip.from.x, hip.to.y - hip.from.y);
        const way = { x: (hip.to.x - hip.from.x) / length, y: (hip.to.y - hip.from.y) / length };
        const beside = outlineLines.find(
          (other) => other !== line && other.speed > 0 && Math.abs(dot(other.n, hip.from) - other.c) < TOLERANCE,
        );
        const besideFace = geometry.faces.find((candidate) => candidate.edges === beside?.edges);
        return { ...hip, length, way, beside, besideFace };
      });
    for (const { from, way, height, top, length, beside, besideFace } of hips) {
      if (!beside || !besideFace) continue;
      const lines = [line, beside];
      const furthest = (offset: (candidate: RoofOutlineLine) => number) =>
        Math.max(...lines.map((candidate) => offset(candidate) / dot(candidate.n, way)));
      const end = Math.min(length, (reach - dot(n, from)) / dot(n, way));
      const start = furthest(() => fascia + thickness / 2);
      const faces = [face, besideFace];
      // Both planes fall away from the hip, so its top is low enough for its edges to be under them
      const drop = Math.max(
        ...faces.map(
          (plane) => chordDrop(plane, purlinDepth) + (Math.abs(cross(way, plane.n)) / plane.speed) * (thickness / 2),
        ),
      );
      if (end - start < 0.1) continue;
      result.push(
        build({
          kind: "hip",
          origin: from,
          along: way,
          chords: [{ top: { at0: height - drop, slope: (top - height) / length }, joint: end }],
          ends: [
            { along: start, kind: "eaves" },
            { along: end, kind: "wall" },
          ],
        }),
      );
    }
    /** A short truss from the eaves in under one plane, as far as a hip or the girder. */
    const jack = (origin: Vec, way: Vec, plane: RoofFace, limit: number) => {
      const slope = slopesAlong(origin, way)
        .flat()
        .find((candidate) => candidate.face === plane);
      if (!slope) return;
      const start = endAt(origin, way, slope.from, 1);
      if (start.kind !== "eaves") return;
      // Short of the side of the hip member there
      const hip = hips.find(({ from, way: hipWay }) => {
        const point = plus(origin, way, slope.to);
        return Math.abs(cross({ x: point.x - from.x, y: point.y - from.y }, hipWay)) < TOLERANCE;
      });
      const atHip = hip ? slope.to - thickness / 2 / Math.abs(cross(way, hip.way)) : slope.to;
      const end: End = limit < atHip ? { along: limit, kind: "wall" } : { along: atHip, kind: hip ? "hip" : "wall" };
      if (end.along - start.along < 0.1) return;
      const jackEnds: [End, End] = [start, end];
      const chords = [{ top: chordTop(plane, origin, way), joint: end.along }];
      result.push(build({ kind: "jack", origin, along: way, chords, ends: jackEnds }));
    };
    // To the end wall, set out from the middle of it, between the side walls
    const sides = hips.flatMap(({ from, way, beside }) =>
      beside ? [dot(tangent, plus(from, way, (beside.face - beside.c) / dot(beside.n, way)))] : [],
    );
    if (sides.length === 2) {
      const [left, right] = [Math.min(...sides), Math.max(...sides)];
      const middle = (left + right) / 2;
      const count = Math.floor(((right - left) / 2 - thickness) / spacing);
      for (let index = -count; index <= count; index++) {
        const across = middle + index * spacing;
        jack({ x: tangent.x * across, y: tangent.y * across }, n, face, reach);
      }
    }
    // To the side walls, from the girder out to the end wall
    for (let out = position - sign * spacing; sign * out > line.face + thickness; out -= sign * spacing) {
      for (const way of [along, { x: -along.x, y: -along.y }]) {
        for (const { besideFace, beside } of hips) {
          if (besideFace && beside && dot(beside.n, way) > 0.5) jack(originAt(out), way, besideFace, Infinity);
        }
      }
    }
  }
  return result;
};

/** The purlins across a roof's planes: rows down each from its ridge to its eaves, run out to the backs of the barges. */
const purlinsFor = (geometry: RoofGeometry, framing: RoofFraming): Purlins[] => {
  const { purlins } = framing;
  if (!purlins) return [];
  const fascia = geometry.roof.fascia().thickness.metres;
  const inside: Polygon = [ringOf(outlineAt(geometry.outlineLines, () => fascia).points)];
  return geometry.faces.flatMap((face): Purlins[] => {
    const cosine = face.speed / Math.hypot(1, face.speed);
    const half = (purlins.width.metres * cosine) / 2;
    const first = face.c + fascia + half;
    const last = Math.max(...face.whole.flat().map((point) => dot(face.n, point))) - half;
    if (last < first) return [];
    const rows = Math.ceil((last - first) / (purlins.centreSpacing.metres * cosine) - 1e-6);
    const tangent = quarterTurn(face.n);
    const reaches = face.whole.flat().map((point) => dot(tangent, point));
    const polygons: Polygon[] = [];
    for (let row = 0; row <= rows; row++) {
      const centre = first + ((last - first) * row) / Math.max(1, rows);
      const at = (distance: number, side: number) => ({
        x: face.n.x * (centre + side * half) + tangent.x * distance,
        y: face.n.y * (centre + side * half) + tangent.y * distance,
      });
      const [from, to] = [Math.min(...reaches) - 1, Math.max(...reaches) + 1];
      const strip: Polygon = [ringOf([at(from, -1), at(to, -1), at(to, 1), at(from, 1)])];
      for (const whole of face.whole) {
        try {
          const kept = intersection(strip, [ringOf(whole)], inside);
          const cuts = geometry.cuts.map((cut): Polygon => [ringOf(cut)]);
          polygons.push(...(cuts.length > 0 && kept.length > 0 ? difference(kept, ...cuts) : kept));
        } catch {
          // Clipping can fail on nearly touching edges; that part of the row is left out then
        }
      }
    }
    if (polygons.length === 0) return [];
    const top = facePlane(geometry, face);
    return [{ polygons, top, bottom: { ...top, a: top.a - chordDrop(face, purlins.depth.metres) } }];
  });
};

/** A roof's trusses and purlins, or undefined if it isn't framed. Under valleys there are only purlins. */
export const roofFraming = (geometry: RoofGeometry): RoofFramingPieces | undefined => {
  const framing = geometry.roof.framing();
  if (!framing) return undefined;
  return {
    trusses: hasNoValleys(geometry) ? trusses(geometry, framing, framing.trusses) : [],
    purlins: purlinsFor(geometry, framing),
  };
};
