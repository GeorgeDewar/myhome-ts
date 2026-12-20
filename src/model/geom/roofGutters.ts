import type { Gutter } from "../Roof";
import { outlineAt } from "./roofFinishes";
import { segmentParts, type RoofGeometry } from "./roofGeometry";
import type { Vec } from "./roofSkeleton";
import { pointInPolygon } from "./roomPolygon";

/**
 * A roof's gutters, hung on the fascia along its eaves. They are a thin channel, open at the top, of one section swept
 * along each of the eaves, mitred where two eaves meet, and closed by a plate where they stop at a verge or where the
 * roof is cut away. They are drawn level.
 */

/** A point of a gutter's section: how far out from the fascia, and its height above the roof's level's floor. */
export type SectionPoint = { out: number; height: number };

/** A gutter along one of the eaves. */
export type GutterRun = {
  /** Away from the fascia, and along the run from its start to its end, in plan. */
  out: Vec;
  along: Vec;
  /** Where each point of the section is, in plan, at the run's start and end. */
  start: Vec[];
  end: Vec[];
  /** Whether a plate closes the start and the end. */
  stops: [boolean, boolean];
};

export type RoofGutters = {
  /** The outside of the channel, from the top of its back round to the end of the return along its front rim. */
  profile: SectionPoint[];
  /** The closed section of its sheet: the profile, then back along its inside. */
  section: SectionPoint[];
  runs: GutterRun[];
};

/** How thick a gutter's sheet is drawn, in metres. */
export const GUTTER_THICKNESS_METRES = 0.002;
/** How far a gutter's rim is below the top of the fascia. */
export const GUTTER_DROP_METRES = 0.005;
// The return along the front rim
const RETURN_METRES = 0.008;
// Straight pieces along a profile's curve
const CURVE_SEGMENTS = 12;

/** The outside of a gutter from its back's top to its front rim, as [out, up] from the bottom of its back. */
const profileOf = ({ type, width, height }: Gutter): [number, number][] => {
  const w = width.metres;
  const h = height.metres;
  const steps = Array.from({ length: CURVE_SEGMENTS + 1 }, (_, index) => index / CURVE_SEGMENTS);
  const back: [number, number][] = [
    [0, h],
    [0, 0],
  ];
  const rim: [number, number] = [w - Math.min(RETURN_METRES, w / 4), h];
  switch (type) {
    case "box":
      return [...back, [w, 0], [w, h], rim];
    case "quarterRound": {
      const flat = w / 5;
      const curve = steps.map((t): [number, number] => [
        flat + (w - flat) * Math.sin((t * Math.PI) / 2),
        h * (1 - Math.cos((t * Math.PI) / 2)),
      ]);
      return [...back, ...curve, rim];
    }
    case "ogee": {
      // A flat bottom, a small step, and a front that curves out, up, and out again to its rim
      const controls: [number, number][] = [
        [0.61, 0.09],
        [0.91, 0.11],
        [0.72, 0.67],
        [0.95, 0.85],
      ];
      const curve = steps.map((t): [number, number] => {
        const weights = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
        const sum = (axis: 0 | 1) => controls.reduce((total, point, index) => total + point[axis] * weights[index], 0);
        return [w * sum(0), h * sum(1)];
      });
      return [...back, [w * 0.56, 0], [w * 0.56, h * 0.09], ...curve, [w, h * 0.87], [w, h], rim];
    }
  }
};

/** A profile and the same line its sheet's thickness inside it, joined into a closed section. */
const sectionOf = (profile: readonly SectionPoint[]): SectionPoint[] => {
  const outwards = profile.slice(1).map((q, index) => {
    const p = profile[index];
    const length = Math.hypot(q.out - p.out, q.height - p.height);
    return { out: (q.height - p.height) / length, height: (p.out - q.out) / length };
  });
  const inside = profile.map((point, index): SectionPoint => {
    const a = outwards[Math.max(0, index - 1)];
    const b = outwards[Math.min(outwards.length - 1, index)];
    // Where the two sides moved in meet
    const scale = GUTTER_THICKNESS_METRES / (1 + a.out * b.out + a.height * b.height);
    return { out: point.out - (a.out + b.out) * scale, height: point.height - (a.height + b.height) * scale };
  });
  return [...profile, ...inside.toReversed()];
};

/** A roof's gutters, or undefined if it has none. */
export const roofGutters = (geometry: RoofGeometry): RoofGutters | undefined => {
  const gutter = geometry.roof.gutter();
  if (!gutter) return undefined;
  const bottom = geometry.base - GUTTER_DROP_METRES - gutter.height.metres;
  const profile = profileOf(gutter).map(([out, up]): SectionPoint => ({ out, height: bottom + up }));
  const section = sectionOf(profile);
  const { outlineLines: lines, cuts } = geometry;
  const eaves = outlineAt(lines, () => 0);
  // The outline with its eaves moved out to each point of the section, whose corners are the mitres
  const moved = section.map(({ out }) => outlineAt(lines, (line) => (line.speed > 0 ? -out : 0)).points);
  if (moved.some((points) => points.length !== eaves.points.length)) return undefined;
  const runs = eaves.sides.flatMap((side, index): GutterRun[] => {
    if (!side || side.line.speed === 0) return [];
    const { line, from, to } = side;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length < 1e-6) return [];
    const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const out = { x: -line.n.x, y: -line.n.y };
    const next = (index + 1) % eaves.points.length;
    const sideBy = (by: number) => eaves.sides[(index + by + eaves.sides.length) % eaves.sides.length];
    const mitred = [-1, 1].map((by) => (sideBy(by)?.line.speed ?? 0) > 0);
    // Just outside the fascia, so that the gutter stops where the fascia does
    const nudged = (point: Vec) => ({ x: point.x + out.x * 1e-3, y: point.y + out.y * 1e-3 });
    const parts = segmentParts(
      nudged(from),
      nudged(to),
      cuts,
      (point) => !cuts.some((cut) => pointInPolygon(point, cut)),
    );
    return parts.map(([a, b]): GutterRun => {
      const square = (fraction: number) =>
        section.map((point) => ({
          x: from.x + along.x * length * fraction + out.x * point.out,
          y: from.y + along.y * length * fraction + out.y * point.out,
        }));
      const whole = [a < 1e-9, b > 1 - 1e-9];
      return {
        out,
        along,
        start: whole[0] ? moved.map((points) => points[index]) : square(a),
        end: whole[1] ? moved.map((points) => points[next]) : square(b),
        stops: [!whole[0] || !mitred[0], !whole[1] || !mitred[1]],
      };
    });
  });
  return { profile, section, runs };
};
