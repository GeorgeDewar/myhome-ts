/** How far a dragged room label may be from where the plan puts it, in millimetres (agreed 2026-12-22). */
export const LABEL_TOLERANCE_MM = 20;
/** How far each end of a wall may be from where the plan puts it either way, as it is placed by measurements with error in them. */
export const WALL_TOLERANCE_MM = 6;
/** How far the location may differ in degrees, about 0.1mm on the ground, for rounding when it's worked out. */
export const GEOREFERENCE_TOLERANCE_DEGREES = 1e-9;

/** How far a material's plain colour may be from the plan's in red, green or blue, as its texture is made again. */
export const PLAIN_COLOUR_TOLERANCE = 8;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const isObject = (value: unknown): value is { [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const show = (value: unknown) => (value === undefined ? "nothing" : JSON.stringify(value));

/** Whether two lists of a room's walls go round the same walls, from wherever and in either direction. */
const sameRing = (expected: Json[], actual: Json[]) => {
  if (expected.length !== actual.length) return false;
  const key = (item: Json) => JSON.stringify(item);
  const wanted = expected.map(key).join("|");
  const keys = actual.map(key);
  for (const order of [keys, [...keys].reverse()]) {
    for (let start = 0; start < order.length; start++) {
      if ([...order.slice(start), ...order.slice(0, start)].join("|") === wanted) return true;
    }
  }
  return false;
};

/**
 * The differences between the plan expected and the plan the app saved, each naming where it is, as in
 * `buildings[0].levels[1].walls[3].end: expected [1, 2], got [1, 3]`. Everything must match exactly, with these
 * exceptions: a room may list its walls from another wall or the other way round, as the Room tool chooses where to
 * start; a room label may be up to `LABEL_TOLERANCE_MM` from its place, as it's dragged; the ends of
 * walls may be up to `WALL_TOLERANCE_MM` out, as they are measured; the location may differ by rounding; and a
 * material's texture is made again from its picture, so its file has another name and its plain colour is only near.
 */
export function planDifferences(expected: unknown, actual: unknown, path = ""): string[] {
  const differ = () => [`${path || "(plan)"}: expected ${show(expected)}, got ${show(actual)}`];
  if (/\.rooms\[\d+\]\.walls$/.test(path) && Array.isArray(expected) && Array.isArray(actual)) {
    return sameRing(expected, actual) ? [] : differ();
  }
  if (/\.label\.position$/.test(path) && Array.isArray(expected) && Array.isArray(actual)) {
    const [ex, ey] = expected as number[];
    const [ax, ay] = actual as number[];
    return Math.hypot(ax - ex, ay - ey) <= LABEL_TOLERANCE_MM ? [] : differ();
  }
  if (/\.walls\[\d+\]\.(start|end)$/.test(path) && Array.isArray(expected) && Array.isArray(actual)) {
    const near = (actual as number[]).every(
      (value, axis) => Math.abs(value - (expected as number[])[axis]) <= WALL_TOLERANCE_MM,
    );
    return near ? [] : differ();
  }
  if (/^\.georeference\.(latitude|longitude|bearing)$/.test(path)) {
    return typeof expected === "number" &&
      typeof actual === "number" &&
      Math.abs(expected - actual) <= GEOREFERENCE_TOLERANCE_DEGREES
      ? []
      : differ();
  }
  if (/^\.materials\[\d+\]\.texture\.file$/.test(path)) {
    const type = (file: unknown) => /^([a-z]+)-[0-9a-f]{8}\.jpg$/.exec(String(file))?.[1];
    return type(expected) !== undefined && type(expected) === type(actual) ? [] : differ();
  }
  if (/^\.materials\[\d+\]\.plainColour$/.test(path) && typeof expected === "string" && typeof actual === "string") {
    const channels = (colour: string) => [0, 2, 4].map((at) => parseInt(colour.slice(at, at + 2), 16));
    const [wanted, got] = [channels(expected), channels(actual)];
    return wanted.every((value, index) => Math.abs(value - got[index]) <= PLAIN_COLOUR_TOLERANCE) ? [] : differ();
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const differences: string[] = [];
    for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
      differences.push(...planDifferences(expected[index], actual[index], `${path}[${index}]`));
    }
    return differences;
  }
  if (isObject(expected) && isObject(actual)) {
    const keys = [...new Set([...Object.keys(expected), ...Object.keys(actual)])];
    return keys.flatMap((key) => planDifferences(expected[key], actual[key], `${path}.${key}`));
  }
  return Object.is(expected, actual) ? [] : differ();
}
