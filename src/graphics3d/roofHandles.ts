import * as THREE from "three";
import { eavesMeetings, faceHeight, type RoofFace, type RoofGeometry } from "../model/geom/roofGeometry";
import { pointInPolygon } from "../model/geom/roomPolygon";
import type { RoofEdge } from "../model/Roof";

/**
 * The handles of a selected roof in the 3D view: an arrow up each sloped plane, which turns it about its eaves to change
 * its pitch, and a dot on each eaves' fascia, which moves the whole roof up or down to change its eaves height, or its soffit's where that sets the eaves. Points
 * are in the 3D view's world: x along the plan's x, y up, z along the plan's y.
 */

type Vec = { x: number; y: number };

export type RoofHandleKind = "pitch" | "eaves";

export type RoofHandle = {
  kind: RoofHandleKind;
  /** The plane's index in the roof's geometry. */
  face: number;
  /** The middle of the plane's eaves, in plan. */
  eaves: Vec;
  /** In plan, square to the eaves and up the slope. */
  n: Vec;
  /** How far up the slope from the eaves a pitch handle is, in plan, in metres. */
  run: number;
  /** Where it is drawn. */
  at: THREE.Vector3;
  /** For a pitch handle, a point further up the slope, giving the arrow's direction on screen. */
  towards?: THREE.Vector3;
};

/** A value that a dragged handle snaps to, and what it is, if it is named. */
export type RoofSnap = {
  value: number;
  label?: string;
  /** A line to draw while snapped to it, such as the eaves line of the roof it meets. */
  guide?: [THREE.Vector3, THREE.Vector3];
};

// How far up the slope the pitch handle is from the eaves, at most, and as a share of the plane's depth
const PITCH_HANDLE_RUN_METRES = 0.6;
const PITCH_HANDLE_SHARE = 1 / 3;
export const MIN_DRAGGED_PITCH_DEGREES = 0.5;
export const MAX_DRAGGED_PITCH_DEGREES = 80;
/**
 * How far above the bottom of another roof's fascia a roof is put to meet it: a little, so that rounding leaves it
 * between the fascia's bottom and top, where it is cut away under the other roof.
 */
export const MEETING_ABOVE_FASCIA_BOTTOM_METRES = 0.005;

const degrees = (radians: number) => (radians * 180) / Math.PI;
const radians = (degreesValue: number) => (degreesValue * Math.PI) / 180;
const along = (n: Vec, point: Vec) => n.x * point.x + n.y * point.y;
const world = (point: Vec, height: number) => new THREE.Vector3(point.x, height, point.y);

/** The pitch of a plane, in degrees. */
export const facePitch = (face: RoofFace) => degrees(Math.atan(1 / face.speed));

/**
 * The edge that sets a plane's pitch, if one of its edges does; otherwise the roof, or its defaults, set it. Of edges in
 * line, the longest gives the pitch, so the one whose own pitch is the plane's.
 */
export const pitchHolder = (face: RoofFace): RoofEdge | undefined =>
  face.edges.find((edge) => edge.explicitPitch !== undefined && Math.abs(edge.explicitPitch - facePitch(face)) < 1e-6);

/** The handles of a roof whose level's floor is at `elevation` metres. */
export const roofHandles = (geometry: RoofGeometry, elevation: number): RoofHandle[] => {
  const fasciaDepth = geometry.roof.fascia().depth.metres;
  return geometry.faces.flatMap((face, index): RoofHandle[] => {
    const { n, c } = face;
    const across = { x: n.y, y: -n.x };
    const points = face.pieces.flat();
    const onEaves = points.filter((point) => Math.abs(along(n, point) - c) < 1e-6);
    if (onEaves.length < 2) return [];
    const spans = onEaves.map((point) => along(across, point));
    const middle = (Math.min(...spans) + Math.max(...spans)) / 2;
    const eaves = { x: across.x * middle + n.x * c, y: across.y * middle + n.y * c };
    const depth = Math.max(...points.map((point) => along(n, point) - c));
    const run = Math.min(PITCH_HANDLE_RUN_METRES, depth * PITCH_HANDLE_SHARE);
    const up = (distance: number) => ({ x: eaves.x + n.x * distance, y: eaves.y + n.y * distance });
    const height = (point: Vec) => elevation + faceHeight(geometry, face, point);
    return [
      {
        kind: "pitch",
        face: index,
        eaves,
        n,
        run,
        at: world(up(run), height(up(run))),
        towards: world(up(run * 1.5), height(up(run * 1.5))),
      },
      { kind: "eaves", face: index, eaves, n, run, at: world(eaves, elevation + geometry.base - fasciaDepth / 2) },
    ];
  });
};

/** Where a pitch handle is with the plane at a pitch, its eaves at `base` metres above the level's floor. */
export const pitchHandleAt = (handle: RoofHandle, elevation: number, base: number, pitch: number) =>
  world(
    { x: handle.eaves.x + handle.n.x * handle.run, y: handle.eaves.y + handle.n.y * handle.run },
    elevation + base + handle.run * Math.tan(radians(pitch)),
  );

/** Where an eaves handle is with the eaves at `base` metres above the level's floor. */
export const eavesHandleAt = (handle: RoofHandle, geometry: RoofGeometry, elevation: number, base: number) =>
  world(handle.eaves, elevation + base - geometry.roof.fascia().depth.metres / 2);

/**
 * The pitch, in degrees, that turns a pitch handle's plane about its eaves to where a ray meets the upright plane across
 * the eaves through the handle; undefined where the ray doesn't meet it up the slope.
 */
export const pitchAlongRay = (handle: RoofHandle, elevation: number, base: number, ray: THREE.Ray) => {
  const across = new THREE.Vector3(handle.n.y, 0, -handle.n.x);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(across, world(handle.eaves, 0));
  const hit = ray.intersectPlane(plane, new THREE.Vector3());
  if (!hit) return undefined;
  const run = (hit.x - handle.eaves.x) * handle.n.x + (hit.z - handle.eaves.y) * handle.n.y;
  if (run < 1e-3) return undefined;
  const pitch = degrees(Math.atan2(hit.y - elevation - base, run));
  return THREE.MathUtils.clamp(pitch, MIN_DRAGGED_PITCH_DEGREES, MAX_DRAGGED_PITCH_DEGREES);
};

/** The height of the point on the upright line through `at` nearest to a ray; undefined if the ray is upright. */
export const heightAlongRay = (at: THREE.Vector3, ray: THREE.Ray) => {
  const { origin, direction } = ray;
  const b = direction.y;
  const denominator = direction.lengthSq() - b * b;
  if (denominator < 1e-9) return undefined;
  const w = new THREE.Vector3().subVectors(at, origin);
  // Along the upright line, from `at`, to the nearest point
  const t = (b * direction.dot(w) - direction.lengthSq() * w.y) / denominator;
  return at.y + t;
};

/** A plane's furthest distance up its slope to where each other roof's eaves pass over it, with those roofs. */
const meetingsOver = (geometry: RoofGeometry, face: RoofFace) =>
  eavesMeetings(geometry.roof, geometry.outline).flatMap((meeting) => {
    const over = meeting.points.filter((point) => face.whole.some((piece) => onOrIn(point, piece)));
    if (over.length === 0) return [];
    const distance = Math.max(...over.map((point) => along(face.n, point) - face.c));
    if (distance < 1e-3) return [];
    const [from, to] = furthestApart(over);
    const target = meeting.fasciaBottom + MEETING_ABOVE_FASCIA_BOTTOM_METRES;
    return [{ ...meeting, distance, target, from, to }];
  });

const onOrIn = (point: Vec, polygon: Vec[]) =>
  pointInPolygon(point, polygon) ||
  polygon.some((a, index) => {
    const b = polygon[(index + 1) % polygon.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-12) return false;
    const t = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (length * length);
    const nearest = {
      x: a.x + (b.x - a.x) * Math.max(0, Math.min(1, t)),
      y: a.y + (b.y - a.y) * Math.max(0, Math.min(1, t)),
    };
    return Math.hypot(point.x - nearest.x, point.y - nearest.y) < 1e-6;
  });

const furthestApart = (points: Vec[]): [Vec, Vec] => {
  let best: [Vec, Vec] = [points[0], points[0]];
  let longest = -1;
  for (const a of points) {
    for (const b of points) {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length > longest) [best, longest] = [[a, b], length];
    }
  }
  return best;
};

const guideAt = (from: Vec, to: Vec, height: number): [THREE.Vector3, THREE.Vector3] => [
  world(from, height),
  world(to, height),
];

/**
 * The pitches, in degrees, that a plane's pitch handle snaps to, besides whole degrees: where its highest point under
 * another roof's eaves meets the bottom of that roof's fascia, and the pitches of the building's other roofs.
 */
export const pitchSnaps = (geometry: RoofGeometry, face: RoofFace, elevation: number): RoofSnap[] => {
  const meets = meetingsOver(geometry, face).flatMap(({ other, distance, target, from, to, fasciaBottom }) => {
    const rise = target - geometry.base;
    if (rise <= 0) return [];
    const value = degrees(Math.atan2(rise, distance));
    if (value < MIN_DRAGGED_PITCH_DEGREES || value > MAX_DRAGGED_PITCH_DEGREES) return [];
    return [{ value, label: `Meets ${other.name}`, guide: guideAt(from, to, elevation + fasciaBottom) }];
  });
  const others = (geometry.roof.building?.roofs ?? [])
    .filter((other) => other !== geometry.roof)
    .flatMap((other) => {
      const pitches = new Set(
        other.edges.filter((edge) => edge.type !== "gable").map((edge) => Math.round(other.pitch(edge) * 1e6) / 1e6),
      );
      return [...pitches].map((value) => ({ value, label: `Same as ${other.name}` }));
    });
  return [...meets, ...others];
};

/**
 * The eaves heights, in metres above the level's floor, that an eaves handle snaps to, besides whole centimetres: the
 * height without one of its own, which is the level above's floor or the highest that lets the soffit fit under trusses,
 * and where the plane's highest point under another
 * roof's eaves meets the bottom of that roof's fascia, at the plane's pitch.
 */
export const eavesSnaps = (geometry: RoofGeometry, face: RoofFace, elevation: number): RoofSnap[] => {
  const slope = 1 / face.speed;
  const meets = meetingsOver(geometry, face).map(({ other, distance, target, from, to, fasciaBottom }) => ({
    value: target - distance * slope,
    label: `Meets ${other.name}`,
    guide: guideAt(from, to, elevation + fasciaBottom),
  }));
  const { level, placedEavesHeight } = geometry.roof;
  const lowered = placedEavesHeight.metres < level.height.metres;
  return [
    { value: placedEavesHeight.metres, label: lowered ? "Highest for the soffit" : "Level above's floor" },
    ...meets,
  ];
};

/** A dragged value, snapped as it is set. */
export type Snapped = { value: number; snap?: RoofSnap };

/**
 * Snaps a dragged value: to the nearest snap or step whose handle would be within `pixels` of where the value puts it on
 * screen, named snaps first, or else to `round`, the precision it is kept at.
 */
export const snapValue = (
  raw: number,
  snaps: readonly RoofSnap[],
  step: number,
  round: number,
  screenAt: (value: number) => THREE.Vector2 | undefined,
  pixels: number,
): Snapped => {
  const here = screenAt(raw);
  const rounded = Math.round(raw / round) * round;
  if (!here) return { value: rounded };
  const near = (value: number) => {
    const there = screenAt(value);
    return there ? there.distanceTo(here) : Infinity;
  };
  const named = snaps
    .map((snap) => ({ snap, distance: near(snap.value) }))
    .filter(({ distance }) => distance <= pixels)
    .sort((a, b) => a.distance - b.distance)[0];
  if (named) return { value: named.snap.value, snap: named.snap };
  const stepped = Math.round(raw / step) * step;
  return near(stepped) <= pixels ? { value: stepped } : { value: rounded };
};

/** The step a pitch snaps to: half degrees under 5°, whole degrees above. */
export const pitchStep = (pitch: number) => (pitch < 5 ? 0.5 : 1);
