import type { Level } from "../Level";
import { spanName } from "../itemNames";
import type { JsonPosition } from "../json/Document";
import type { MeasuredSpan, Measurement } from "../Measurement";
import type { Wall } from "../Wall";
import type { LineChange } from "./lineMove";
import { directionOf, linkOf, linksOf, solveLinks, type MeasuredLink } from "./measurementNetwork";
import {
  fitToMeasurement,
  linkedWalls,
  measurementHolds,
  moveWalls,
  startCorner,
  withinTolerance,
  type FitChoice,
  type MeasurementFit,
  type OpeningAdjustment,
} from "./measurements";

/** Names measurements for a message, up to three of them. */
const listed = (names: readonly string[]) =>
  names.length > 3 ? `${names.slice(0, 2).join("; ")}; or ${names.length - 2} others` : names.join("; or ");

/**
 * Works out how to share the difference between a measurement and those that already place its walls. All the measurements
 * that check each other share it, and only walls move, with those that depend on them. Refused when one would be left out
 * by more than its tolerance, as then the figure is likelier to be wrong than each of them a little out.
 */
export const spreadDifference = (
  level: Level,
  span: MeasuredSpan,
  distance: number,
  tolerance: number,
  except?: Measurement,
): MeasurementFit => {
  const { line } = linkedWalls(level, () => false);
  const direction = directionOf(span.from.wall);
  const added = linkOf(direction, line, span, distance, tolerance);
  if (!added) return { ok: false, error: "These walls aren't parallel." };
  const links = [...linksOf(level, direction, line, except), added];
  const start = startCorner(level)?.walls.map(line) ?? [];
  const reached = solveLinks<Wall>(added.from, links);
  const still = start.find(reached.tied) ?? added.from;
  const network = solveLinks<Wall>(still, links);

  // Those that check this one, directly or through others. Any other difference was left as it is on purpose.
  const candidates = network.used as MeasuredLink[];
  const coupled = (a: MeasuredLink, b: MeasuredLink) =>
    Math.abs(network.sharedByLinks(a, b)) * Math.sqrt(network.weight(a) * network.weight(b)) > 1e-6;
  const loop = new Set<MeasuredLink>([added]);
  for (const link of loop) {
    for (const other of candidates) if (network.checked(other) > 1e-6 && coupled(link, other)) loop.add(other);
  }
  if (loop.size === 1) return { ok: false, error: "No other measurement checks this one." };
  const settled = solveLinks<Wall>(
    still,
    candidates.map((link) => (loop.has(link) ? link : { ...link, value: 0 })),
  );
  const shifts = new Map(settled.nodes.map((node) => [node, Math.round(settled.shift(node))]));
  const left = (link: MeasuredLink) => link.value - ((shifts.get(link.to) ?? 0) - (shifts.get(link.from) ?? 0));
  const fits = [...loop].every((link) => withinTolerance(left(link), 0, link.tolerance));
  if (!fits) {
    const doubt = (link: MeasuredLink) =>
      Math.abs(settled.left(link)) * Math.sqrt(settled.weight(link) / Math.max(settled.checked(link), 1e-6));
    const most = Math.max(...[...loop].map(doubt));
    // In a single loop, there is no telling which is wrong
    const doubtful = [...loop].filter((link) => doubt(link) > most * 0.99);
    const name = (link: MeasuredLink) =>
      link === added ? "this one" : `${spanName(link.span)} (${link.measurement!.distance})`;
    return {
      ok: false,
      error: `Some would be out by more than their tolerance. Measure again: ${listed(doubtful.map(name))}.`,
    };
  }

  const { towards } = direction;
  const moves = new Map<Wall, JsonPosition>();
  for (const wall of level.walls) {
    const by = shifts.get(line(wall)) ?? 0;
    if (by !== 0) moves.set(wall, [Math.round(towards.x * by) + 0, Math.round(towards.y * by) + 0]);
  }
  const result = moveWalls(level, moves);
  if (!result.ok) return result;
  return {
    ...result,
    kind: "spread",
    moving: [...moves.keys()],
    measurements: loop.size,
    most: Math.max(...[...loop].map((link) => Math.abs(left(link)))),
    furthest: Math.max(0, ...[...shifts.values()].map(Math.abs)),
  };
};

/** What fitting all of a level's walls to its measurements does. */
export type WallsFit =
  | {
      ok: true;
      changes: LineChange[];
      adjusted: OpeningAdjustment[];
      /** How far the wall that moves the most does, in millimetres; 0 when they fit as they are. */
      furthest: number;
      /** Measurements that the plan would still be out from by more than their tolerance. */
      out: Measurement[];
      /** Those left out as mistakes, with how far they are from what the others say, in millimetres. */
      mistakes: { measurement: Measurement; by: number }[];
    }
  | { ok: false; error: string };

// How many times its own likely error a measurement has to be from what the others say to be a mistake
const MISTAKE = 3;

/** Links without those that are clearly mistakes, worst first, while the others show which one it is. */
const withoutMistakes = (still: Wall, links: readonly MeasuredLink[]) => {
  let kept = [...links];
  const mistakes: { measurement: Measurement; by: number }[] = [];
  for (;;) {
    const network = solveLinks<Wall>(still, kept);
    const doubts = (network.used as MeasuredLink[])
      .flatMap((link) => {
        const checked = network.checked(link);
        if (checked < 1e-6) return [];
        const by = network.left(link) / checked;
        return [{ link, by, doubt: Math.abs(by) * Math.sqrt(checked * network.weight(link)) }];
      })
      .sort((a, b) => b.doubt - a.doubt);
    const [worst, next] = doubts;
    // In a single loop they are all as doubtful as each other, so any of them could be wrong
    if (!worst || worst.doubt < MISTAKE || (next && next.doubt > worst.doubt * 0.99)) return { network, mistakes };
    kept = kept.filter((link) => link !== worst.link);
    mistakes.push({ measurement: worst.link.measurement!, by: worst.by });
  }
};

// Half a millimetre stays, so that fitting walls again never moves them back and forth
const wholeShift = (shift: number) => Math.sign(shift) * Math.max(0, Math.ceil(Math.abs(shift) - 0.5 - 1e-6));

/**
 * Works out how to move all the walls that measurements tie to the start corner so that they fit all of them as well as
 * they can, as after changing how thick walls are. Where measurements disagree a little, they share the difference. One
 * that the others clearly show to be a mistake is left out, so that it doesn't move walls that the others place well.
 */
export const fitWalls = (level: Level): WallsFit => {
  const corner = startCorner(level);
  if (!corner) return { ok: false, error: "This floor has no corner to start from." };
  const { line } = linkedWalls(level, () => false);
  const moves = new Map<Wall, JsonPosition>();
  const placed = new Map<Measurement, boolean>();
  const mistakes: { measurement: Measurement; by: number }[] = [];
  let furthest = 0;
  for (const wall of corner.walls) {
    const direction = directionOf(wall);
    const links = linksOf(level, direction, line);
    const { network, mistakes: found } = withoutMistakes(line(wall), links);
    mistakes.push(...found);
    const shift = (node: Wall) => wholeShift(network.shift(node));
    for (const link of links.filter(({ from }) => network.tied(from))) {
      const left = link.value - (shift(link.to) - shift(link.from));
      placed.set(link.measurement!, withinTolerance(left, 0, link.tolerance));
    }
    for (const other of level.walls) {
      const by = shift(line(other));
      if (by === 0) continue;
      furthest = Math.max(furthest, Math.abs(by));
      moves.set(other, [Math.round(direction.towards.x * by) + 0, Math.round(direction.towards.y * by) + 0]);
    }
  }
  const out = level.measurements.filter((measurement) => !(placed.get(measurement) ?? measurementHolds(measurement)));
  const result = moveWalls(level, moves);
  return result.ok ? { ...result, furthest, out, mistakes } : result;
};

/** Works out what to change for the plan to fit a measured distance, by whichever way is chosen. */
export const fitMeasurement = (
  level: Level,
  span: MeasuredSpan,
  { distance, tolerance }: { distance: number; tolerance: number },
  choice: FitChoice,
  except?: Measurement,
): MeasurementFit =>
  choice === "spread"
    ? spreadDifference(level, span, distance, tolerance, except)
    : fitToMeasurement(level, span, distance, choice, except);
