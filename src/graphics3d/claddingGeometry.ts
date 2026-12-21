import * as THREE from "three";
import { claddingDepth, claddingSection } from "../model/cladding";
import type { Arch } from "../model/geom/openingLining";
import type { WallCladdingPiece } from "../model/geom/wallCladding";

/** A hole through the cladding in the wall's plane, in metres: x along the wall, y up it. */
export type CladdingHole = { left: number; right: number; bottom: number; top: number; arch?: Arch };

type Point = readonly [number, number];

// Keeps the part of an outline (x out from the cladding's back, y along its section) where `a·x + b·y + c >= 0`. An
// open outline, a sheet's face, isn't joined from its last point back to its first. The outlines here cross such a
// line at most twice, so what is left is one outline
const clipHalf = (outline: readonly Point[], a: number, b: number, c: number, open = false): Point[] => {
  const side = ([x, y]: Point) => a * x + b * y + c;
  const result: Point[] = [];
  for (let index = 0; index < outline.length; index++) {
    const p = outline[index];
    if (side(p) >= 0) result.push(p);
    if (open && index === outline.length - 1) break;
    const q = outline[(index + 1) % outline.length];
    const sp = side(p);
    const sq = side(q);
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      result.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return result;
};

// Keeps the part of an outline between two values of y
const clipBetween = (outline: readonly Point[], low: number, high: number, open = false): Point[] =>
  clipHalf(clipHalf(outline, 0, 1, -low, open), 0, -1, high, open);

/**
 * How far along the wall a piece's outline reaches at a distance across it, as [first, last], from where its edges
 * cross the line across the wall there.
 */
const extentAcross = (piece: WallCladdingPiece, across: number): [number, number] | undefined => {
  const { wall } = piece;
  const fromX = wall.from.x.metres;
  const fromY = wall.from.y.metres;
  const length = Math.hypot(wall.to.x.metres - fromX, wall.to.y.metres - fromY);
  const direction = { x: (wall.to.x.metres - fromX) / length, y: (wall.to.y.metres - fromY) / length };
  const local = piece.polygon[0].map(([x, y]): Point => {
    const dx = x - fromX;
    const dy = y - fromY;
    return [dx * direction.x + dy * direction.y, -dx * direction.y + dy * direction.x];
  });
  const crossings: number[] = [];
  for (let index = 0; index < local.length - 1; index++) {
    const [a0, c0] = local[index];
    const [a1, c1] = local[index + 1];
    if ((c0 - across) * (c1 - across) > 0 || c0 === c1) continue;
    crossings.push(a0 + ((a1 - a0) * (across - c0)) / (c1 - c0));
  }
  return crossings.length < 2 ? undefined : [Math.min(...crossings), Math.max(...crossings)];
};

// The width of a hole at a height: an arch narrows above its spring line
const holeSpan = (hole: CladdingHole, y: number): [number, number] => {
  const { arch } = hole;
  if (!arch || y <= arch.spring) return [hole.left, hole.right];
  const t = Math.min(1, (y - arch.spring) / arch.radiusY);
  const half = arch.radiusX * Math.sqrt(1 - t * t);
  return [Math.max(hole.left, arch.centre - half), Math.min(hole.right, arch.centre + half)];
};

// The highest a hole reaches anywhere between two points along the wall: an arch is highest nearest its centre
const holeTop = (hole: CladdingHole, from: number, to: number) => {
  const { arch } = hole;
  if (!arch) return hole.top;
  const offset = (Math.min(to, Math.max(from, arch.centre)) - arch.centre) / arch.radiusX;
  if (Math.abs(offset) >= 1) return Math.min(hole.top, arch.spring);
  return Math.min(hole.top, arch.spring + arch.radiusY * Math.sqrt(1 - offset * offset));
};

// Up a range of the wall, the parts that none of the ranges `taken` covers
const freeBetween = (low: number, high: number, taken: (readonly [number, number])[]) => {
  const free: [number, number][] = [];
  let from = low;
  for (const [takenLow, takenHigh] of [...taken].sort((p, q) => p[0] - q[0])) {
    if (takenLow > from) free.push([from, Math.min(high, takenLow)]);
    from = Math.max(from, takenHigh);
  }
  if (from < high) free.push([from, high]);
  return free.filter(([p, q]) => q - p > 1e-9);
};

// Neighbouring faces of a section meeting at less than this are shaded as one smooth surface, as across corrugations
const SMOOTH_RADIANS = (50 * Math.PI) / 180;

// The shading of a course from its bottom (0) to its top (1), where it goes under the course above. Light from the sky
// is cut off under the bottom edge of the course above, which leaves a dark line between courses, as on a house; the
// shadow maps are far too coarse to show it. Multiplies the cladding's colour
const COURSE_SHADING_STEPS = 64;
const courseShade = (v: number) => {
  // A little darker towards the top of the face, then darkest in the line under the edge above
  const face = 1 - 0.12 * THREE.MathUtils.smoothstep(v, 0.5, 0.92);
  const line = 0.5 * THREE.MathUtils.smoothstep(v, 0.9, 0.98);
  return face - line;
};
let courseShading: THREE.DataTexture | undefined;

/**
 * The texture that shades each course, for a cladding material's `map`, with the geometry's `uv` running up each
 * course. The same texture serves all cladding, so it isn't disposed with a material.
 */
export const courseShadingTexture = () => {
  if (courseShading) return courseShading;
  const data = new Uint8Array(COURSE_SHADING_STEPS * 4);
  for (let index = 0; index < COURSE_SHADING_STEPS; index++) {
    const value = Math.round(courseShade((index + 0.5) / COURSE_SHADING_STEPS) * 255);
    data.set([value, value, value, 255], index * 4);
  }
  courseShading = new THREE.DataTexture(data, 1, COURSE_SHADING_STEPS);
  courseShading.magFilter = THREE.LinearFilter;
  courseShading.minFilter = THREE.LinearMipmapLinearFilter;
  courseShading.generateMipmaps = true;
  courseShading.anisotropy = 8;
  courseShading.needsUpdate = true;
  return courseShading;
};

/**
 * The geometry of a stretch of cladding, in its wall's coordinates (x along the wall, y up, z across it towards face
 * A), from `bottom` to `top`, less `holes`. Courses are set out from `courses`, a height where one starts, each the
 * cladding's section run along the stretch, and the bottom and top courses are cut to fit; where the stretch is mitred, at a corner, each course is cut on
 * the same line, and at holes, courses end square. Ribs are set out along the stretch from its start, each the section
 * run up the wall, cut on the mitre lines and square beside holes, and stopping square under and over them (an arch
 * by its highest across each rib). Faces of the section meeting at a shallow angle are shaded smoothly. Its `uv` runs
 * up each course for `courseShadingTexture`, with the undersides of courses as at the top of a course, in the shade.
 * Undefined if nothing is left.
 */
export const claddingGeometry = (
  piece: WallCladdingPiece,
  bottom: number,
  top: number,
  holes: readonly CladdingHole[],
  courses = bottom,
): THREE.BufferGeometry | undefined => {
  const section = claddingSection(piece.cladding);
  const sign = Math.sign(piece.far - piece.near);
  const back = piece.near + sign * piece.cladding.cavity.metres;
  const outer = piece.near + sign * claddingDepth(piece.cladding).metres;
  const thickness = Math.abs(outer - back);
  // The ends of the stretch at its back and its outer face, so that the cladding's ends can follow a mitre
  const margin = 1e-6;
  const atBack = extentAcross(piece, back + sign * margin);
  const atOuter = extentAcross(piece, outer - sign * margin);
  if (!atBack || !atOuter || thickness <= 0) return undefined;
  // Each end along the wall, as `start + slope·out`
  const slope = (side: 0 | 1) => (atOuter[side] - atBack[side]) / thickness;
  const end = (side: 0 | 1, out: number) => atBack[side] + slope(side) * out;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const ribs = section.kind === "ribs";
  // The bottom of the course being made, for its texture
  let base = bottom;
  const emit = (point: THREE.Vector3, normal: THREE.Vector3) => {
    positions.push(point.x, point.y, point.z);
    normals.push(normal.x, normal.y, normal.z);
    const up = ribs ? 0.5 : normal.y < -0.7 ? 1 : normal.y > 0.7 ? 0 : (point.y - base) / section.pitch;
    uvs.push(0.5, Math.min(1, Math.max(0, up)));
  };
  // A triangle, turned to face along `facing`, with a normal at each corner
  const triangle = (points: THREE.Vector3[], pointNormals: THREE.Vector3[], facing: THREE.Vector3) => {
    const [a, b, c] = points;
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (normal.lengthSq() < 1e-24) return;
    const order = normal.dot(facing) >= 0 ? [0, 1, 2] : [0, 2, 1];
    for (const index of order) emit(points[index], pointNormals[index]);
  };
  // A direction in the section (out, along it) in the wall's coordinates
  const sectionDirection = (out: number, along: number) =>
    ribs ? new THREE.Vector3(along, 0, sign * out) : new THREE.Vector3(0, along, sign * out);

  /**
   * A prism with the outline (out, along the section) as its section, run from one end to the other. `at` gives a
   * point of the outline at an end, and `run` the way from the first end to the second. For a sheet, the outline is
   * open, its face alone, and only that face is made, facing out.
   */
  const prism = (outline: readonly Point[], at: (point: Point, end: 0 | 1) => THREE.Vector3, run: THREE.Vector3) => {
    const open = section.sheet;
    const points = outline.filter((point, index) => {
      if (open && index === outline.length - 1) return true;
      const next = outline[(index + 1) % outline.length];
      return Math.hypot(next[0] - point[0], next[1] - point[1]) > 1e-9;
    });
    if (points.length < (open ? 2 : 3)) return;
    const firsts = points.map((point) => at(point, 0));
    const seconds = points.map((point) => at(point, 1));
    if (firsts.every((point, index) => seconds[index].clone().sub(point).dot(run) < 1e-6)) return;
    const sides = open ? points.length - 1 : points.length;
    // Which way round the outline goes, so that each side's normal points out of it; a sheet's face looks out
    let area = 0;
    points.forEach(([x, y], index) => {
      const [nextX, nextY] = points[(index + 1) % points.length];
      area += x * nextY - nextX * y;
    });
    const sideNormals = points.slice(0, sides).map(([x, y], index) => {
      const [nextX, nextY] = points[(index + 1) % points.length];
      const turn = open ? (nextY - y >= 0 ? 1 : -1) : area >= 0 ? 1 : -1;
      return sectionDirection(turn * (nextY - y), turn * -(nextX - x)).normalize();
    });
    // The normal at each end of each side: shared with the neighbouring side across a shallow angle
    const cornerNormal = (side: number, corner: number) => {
      const neighbour = corner === side ? side - 1 : side + 1;
      if (open && (neighbour < 0 || neighbour >= sides)) return sideNormals[side];
      const other = sideNormals[(neighbour + sides) % sides];
      const own = sideNormals[side];
      return own.angleTo(other) < SMOOTH_RADIANS ? own.clone().add(other).normalize() : own;
    };
    for (let index = 0; index < sides; index++) {
      const next = (index + 1) % points.length;
      const atIndex = cornerNormal(index, index);
      const atNext = cornerNormal(index, next);
      const facing = sideNormals[index];
      triangle([firsts[index], firsts[next], seconds[next]], [atIndex, atNext, atNext], facing);
      triangle([firsts[index], seconds[next], seconds[index]], [atIndex, atNext, atIndex], facing);
    }
    if (open) return;
    const caps = THREE.ShapeUtils.triangulateShape(
      points.map(([x, y]) => new THREE.Vector2(x, y)),
      [],
    );
    const backwards = run.clone().negate();
    for (const [a, b, c] of caps) {
      const cap = (ends: THREE.Vector3[], facing: THREE.Vector3) => {
        const corners = [ends[a], ends[b], ends[c]];
        const normal = new THREE.Vector3()
          .subVectors(corners[1], corners[0])
          .cross(new THREE.Vector3().subVectors(corners[2], corners[0]))
          .normalize();
        if (normal.dot(facing) < 0) normal.negate();
        triangle(corners, [normal, normal, normal], facing);
      };
      cap(firsts, backwards);
      cap(seconds, run);
    }
  };

  const first = Math.min(atBack[0], atOuter[0]);
  const last = Math.max(atBack[1], atOuter[1]);
  const near = holes.filter((hole) => hole.right > first && hole.left < last && hole.top > bottom);

  if (ribs) {
    const up = new THREE.Vector3(0, 1, 0);
    for (let start = first; start < last - 1e-9; start += section.pitch) {
      const finish = start + section.pitch;
      const crossing = near.filter((hole) => hole.left < finish && hole.right > start);
      // Split across the rib only beside holes
      const cuts = crossing.flatMap((hole) => [hole.left, hole.right]).filter((x) => x > start && x < finish);
      const edges = [start, ...new Set(cuts.sort((a, b) => a - b)), finish];
      for (let index = 0; index < edges.length - 1; index++) {
        const from = edges[index];
        const to = edges[index + 1];
        const middle = (from + to) / 2;
        const taken = crossing
          .filter((hole) => hole.left <= middle && hole.right >= middle)
          .map((hole) => [Math.max(bottom, hole.bottom), Math.min(top, holeTop(hole, from, to))] as const);
        // The rib's part between the cuts, and within the ends of the stretch, which follow its mitres
        let outline = section.profile.map(([out, along]): Point => [out, along + start]);
        const open = section.sheet;
        outline = clipHalf(outline, 0, 1, -from, open);
        outline = clipHalf(outline, 0, -1, to, open);
        outline = clipHalf(outline, -slope(0), 1, -atBack[0], open);
        outline = clipHalf(outline, slope(1), -1, atBack[1], open);
        for (const [low, high] of freeBetween(bottom, top, taken)) {
          prism(outline, ([out, along], side) => new THREE.Vector3(along, side ? high : low, back + sign * out), up);
        }
      }
    }
  } else {
    const along = new THREE.Vector3(1, 0, 0);
    // The course that the bottom is in
    base = courses + Math.floor((bottom - courses) / section.pitch + 1e-6) * section.pitch;
    for (; base < top - 1e-9; base += section.pitch) {
      const floor = Math.max(base, bottom);
      const ceiling = Math.min(base + section.pitch, top);
      const crossing = near.filter((hole) => hole.bottom < ceiling && hole.top > floor);
      // Each hole's widest span within the course
      const spans = crossing.map((hole) => ({ hole, span: holeSpan(hole, Math.max(floor, hole.bottom)) }));
      // Split along the course only beside holes, so that the boards run whole between them
      const cuts = [...new Set(spans.flatMap(({ span }) => span))].sort((a, b) => a - b);
      const edges = [-Infinity, ...cuts, Infinity];
      for (let index = 0; index < edges.length - 1; index++) {
        const from = edges[index];
        const to = edges[index + 1];
        const middle = Number.isFinite(from) ? (Number.isFinite(to) ? (from + to) / 2 : from + 1e-6) : to - 1e-6;
        // Up the course, the parts that no hole across this stretch takes
        const taken = spans
          .filter(({ span: [left, right] }) => left <= middle && right >= middle)
          .map(({ hole }) => [Math.max(floor, hole.bottom), Math.min(ceiling, hole.top)] as const);
        for (const [freeBottom, freeTop] of freeBetween(floor, ceiling, taken)) {
          const outline = clipBetween(
            section.profile.map(([out, y]): Point => [out, y + base]),
            freeBottom,
            freeTop,
            section.sheet,
          );
          const left = (out: number) => Math.max(from, end(0, out));
          const right = (out: number) => Math.max(left(out), Math.min(to, end(1, out)));
          prism(
            outline,
            ([out, y], side) => new THREE.Vector3(side ? right(out) : left(out), y, back + sign * out),
            along,
          );
        }
      }
    }
  }
  if (positions.length === 0) return undefined;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geometry;
};

/**
 * A wall's top along it, in its coordinates (x along it, y up): `height`, but where `raised` has stretches of points
 * [x, y], as under a gable, the line through them.
 */
export type WallTop = { height: number; raised: readonly (readonly [number, number])[][] };

// The top's line between two breaks, as y = slope·x + offset
const topLine = (top: WallTop, from: number, to: number) => {
  const middle = (from + to) / 2;
  for (const stretch of top.raised) {
    for (let index = 0; index < stretch.length - 1; index++) {
      const [x0, y0] = stretch[index];
      const [x1, y1] = stretch[index + 1];
      if (middle >= x0 && middle <= x1 && x1 > x0) {
        const slope = (y1 - y0) / (x1 - x0);
        return { slope, offset: y0 - slope * x0 };
      }
    }
  }
  return { slope: 0, offset: top.height };
};

type Corner = { position: THREE.Vector3; normal: THREE.Vector3; uv: THREE.Vector2; colour: THREE.Vector3 };

const lerpCorner = (a: Corner, b: Corner, t: number): Corner => ({
  position: a.position.clone().lerp(b.position, t),
  normal: a.normal.clone().lerp(b.normal, t).normalize(),
  uv: a.uv.clone().lerp(b.uv, t),
  colour: a.colour.clone().lerp(b.colour, t),
});

// Keeps the part of a convex polygon where `side` is at least 0
const clipCorners = (corners: Corner[], side: (corner: Corner) => number): Corner[] => {
  const result: Corner[] = [];
  corners.forEach((corner, index) => {
    const next = corners[(index + 1) % corners.length];
    const here = side(corner);
    const there = side(next);
    if (here >= 0) result.push(corner);
    if (here >= 0 !== there >= 0) result.push(lerpCorner(corner, next, here / (here - there)));
  });
  return result;
};

/**
 * Cuts a wall's geometry, made in its coordinates without an index, off at its top (`WallTop`), keeping what is below
 * it, as cladding under a gable's rake. Faces cut open aren't closed.
 */
export const clipUnderTop = (geometry: THREE.BufferGeometry, top: WallTop): THREE.BufferGeometry =>
  clipAtLine(geometry, top, -1);

/**
 * Cuts a wall's geometry off at a line along it below (`WallTop`), keeping what is above it, as cladding over a lower
 * roof. Faces cut open aren't closed.
 */
export const clipAboveBottom = (geometry: THREE.BufferGeometry, bottom: WallTop): THREE.BufferGeometry =>
  clipAtLine(geometry, bottom, 1);

// Keeps what is below the line (`keep` -1) or above it (1)
const clipAtLine = (geometry: THREE.BufferGeometry, top: WallTop, keep: 1 | -1): THREE.BufferGeometry => {
  const breaks = [...new Set(top.raised.flatMap((stretch) => stretch.map(([x]) => x)))].sort((a, b) => a - b);
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
  const colour = geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  const corner = (index: number): Corner => ({
    position: new THREE.Vector3().fromBufferAttribute(position, index),
    normal: new THREE.Vector3().fromBufferAttribute(normal, index),
    uv: uv ? new THREE.Vector2().fromBufferAttribute(uv, index) : new THREE.Vector2(),
    colour: colour ? new THREE.Vector3().fromBufferAttribute(colour, index) : new THREE.Vector3(),
  });
  const bounds = [-Infinity, ...breaks, Infinity];
  for (let first = 0; first < position.count; first += 3) {
    const triangle = [corner(first), corner(first + 1), corner(first + 2)];
    const xs = triangle.map(({ position: p }) => p.x);
    for (let index = 0; index < bounds.length - 1; index++) {
      const from = bounds[index];
      const to = bounds[index + 1];
      if (Math.max(...xs) <= from || Math.min(...xs) >= to) continue;
      let piece = triangle;
      if (Number.isFinite(from)) piece = clipCorners(piece, ({ position: p }) => p.x - from);
      if (Number.isFinite(to)) piece = clipCorners(piece, ({ position: p }) => to - p.x);
      const line = topLine(top, Number.isFinite(from) ? from : to - 1, Number.isFinite(to) ? to : from + 1);
      if (Number.isFinite(line.offset)) {
        piece = clipCorners(piece, ({ position: p }) => keep * (p.y - line.slope * p.x - line.offset));
      } else if (keep * line.offset > 0) {
        piece = [];
      }
      for (let fan = 1; fan < piece.length - 1; fan++) {
        for (const c of [piece[0], piece[fan], piece[fan + 1]]) {
          positions.push(c.position.x, c.position.y, c.position.z);
          normals.push(c.normal.x, c.normal.y, c.normal.z);
          uvs.push(c.uv.x, c.uv.y);
          colours.push(c.colour.x, c.colour.y, c.colour.z);
        }
      }
    }
  }
  const clipped = new THREE.BufferGeometry();
  clipped.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  clipped.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  if (uv) clipped.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (colour) clipped.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  return clipped;
};
