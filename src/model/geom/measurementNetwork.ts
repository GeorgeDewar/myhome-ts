import type { Level } from "../Level";
import type { MeasuredFace, MeasuredSpan, Measurement } from "../Measurement";
import type { Wall } from "../Wall";
import { canMeasureBetween, dot, lineOf, linkedWalls, spanInPlan, startCorner, type StartCorner } from "./measurements";

type Point = { x: number; y: number };

/** How far out the thickness of a wall is taken to be, either way, in millimetres, until measured defaults say. */
export const THICKNESS_TOLERANCE_MM = 3;

// Less than this is rounding
const NOTHING = 1e-9;

type Matrix = number[][];

const invert = (matrix: Matrix): Matrix | undefined => {
  const size = matrix.length;
  const rows = matrix.map((row, index) => [...row, ...row.map((_, column) => (column === index ? 1 : 0))]);
  for (let column = 0; column < size; column++) {
    let pivot = column;
    for (let row = column; row < size; row++) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    }
    if (Math.abs(rows[pivot][column]) < 1e-12) return undefined;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const scale = rows[column][column];
    rows[column] = rows[column].map((value) => value / scale);
    for (let row = 0; row < size; row++) {
      const factor = rows[row][column];
      if (row !== column && factor !== 0) {
        rows[row] = rows[row].map((value, index) => value - factor * rows[column][index]);
      }
    }
  }
  return rows.map((row) => row.slice(size));
};

/** A distance between two places, `value` being how much further apart they should be than they are. */
export type Link<Node> = { from: Node; to: Node; value: number; tolerance: number };

/**
 * Places that links tie to one that stays still, put where they agree with all the links as well as they can. Where links
 * disagree, each gives way in proportion to the square of its tolerance, so equal ones share the difference evenly
 * (weighted least squares). Links to places that nothing ties to the still one are left out, as is a zero tolerance, which
 * counts as half a millimetre.
 */
export const solveLinks = <Node>(still: Node, links: readonly Link<Node>[]) => {
  const tied = new Set([still]);
  for (const node of tied) {
    for (const { from, to } of links) {
      if (from === node) tied.add(to);
      else if (to === node) tied.add(from);
    }
  }
  const nodes = [...tied].slice(1);
  const index = new Map(nodes.map((node, at) => [node, at]));
  const used = links.filter(({ from, to }) => tied.has(from) && from !== to);
  const weight = ({ tolerance }: Link<Node>) => 1 / Math.max(tolerance, 0.5) ** 2;
  const normal: Matrix = nodes.map(() => nodes.map(() => 0));
  const wanted = nodes.map(() => 0);
  for (const link of used) {
    const [from, to] = [index.get(link.from), index.get(link.to)];
    const by = weight(link);
    if (from !== undefined) {
      normal[from][from] += by;
      wanted[from] -= by * link.value;
    }
    if (to !== undefined) {
      normal[to][to] += by;
      wanted[to] += by * link.value;
    }
    if (from !== undefined && to !== undefined) {
      normal[from][to] -= by;
      normal[to][from] -= by;
    }
  }
  const covariance = invert(normal) ?? [];
  const shifts = covariance.map((row) => row.reduce((sum, value, at) => sum + value * wanted[at], 0));
  const shift = (node: Node) => shifts[index.get(node) ?? -1] ?? 0;
  /** How the errors of two places go together, in square millimetres; for one with itself, its error squared. */
  const shared = (a: Node, b: Node) => {
    const [first, second] = [index.get(a), index.get(b)];
    return first === undefined || second === undefined ? 0 : covariance[first][second];
  };
  /** The same for the distances two links are of. */
  const sharedByLinks = (a: Pick<Link<Node>, "from" | "to">, b: Pick<Link<Node>, "from" | "to">) =>
    shared(a.to, b.to) - shared(a.to, b.from) - shared(a.from, b.to) + shared(a.from, b.from);
  return {
    nodes,
    used,
    tied: (node: Node) => tied.has(node),
    shift,
    shared,
    sharedByLinks,
    weight,
    /** How far from a link's value the places end up. */
    left: (link: Link<Node>) => link.value - (shift(link.to) - shift(link.from)),
    /** How much of a link is checked by the others, from 0 for one that nothing else checks to nearly 1. */
    checked: (link: Link<Node>) => Math.max(0, 1 - sharedByLinks(link, link) * weight(link)),
  };
};

/** Something measured across the plan, or being measured, as a link between lines of walls. */
export type MeasuredLink = Link<Wall> & { span: MeasuredSpan; measurement?: Measurement };

/** One way that walls are measured: towards the normal of one of the start corner's walls. */
export type Direction = { wall: Wall; towards: Point };

export const directionOf = (wall: Wall): Direction => {
  const { normal } = lineOf(wall);
  // Right or down in plan, whichever way the wall was drawn
  const side = normal.x + normal.y < 0 ? -1 : 1;
  return { wall, towards: { x: normal.x * side, y: normal.y * side } };
};

/** A measured distance as a link between the lines its walls are on, or undefined when it isn't in that direction. */
export const linkOf = (
  { wall, towards }: Direction,
  line: (wall: Wall) => Wall,
  span: MeasuredSpan,
  distance: number,
  tolerance: number,
  measurement?: Measurement,
): MeasuredLink | undefined => {
  if (span.from.wall === span.to.wall || !canMeasureBetween(wall, span.from.wall)) return undefined;
  const found = spanInPlan(span);
  if (!found) return undefined;
  const plan = found.across * 1000 * Math.sign(dot(found.normal, towards));
  const value = Math.sign(plan || 1) * distance - plan;
  return { from: line(span.from.wall), to: line(span.to.wall), value, tolerance, span, measurement };
};

/** A level's measurements in one direction. */
export const linksOf = (level: Level, direction: Direction, line: (wall: Wall) => Wall, except?: Measurement) =>
  level.measurements.flatMap(
    (item) => (item !== except && linkOf(direction, line, item, item.distance, item.tolerance, item)) || [],
  );

/** Which side of its wall a face is on, along a direction: 1 for the far side and -1 for the near one. */
const sideOf = ({ wall, face }: MeasuredFace, towards: Point) =>
  Math.sign(dot(lineOf(wall).normal, towards)) * (face === "A" ? 1 : -1);

/** How accurate the walls in one direction are, as likely errors in millimetres. */
export type DirectionAccuracy = {
  direction: Direction;
  /** The likely error of each line of walls, measured from the start corner, and the largest. */
  lines: Map<Wall, number>;
  worst: { line: Wall; error: number } | undefined;
  /**
   * What another measurement would do: the largest error with it, how much smaller errors would be overall (0 to 1), and
   * by how much in all, in square millimetres.
   */
  withSpan: (span: MeasuredSpan, tolerance: number) => { worst: number; gain: number; saved: number };
};

/**
 * The likely error of each line of walls that measurements tie to the start corner. A line is measured from one face to
 * another, and the thickness of the wall between the two faces of a line has an error too, so each face is a place, tied
 * to the middle of its line.
 */
export const directionAccuracy = (
  level: Level,
  direction: Direction,
  /** Measurements to take as made as well, in the same direction. */
  extra: readonly { span: MeasuredSpan; tolerance: number }[] = [],
): DirectionAccuracy => {
  const { line } = linkedWalls(level, () => false);
  const links = linksOf(level, direction, line);
  const places = new Map<string, Wall>();
  const middle = (wall: Wall) => {
    const key = `${wall.id} middle`;
    places.set(key, wall);
    return key;
  };
  const place = (face: MeasuredFace) => {
    const wall = line(face.wall);
    const key = `${wall.id} ${sideOf(face, direction.towards)} ${face.surface}`;
    places.set(key, wall);
    return key;
  };
  const measured: Link<string>[] = [...links, ...extra].map(({ span, tolerance }) => ({
    from: place(span.from),
    to: place(span.to),
    value: 0,
    tolerance,
  }));
  // Half of the wall's error is on each side of its middle
  const half = (key: string): Link<string> => ({
    from: middle(places.get(key)!),
    to: key,
    value: 0,
    tolerance: THICKNESS_TOLERANCE_MM / Math.SQRT2,
  });
  const faces = [...places.keys()];
  const start = line(direction.wall);
  // The face of the start corner's wall that is measured from most
  const uses = (key: string) => measured.filter(({ from, to }) => from === key || to === key).length;
  const [still] = faces.filter((key) => places.get(key) === start).sort((a, b) => uses(b) - uses(a));
  const solved = solveLinks(still ?? middle(start), [...measured, ...faces.map(half)]);

  /** The least error of the faces of each line, which is as well as anything about it is known. */
  const errors = (squared: (key: string) => number) => {
    const lines = new Map<Wall, number>();
    for (const key of solved.nodes) {
      const wall = places.get(key)!;
      if (wall === start || key.endsWith(" middle")) continue;
      lines.set(wall, Math.min(lines.get(wall) ?? Infinity, Math.sqrt(Math.max(0, squared(key)))));
    }
    return lines;
  };
  const lines = errors((key) => solved.shared(key, key));
  const [worst] = [...lines].sort(([, a], [, b]) => b - a);
  return {
    direction,
    lines,
    worst: worst && { line: worst[0], error: worst[1] },
    withSpan: (span, tolerance) => {
      // A face not measured to before is as good as the middle of its line, and half the wall's error besides
      let extra = tolerance ** 2;
      const known = (face: MeasuredFace) => {
        const key = place(face);
        if (key === still || solved.nodes.includes(key)) return key;
        extra += THICKNESS_TOLERANCE_MM ** 2 / 2;
        return middle(line(face.wall));
      };
      const [from, to] = [known(span.from), known(span.to)];
      if (!solved.tied(from) || !solved.tied(to)) return { worst: worst?.[1] ?? 0, gain: 0, saved: 0 };
      const link = { from, to };
      const total = extra + solved.sharedByLinks(link, link);
      const after = errors((key) => {
        const together = solved.shared(key, to) - solved.shared(key, from);
        return solved.shared(key, key) - together ** 2 / total;
      });
      const sum = (values: Iterable<number>) => [...values].reduce((all, value) => all + value ** 2, 0);
      const [before, left] = [sum(lines.values()), sum(after.values())];
      return {
        worst: Math.max(0, ...after.values()),
        gain: before < NOTHING ? 0 : 1 - Math.sqrt(left / before),
        saved: before - left,
      };
    },
  };
};

export type ThicknessCheck = {
  exterior: boolean;
  /** In the plan, finished on both sides, in millimetres. */
  thickness: number;
  /** How much of that is the wall itself, without what covers it, or undefined when they differ. */
  framing?: number;
  /** How much thicker than that the measurements say, and how far out that could be; undefined when nothing tests it. */
  found?: { difference: number; tolerance: number; checks: number };
};

/**
 * What the measurements say about how thick walls are. Those alike share a thickness, which shows where measurements
 * through walls and between them disagree. One kind at a time, the others being taken as right.
 */
const checkThicknesses = (level: Level, directions: readonly Direction[]): ThicknessCheck[] => {
  const { line } = linkedWalls(level, () => false);
  const kindOf = (wall: Wall) => {
    const exterior = wall.isFaceExterior("A") || wall.isFaceExterior("B");
    const thickness = Math.round((wall.finishedOffset("A") + wall.finishedOffset("B")) * 1000);
    return { exterior, thickness, key: `${exterior} ${thickness}` };
  };
  const solved = directions.map((direction) => {
    const start = line(direction.wall);
    return { direction, network: solveLinks<Wall>(start, linksOf(level, direction, line)) };
  });
  const kinds = new Map<string, ReturnType<typeof kindOf> & { framings: Set<number> }>();
  // Only walls measured on both sides have their thickness in the plan's sums
  for (const { direction, network } of solved) {
    const sides = new Map<Wall, Set<number>>();
    for (const { span } of network.used as MeasuredLink[]) {
      for (const face of [span.from, span.to]) {
        if (face.surface === "core" || face.wall.glazed) continue;
        const wall = line(face.wall);
        sides.set(wall, (sides.get(wall) ?? new Set()).add(sideOf(face, direction.towards)));
        if (sides.get(wall)!.size > 1) {
          const kind = kindOf(face.wall);
          const framings = kinds.get(kind.key)?.framings ?? new Set();
          kinds.set(kind.key, { ...kind, framings: framings.add(face.wall.width.toJson()) });
        }
      }
    }
  }
  return [...kinds.values()].map(({ exterior, thickness, key, framings }) => {
    const kind = { exterior, thickness, framing: framings.size === 1 ? [...framings][0] : undefined };
    let information = 0;
    let evidence = 0;
    let checks = 0;
    for (const { direction, network } of solved) {
      const used = network.used as MeasuredLink[];
      // How much further apart the plan would have each measurement's faces if these walls were a millimetre thicker
      const effect = ({ span }: MeasuredLink) => {
        const end = (face: MeasuredFace) =>
          face.surface === "finished" && kindOf(face.wall).key === key ? sideOf(face, direction.towards) / 2 : 0;
        return end(span.to) - end(span.from);
      };
      const effects = used.map(effect);
      // What is left of that once the walls have moved to suit it
      const after = used.map(
        (link, index) =>
          effects[index] -
          used.reduce(
            (sum, other, at) => sum + network.sharedByLinks(link, other) * network.weight(other) * effects[at],
            0,
          ),
      );
      const seen = used.map((link, index) => network.weight(link) * after[index] * effects[index]);
      const total = seen.reduce((sum, value) => sum + value, 0);
      if (total < 1e-6) continue;
      information += total;
      evidence += used.reduce((sum, link, index) => sum + network.weight(link) * after[index] * link.value, 0);
      checks += Math.round(
        used.reduce((sum, link, index) => sum + (Math.abs(after[index]) > 1e-6 ? network.checked(link) : 0), 0),
      );
    }
    if (information === 0) return kind;
    const found = { difference: evidence / information, tolerance: 1 / Math.sqrt(information), checks };
    return { ...kind, found };
  });
};

export type MeasurementAccuracy = {
  corner: StartCorner;
  directions: DirectionAccuracy[];
  /** How many measurements there are between walls, and how many more than it takes to place the walls. */
  measurements: number;
  checks: number;
  /** The most that any measurement differs from what the others say it should be, in millimetres. */
  disagreement: number;
  thicknesses: ThicknessCheck[];
};

/** How well a level's measurements agree and how accurately they place its walls, or undefined without a start corner. */
export const measurementAccuracy = (level: Level): MeasurementAccuracy | undefined => {
  const corner = startCorner(level);
  if (!corner) return undefined;
  const { line } = linkedWalls(level, () => false);
  const directions = corner.walls.map(directionOf);
  const networks = directions.map((direction) =>
    solveLinks<Wall>(line(direction.wall), linksOf(level, direction, line)),
  );
  const apart = networks.flatMap((network) =>
    network.used.flatMap((link) => {
      const checked = network.checked(link);
      return checked < 1e-6 ? [] : [Math.abs(network.left(link)) / checked];
    }),
  );
  return {
    corner,
    directions: directions.map((direction) => directionAccuracy(level, direction)),
    measurements: networks.reduce((sum, { used }) => sum + used.length, 0),
    checks: networks.reduce((sum, { used, nodes }) => sum + used.length - nodes.length, 0),
    disagreement: Math.max(0, ...apart),
    thicknesses: checkThicknesses(level, directions),
  };
};
