import * as THREE from "three";
import { heightAt, roofingPieces, type Linear, type RoofFinishPart } from "../model/geom/roofFinishes";
import { GUTTER_THICKNESS_METRES, type RoofGutters } from "../model/geom/roofGutters";
import { faceHeight, type RoofFace, type RoofGeometry } from "../model/geom/roofGeometry";
import type { TrussMember } from "../model/geom/roofFraming";
import type { Vec } from "../model/geom/roofSkeleton";
import { sheetWave, type ProfiledMetalSheet } from "../model/profiledMetal";

// Below the troughs, so that the underside doesn't show through them
const UNDERSIDE_METRES = 0.001;
// Sides of a gutter's section that turn by less than 30° are parts of one curve
const SMOOTH_COSINE = Math.cos(Math.PI / 6);

type Point = { u: number; v: number };

// Keeps the part of a polygon where `u` is at least (sign 1) or at most (sign -1) a value
const clipU = (polygon: readonly Point[], value: number, sign: 1 | -1): Point[] => {
  const result: Point[] = [];
  polygon.forEach((p, index) => {
    const q = polygon[(index + 1) % polygon.length];
    const sp = sign * (p.u - value);
    const sq = sign * (q.u - value);
    if (sp >= 0) result.push(p);
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      result.push({ u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t });
    }
  });
  return result;
};

/** The sheet's height above its troughs, and its slope, at a distance across the corrugations. */
const waveAt = (wave: readonly [number, number][], pitch: number, u: number) => {
  const offset = ((u % pitch) + pitch) % pitch;
  const step = pitch / (wave.length - 1);
  const index = Math.min(wave.length - 2, Math.floor(offset / step));
  const [out0, along0] = wave[index];
  const [out1] = wave[index + 1];
  const t = (offset - along0) / step;
  // The slope from the sine wave itself, so that shading is smooth across the points
  const phase = (2 * Math.PI * offset) / pitch;
  const depth = Math.max(...wave.map(([out]) => out));
  return { out: out0 + (out1 - out0) * t, slope: (Math.PI * depth * Math.sin(phase)) / pitch };
};

/**
 * One plane of a roof's profiled metal sheet, in the 3D view's coordinates (x and z as plan x and y, y up), with
 * `elevation` the level's. Its corrugations run down the slope: the plane is cut into strips across the slope at the
 * wave's points, and each strip raised off the plane by the wave there, so that hips and valleys cut them cleanly.
 * Its underside is flat.
 */
export const roofingGeometry = (
  geometry: RoofGeometry,
  face: RoofFace,
  sheet: ProfiledMetalSheet,
  elevation: number,
): { top: THREE.BufferGeometry; underside: THREE.BufferGeometry } => {
  // Across the slope (along the eaves) and up it, in plan
  const across = { x: face.n.y, y: -face.n.x };
  const toLocal = ({ x, y }: Vec): Point => ({ u: x * across.x + y * across.y, v: x * face.n.x + y * face.n.y });
  const toPlan = ({ u, v }: Point): Vec => ({ x: u * across.x + v * face.n.x, y: u * across.y + v * face.n.y });
  const normal = new THREE.Vector3(-face.n.x / face.speed, 1, -face.n.y / face.speed).normalize();
  const acrossDirection = new THREE.Vector3(across.x, 0, across.y);
  const wave = sheetWave(sheet);
  const pitch = sheet.pitch.metres;
  const step = pitch / (wave.length - 1);
  const position = (point: Point, raise: number) => {
    const plan = toPlan(point);
    return new THREE.Vector3(plan.x, elevation + faceHeight(geometry, face, plan), plan.y).addScaledVector(
      normal,
      raise,
    );
  };

  const topPositions: number[] = [];
  const topNormals: number[] = [];
  const underPositions: number[] = [];
  const underNormals: number[] = [];
  // Triangles facing up the plane's normal, or down it
  const emit = (polygon: Point[], raise: (point: Point) => { out: number; slope: number }, up: boolean) => {
    const points = polygon.filter((point, index) => {
      const next = polygon[(index + 1) % polygon.length];
      return Math.hypot(next.u - point.u, next.v - point.v) > 1e-9;
    });
    if (points.length < 3) return;
    const triangles = THREE.ShapeUtils.triangulateShape(
      points.map(({ u, v }) => new THREE.Vector2(u, v)),
      [],
    );
    const corners = points.map((point) => {
      const { out, slope } = raise(point);
      return {
        at: position(point, up ? out : -UNDERSIDE_METRES),
        normal: up ? normal.clone().addScaledVector(acrossDirection, -slope).normalize() : normal.clone().negate(),
      };
    });
    const positions = up ? topPositions : underPositions;
    const normals = up ? topNormals : underNormals;
    for (const triangle of triangles) {
      const [a, b, c] = triangle.map((index) => corners[index]);
      const facing = new THREE.Vector3().subVectors(b.at, a.at).cross(new THREE.Vector3().subVectors(c.at, a.at));
      const order = facing.dot(up ? normal : normal.clone().negate()) >= 0 ? [a, b, c] : [a, c, b];
      for (const corner of order) {
        positions.push(corner.at.x, corner.at.y, corner.at.z);
        normals.push(corner.normal.x, corner.normal.y, corner.normal.z);
      }
    }
  };
  const flat = () => ({ out: 0, slope: 0 });
  for (const piece of roofingPieces(geometry, face)) {
    const local = piece.map(toLocal);
    emit(local, flat, false);
    const low = Math.min(...local.map(({ u }) => u));
    const high = Math.max(...local.map(({ u }) => u));
    for (let start = Math.floor(low / step) * step; start < high; start += step) {
      const strip = clipU(clipU(local, start, 1), start + step, -1);
      emit(strip, (point) => waveAt(wave, pitch, point.u), true);
    }
  }
  const build = (positions: number[], normals: number[]) => {
    const built = new THREE.BufferGeometry();
    built.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    built.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    return built;
  };
  return { top: build(topPositions, topNormals), underside: build(underPositions, underNormals) };
};

/**
 * A roof finish (`RoofFinishPart`) as a prism, in the 3D view's coordinates, with `elevation` the level's: its plan
 * outlines, with their holes, from its bottom up to its top, which may slope, and upright sides. Its faces are flat
 * shaded and face outwards, whichever way the outlines wind, as realistic light offsets shadows by the way they face, and
 * would draw a face pointing inwards in its own shadow.
 */
export const roofFinishGeometry = (
  part: Pick<RoofFinishPart, "polygons" | "bottom" | "top">,
  elevation: number,
): THREE.BufferGeometry => {
  const positions: number[] = [];
  const at = (x: number, y: number, height: Linear) =>
    [x, elevation + heightAt(height, { x, y }), y] as [number, number, number];
  const triangle = (a: number[], b: number[], c: number[]) => positions.push(...a, ...b, ...c);
  for (const [outer, ...holes] of part.polygons) {
    const contour = outer.slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y));
    const holePoints = holes.map((ring) => ring.slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y)));
    if (contour.length < 3) continue;
    const all = [...contour, ...holePoints.flat()];
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, holePoints)) {
      for (const height of [part.top, part.bottom]) {
        const [a, b, c] = [all[i], all[j], all[k]].map((p) => at(p.x, p.y, height));
        // Plan x and y are the view's x and z, so anticlockwise in plan faces down
        const down = THREE.ShapeUtils.area([all[i], all[j], all[k]]) > 0;
        if (down === (height === part.bottom)) triangle(a, b, c);
        else triangle(a, c, b);
      }
    }
    for (const ring of [contour, ...holePoints]) {
      const inwards = THREE.ShapeUtils.area(ring) > 0 === (ring === contour);
      ring.forEach((p, index) => {
        const q = ring[(index + 1) % ring.length];
        const [pt, qt, pb, qb] = [
          at(p.x, p.y, part.top),
          at(q.x, q.y, part.top),
          at(p.x, p.y, part.bottom),
          at(q.x, q.y, part.bottom),
        ];
        if (inwards) {
          triangle(pb, qt, qb);
          triangle(pb, pt, qt);
        } else {
          triangle(pb, qb, qt);
          triangle(pb, qt, pt);
        }
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
};

/**
 * The members of trusses in the 3D view's coordinates, with `elevation` the level's: each its shape in an upright plane,
 * given its thickness. The shapes are convex. Their faces are flat shaded and face outwards, as a finish's do.
 */
export const trussGeometry = (members: readonly TrussMember[], elevation: number): THREE.BufferGeometry => {
  const positions: number[] = [];
  const triangle = (a: number[], b: number[], c: number[]) => positions.push(...a, ...b, ...c);
  for (const { origin, along, polygon, thickness } of members) {
    // Anticlockwise, seen with `along` to the right and up upwards
    const clockwise = THREE.ShapeUtils.area(polygon.map(([x, y]) => new THREE.Vector2(x, y))) < 0;
    const shape = clockwise ? polygon.toReversed() : polygon;
    // The side facing whoever sees it that way round, and the far one
    const [near, far] = [thickness / 2, -thickness / 2].map((out) =>
      shape.map(([distance, height]) => [
        origin.x + along.x * distance - along.y * out,
        elevation + height,
        origin.y + along.y * distance + along.x * out,
      ]),
    );
    for (let index = 1; index < shape.length - 1; index++) {
      triangle(near[0], near[index], near[index + 1]);
      triangle(far[0], far[index + 1], far[index]);
    }
    near.forEach((corner, index) => {
      const next = (index + 1) % near.length;
      triangle(corner, far[index], far[next]);
      triangle(corner, far[next], near[next]);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
};

/**
 * A roof's gutters (`RoofGutters`) in the 3D view's coordinates, with `elevation` the level's: their section swept along
 * each run, with a plate closing each end that stops rather than meeting another at a mitre. Curves are shaded smooth,
 * and the faces face outwards, as a finish's do.
 */
export const roofGuttersGeometry = ({ section, profile, runs }: RoofGutters, elevation: number) => {
  const positions: number[] = [];
  const normals: number[] = [];
  type Corner = { at: THREE.Vector3; normal: THREE.Vector3 };
  const triangle = (a: Corner, b: Corner, c: Corner) => {
    const facing = new THREE.Vector3().subVectors(b.at, a.at).cross(new THREE.Vector3().subVectors(c.at, a.at));
    for (const { at, normal } of facing.dot(a.normal) >= 0 ? [a, b, c] : [a, c, b]) {
      positions.push(at.x, at.y, at.z);
      normals.push(normal.x, normal.y, normal.z);
    }
  };
  const quad = (a: Corner, b: Corner, c: Corner, d: Corner) => {
    triangle(a, b, c);
    triangle(a, c, d);
  };
  // Each side of the section's normal, outwards, and at its ends, where a curve carries on into the next side
  const count = section.length;
  const sides = section.map((p, index) => {
    const q = section[(index + 1) % count];
    return new THREE.Vector2(q.height - p.height, p.out - q.out).normalize();
  });
  const smooth = (side: number, next: number) =>
    sides[side].dot(sides[next]) > SMOOTH_COSINE ? sides[side].clone().add(sides[next]).normalize() : sides[side];
  const outline = profile.map(({ out, height }) => new THREE.Vector2(out, height));
  const plate = THREE.ShapeUtils.triangulateShape(outline, []);
  for (const { out, along, start, end, stops } of runs) {
    const world = ({ x, y }: THREE.Vector2) => new THREE.Vector3(out.x * x, y, out.y * x);
    const point = ({ x, y }: Vec, height: number) => new THREE.Vector3(x, elevation + height, y);
    section.forEach((p, index) => {
      const next = (index + 1) % count;
      const first = world(smooth(index, (index - 1 + count) % count));
      const last = world(smooth(index, next));
      quad(
        { at: point(start[index], p.height), normal: first },
        { at: point(end[index], p.height), normal: first },
        { at: point(end[next], section[next].height), normal: last },
        { at: point(start[next], section[next].height), normal: last },
      );
    });
    stops.forEach((stop, atEnd) => {
      if (!stop) return;
      // Out along the run at this end, and from the outside of the plate to its inside
      const way = new THREE.Vector3(along.x, 0, along.y).multiplyScalar(atEnd ? 1 : -1);
      const outside = profile.map(({ height }, index) => point((atEnd ? end : start)[index], height));
      const inside = outside.map((at) => at.clone().addScaledVector(way, -GUTTER_THICKNESS_METRES));
      for (const [face, normal] of [
        [outside, way],
        [inside, way.clone().negate()],
      ] as const) {
        for (const [a, b, c] of plate) {
          triangle({ at: face[a], normal }, { at: face[b], normal }, { at: face[c], normal });
        }
      }
      profile.forEach((p, index) => {
        const next = (index + 1) % profile.length;
        const q = profile[next];
        const normal = world(new THREE.Vector2(q.height - p.height, p.out - q.out).normalize());
        quad(
          { at: outside[index], normal },
          { at: inside[index], normal },
          { at: inside[next], normal },
          { at: outside[next], normal },
        );
      });
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
};
