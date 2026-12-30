/**
 * Finding how far to turn a straightened floor for the lines of its pattern, such as the joints between tiles, to lie
 * square. Along the direction of the joints, the average lightness of each line across the floor varies the most.
 */
import { floorPicture, overlaps, type StraightenedPhoto, type XY } from "./photoTexture";

export type FoundTurn = {
  /** How far to turn the floor clockwise, to a tenth of a degree. */
  degrees: number;
  /** A place near the middle where two of the lines cross, as parts of the view across and down before it is turned. */
  crossing: XY;
};

/** Places on the floor, in pixels from the middle of the view, and how much lighter each is than what is around it. */
type Samples = { width: number; height: number; x: Float32Array; y: Float32Array; value: Float32Array };

// A small picture to try every angle on, and a larger one for those near the best
const SMALL_PX = 350;
const LARGE_PX = 600;
const DEGREES = 45;
const STEP = 0.25;
const NEAR_DEGREES = 1;
// Residual slant can have the lines each way at slightly different angles
const AGREEING_DEGREES = 3;
// How many times stronger than at other angles the lines have to be, each way and as the two multiplied. A carpet's pile
// has faint lines one way, and joints can be fainter one way than the other
const LEAST_CLEAR = 1.2;
const LEAST_CLEAR_TOGETHER = 3;
// How much lighter or darker a place can count as, so that a glare or a shadow doesn't count more than the joints
const MOST_VALUE = 14;

/** Leaves out the paper, and what isn't in the photo. */
const samplesOf = (straightened: StraightenedPhoto, maximum: number, isTileMarked: boolean): Samples => {
  const { view, marked } = straightened;
  const { width, height, data } = floorPicture(straightened, maximum);
  const scale = view.width / width;
  const isFloor = new Uint8Array(width * height);
  const lightness = new Float32Array(width * height);
  const margin = Math.max(marked.width, marked.height) / 25;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = row * width + column;
      const place = { x: view.x + column * scale, y: view.y + row * scale, width: scale, height: scale };
      if (data[at * 4 + 3] === 0 || (!isTileMarked && overlaps(place, marked, margin))) continue;
      isFloor[at] = 1;
      lightness[at] = (data[at * 4] + data[at * 4 + 1] + data[at * 4 + 2]) / 3;
    }
  }
  // Sums of all that is above and to the left, which give the average around each place
  const sums = new Float64Array((width + 1) * (height + 1));
  const counts = new Float64Array((width + 1) * (height + 1));
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = row * width + column;
      const to = (row + 1) * (width + 1) + column + 1;
      for (const [totals, value] of [
        [sums, lightness[at]],
        [counts, isFloor[at]],
      ] as const) {
        // prettier-ignore
        totals[to] = value + totals[to - 1] + totals[to - width - 1] - totals[to - width - 2];
      }
    }
  }
  const around = Math.max(3, Math.round(maximum / 80));
  const [x, y, value]: number[][] = [[], [], []];
  for (let row = around; row < height - around; row++) {
    for (let column = around; column < width - around; column++) {
      const at = row * width + column;
      const [top, left] = [(row - around) * (width + 1), column - around];
      const [bottom, right] = [(row + around + 1) * (width + 1), column + around + 1];
      const inBox = (totals: Float64Array) =>
        totals[bottom + right] - totals[bottom + left] - totals[top + right] + totals[top + left];
      // Not beside an edge, which would look like a line
      if (inBox(counts) < (2 * around + 1) ** 2) continue;
      const difference = lightness[at] - inBox(sums) / inBox(counts);
      x.push(column - width / 2);
      y.push(row - height / 2);
      value.push(Math.min(MOST_VALUE, Math.max(-MOST_VALUE, difference)));
    }
  }
  return { width, height, x: Float32Array.from(x), y: Float32Array.from(y), value: Float32Array.from(value) };
};

/**
 * How strongly each line across the floor stands out, by how far it is from the middle, where that is `a` times x and
 * `b` times y. Only every so many places are used.
 */
const lineStrengths = ({ width, height, x, y, value }: Samples, a: number, b: number, every: number) => {
  const reach = Math.ceil(Math.hypot(width, height) / 2) + 1;
  const sums = new Float32Array(reach * 2);
  const counts = new Float32Array(reach * 2);
  for (let index = 0; index < value.length; index += every) {
    const line = Math.floor(x[index] * a + y[index] * b + reach);
    sums[line] += value[index];
    counts[line]++;
  }
  // As grain adds up to the square root of how many there are, this doesn't favour long lines or short ones
  return { reach, strengths: sums.map((sum, line) => (counts[line] < 20 ? 0 : sum ** 2 / counts[line])) };
};

const mean = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** How far each place is along and down the floor once it is turned, as what to multiply its x and y by. */
const directions = (degrees: number) => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return { across: [cos, -sin], down: [sin, cos] } as const;
};

const tryAngles = (samples: Samples, from: number, to: number, step: number, every: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, index) => {
    const degrees = from + index * step;
    const { across, down } = directions(degrees);
    const strength = ([a, b]: readonly [number, number]) => mean(lineStrengths(samples, a, b, every).strengths);
    return { degrees, across: strength(across), down: strength(down) };
  });

type Tried = ReturnType<typeof tryAngles>;
const bestOf = (tried: Tried) =>
  tried.reduce((best, next) => (next.across + next.down > best.across + best.down ? next : best)).degrees;

/** How many times stronger lines one way are near an angle than they usually are. */
const clearness = (tried: Tried, way: "across" | "down", degrees: number) => {
  const usual = tried.map((each) => each[way]).sort((a, b) => a - b)[tried.length >> 1];
  const near = tried.filter((each) => Math.abs(each.degrees - degrees) <= AGREEING_DEGREES);
  return Math.max(...near.map((each) => each[way])) / Math.max(usual, 1e-6);
};

/** Where the strongest line each way near the middle crosses the other. */
const crossingNearMiddle = (samples: Samples, degrees: number): XY => {
  const { width, height } = samples;
  const { across, down } = directions(degrees);
  const [u, v] = [across, down].map(([a, b]) => {
    const { reach, strengths } = lineStrengths(samples, a, b, 1);
    const most = Math.round(Math.min(width, height) * 0.2);
    const near = [...strengths.subarray(reach - most, reach + most + 1)];
    return near.indexOf(Math.max(...near)) - most + 0.5;
  });
  // Back to before it was turned
  return [(u * across[0] + v * down[0]) / width + 0.5, (u * across[1] + v * down[1]) / height + 0.5];
};

/** How far to turn the floor to suit its lines, or undefined if they aren't clear enough to be sure of. */
export const findTurn = (straightened: StraightenedPhoto, isTileMarked: boolean): FoundTurn | undefined => {
  const tried = tryAngles(samplesOf(straightened, SMALL_PX, isTileMarked), -DEGREES, DEGREES, STEP, 2);
  const rough = bestOf(tried);
  const [across, down] = [clearness(tried, "across", rough), clearness(tried, "down", rough)];
  if (Math.min(across, down) < LEAST_CLEAR || across * down < LEAST_CLEAR_TOGETHER) return undefined;
  const samples = samplesOf(straightened, LARGE_PX, isTileMarked);
  const degrees = bestOf(tryAngles(samples, rough - NEAR_DEGREES, rough + NEAR_DEGREES, 0.1, 2));
  return {
    degrees: Math.min(DEGREES, Math.max(-DEGREES, Math.round(degrees * 10) / 10)),
    crossing: crossingNearMiddle(samples, degrees),
  };
};
