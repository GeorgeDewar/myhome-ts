import * as THREE from "three";
import { claddingDepth, claddingSection } from "../model/cladding";
import type { Arch } from "../model/geom/openingLining";
import type { WallCladdingPiece } from "../model/geom/wallCladding";

/** A hole through the cladding in the wall's plane, in metres: x along the wall, y up it. */
export type CladdingHole = { left: number; right: number; bottom: number; top: number; arch?: Arch };

type Point = readonly [number, number];

// Keeps the part of a convex outline (x out from the cladding's back, y up) between two heights
const clipBetween = (outline: readonly Point[], low: number, high: number): Point[] => {
  const clip = (points: readonly Point[], keep: (y: number) => boolean, at: number) => {
    const result: Point[] = [];
    for (let index = 0; index < points.length; index++) {
      const a = points[index];
      const b = points[(index + 1) % points.length];
      if (keep(a[1])) result.push(a);
      if (keep(a[1]) !== keep(b[1])) {
        const t = (at - a[1]) / (b[1] - a[1]);
        result.push([a[0] + (b[0] - a[0]) * t, at]);
      }
    }
    return result;
  };
  return clip(
    clip(outline, (y) => y >= low, low),
    (y) => y <= high,
    high,
  );
};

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
 * A), from `bottom` to `top`, less `holes`. Courses are set out up from `bottom`, each the cladding's section run
 * along the stretch, and the top course is cut to fit. Where the stretch is mitred, at a corner, each course is cut on
 * the same line; at holes, courses end square. Its `uv` runs up each course for `courseShadingTexture`, with the
 * undersides of courses as at the top of a course, in the shade. Undefined if nothing is left.
 */
export const claddingGeometry = (
  piece: WallCladdingPiece,
  bottom: number,
  top: number,
  holes: readonly CladdingHole[],
): THREE.BufferGeometry | undefined => {
  const section = claddingSection(piece.cladding);
  const sign = Math.sign(piece.far - piece.near);
  const back = piece.near + sign * piece.cladding.cavity.metres;
  const outer = piece.near + sign * claddingDepth(piece.cladding).metres;
  const thickness = Math.abs(outer - back);
  // The ends of the stretch at its back and its outer face, so that a course's ends can follow a mitre
  const margin = 1e-6;
  const atBack = extentAcross(piece, back + sign * margin);
  const atOuter = extentAcross(piece, outer - sign * margin);
  if (!atBack || !atOuter || thickness <= 0) return undefined;
  const end = (side: 0 | 1, out: number) => atBack[side] + ((atOuter[side] - atBack[side]) * out) / thickness;

  const positions: number[] = [];
  const uvs: number[] = [];
  const centre = new THREE.Vector3();
  // The bottom of the course being made
  let base = bottom;
  const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    // Facing away from the middle of the block, which is convex
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const outwards = normal.dot(new THREE.Vector3().subVectors(a, centre)) >= 0;
    normal.normalize().multiplyScalar(outwards ? 1 : -1);
    for (const point of outwards ? [a, b, c] : [a, c, b]) {
      positions.push(point.x, point.y, point.z);
      const up = normal.y < -0.7 ? 1 : normal.y > 0.7 ? 0 : (point.y - base) / section.pitch;
      uvs.push(0.5, Math.min(1, Math.max(0, up)));
    }
  };
  // A block with the outline (out, up) as its section, from `left` to `right` along the wall, each given as a function
  // of how far out from the back
  const block = (outline: readonly Point[], left: (out: number) => number, right: (out: number) => number) => {
    if (outline.length < 3) return;
    const at = (x: number, [out, y]: Point) => new THREE.Vector3(x, y, back + sign * out);
    const lefts = outline.map((point) => at(left(point[0]), point));
    const rights = outline.map((point) => at(Math.max(left(point[0]), right(point[0])), point));
    if (lefts.every((point, index) => rights[index].x - point.x < 1e-6)) return;
    centre.set(0, 0, 0);
    for (const point of [...lefts, ...rights]) centre.add(point);
    centre.divideScalar(lefts.length * 2);
    for (let index = 1; index < outline.length - 1; index++) {
      triangle(lefts[0], lefts[index], lefts[index + 1]);
      triangle(rights[0], rights[index], rights[index + 1]);
    }
    for (let index = 0; index < outline.length; index++) {
      const next = (index + 1) % outline.length;
      triangle(lefts[index], lefts[next], rights[next]);
      triangle(lefts[index], rights[next], rights[index]);
    }
  };

  const first = Math.min(atBack[0], atOuter[0]);
  const last = Math.max(atBack[1], atOuter[1]);
  const near = holes.filter((hole) => hole.right > first && hole.left < last && hole.top > bottom);
  for (; base < top - 1e-9; base += section.pitch) {
    const ceiling = Math.min(base + section.pitch, top);
    const crossing = near.filter((hole) => hole.bottom < ceiling && hole.top > base);
    // Each hole's widest span within the course
    const spans = crossing.map((hole) => ({ hole, span: holeSpan(hole, Math.max(base, hole.bottom)) }));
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
        .map(({ hole }) => [Math.max(base, hole.bottom), Math.min(ceiling, hole.top)] as const)
        .sort((a, b) => a[0] - b[0]);
      let low = base;
      const free: [number, number][] = [];
      for (const [holeBottom, holeTop] of taken) {
        if (holeBottom > low) free.push([low, holeBottom]);
        low = Math.max(low, holeTop);
      }
      if (low < ceiling) free.push([low, ceiling]);
      for (const [freeBottom, freeTop] of free) {
        const outline = clipBetween(
          section.profile.map(([x, y]): Point => [x, y + base]),
          freeBottom,
          freeTop,
        );
        block(
          outline,
          (out) => Math.max(from, end(0, out)),
          (out) => Math.min(to, end(1, out)),
        );
      }
    }
  }
  if (positions.length === 0) return undefined;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
};
