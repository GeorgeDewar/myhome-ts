/**
 * Finding the boards of a floor, real or printed, in an area of it that is clear. The long joints between rows of boards
 * run right across the area and are evenly spaced, so they are found first. Then the ends of the boards are looked for
 * within each row, as lines across all of it or as a change of tone from one board to the next.
 */
import {
  arePointsInPhoto,
  isInPhoto,
  overlaps,
  photoScale,
  sampleFloor,
  solve,
  type FloorArea,
  type Size,
  suggestedArea,
  type StraightenedPhoto,
  type XY,
} from "./photoTexture";

/** Red, green and blue from 0 to 255, by rows. */
export type Picture = { width: number; height: number; values: Float32Array };
/** Part of a board, or all of it, without its joints, running across. */
export type BoardPiece = {
  picture: Picture;
  /** Whether it is all of a board, which can only be told once their length is known. */
  isWhole: boolean;
  /** Its corners on the floor, in order. */
  corners: XY[];
};
export const arrangements = ["random", "half", "third", "aligned"] as const;
/** How far the ends of each row of boards are from those in the row before. */
export type Arrangement = (typeof arrangements)[number];
export type BoardLine = { x1: number; y1: number; x2: number; y2: number };
export type FoundBoards = {
  area: FloorArea;
  /** Whether the boards run down the photo, rather than across it. */
  isDown: boolean;
  /** Millimetres to a pixel of the pieces. */
  scale: number;
  /** In millimetres. */
  boardWidth: number;
  /** The part of the area from the first joint to the last, and how many rows are in it. */
  rows: { area: FloorArea; count: number };
  /** The clear parts of boards, and whole boards. */
  pieces: BoardPiece[];
  /** In millimetres; undefined if there isn't a whole board to measure. */
  boardLength?: number;
  arrangement: Arrangement;
  /** The colour of the joints. */
  joint: readonly number[];
  /** The joints between rows, from one place on the floor to another. */
  joints: BoardLine[];
  /** The ends of boards. */
  ends: BoardLine[];
};

export const LEAST_BOARD_WIDTH_MM = 40;
export const MOST_BOARD_WIDTH_MM = 400;
// Enough for a joint to show, which is a millimetre or two wide
const SCALE = 1;
const MOST_PIXELS = 1.3e6;
// How far to either side of a joint the boards beside it are compared with it
const BESIDE_MM = 6;
const LIGHT_MM = 60;
// How much darker than the boards a joint counts as, at most, as a percentage, so that a dark mark doesn't count more
const MOST_DARK = 12;
// The parts along a joint that are looked at one by one, and how many of them it needn't show in
const PARTS = 9;
const PART_LEFT_OUT = 0.3;
// How much clearer the joints have to be than any other line along the boards
const LEAST_CLEAR = 1.6;
/** How much darker, as a percentage, a place on the end of a board is than the boards beside it. */
const END_DARK = 3;
const END_TONE = 5;
// The part of a row's width that the end of a board has to show across
const LEAST_END = 0.6;
const LEAST_TONE_END = 0.85;
/** Left out beside each joint. */
const TRIM_MM = 3;
const LEAST_PIECE_MM = 120;
// The shortest a whole board can be, in widths of it
const LEAST_LENGTH = 0.9;

/** A single value for each pixel, by rows. */
type Field = { width: number; height: number; values: Float32Array };

const transposed = ({ width, height, values }: Field, channels = 1): Field => {
  const result = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < channels; channel++) {
        result[(x * height + y) * channels + channel] = values[(y * width + x) * channels + channel];
      }
    }
  }
  return { width: height, height: width, values: result };
};

/** The average of the places up to `radius` above and below each place, as many as there are. */
const blurDown = ({ width, height, values }: Field, radius: number): Field => {
  const result = new Float32Array(values.length);
  const sums = new Float64Array(width);
  let [from, to] = [0, 0];
  for (let y = 0; y < height; y++) {
    for (; to < Math.min(height, y + radius + 1); to++) {
      for (let x = 0; x < width; x++) sums[x] += values[to * width + x];
    }
    for (; from < y - radius; from++) {
      for (let x = 0; x < width; x++) sums[x] -= values[from * width + x];
    }
    for (let x = 0; x < width; x++) result[y * width + x] = sums[x] / (to - from);
  }
  return { width, height, values: result };
};

const blurred = (field: Field, radius: number) => transposed(blurDown(transposed(blurDown(field, radius)), radius));

/** The lightness of each place as a percentage of what is around it. */
const relativeLightness = ({ width, height, values }: Picture, scale: number): Field => {
  const lightness = new Float32Array(width * height);
  for (let at = 0; at < lightness.length; at++) {
    lightness[at] = (values[at * 3] + values[at * 3 + 1] + values[at * 3 + 2]) / 3;
  }
  const field = { width, height, values: lightness };
  const around = blurred(field, Math.round(LIGHT_MM / scale)).values;
  return { width, height, values: lightness.map((value, at) => (value / Math.max(around[at], 1)) * 100) };
};

/** How much darker each place is than the places to both sides of it, above and below. */
const darkAcross = (field: Field, scale: number): Field => {
  const { width, height } = field;
  const { values } = blurDown(field, 1);
  const beside = Math.max(2, Math.round(BESIDE_MM / scale));
  const result = new Float32Array(values.length);
  for (let y = beside; y < height - beside; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      const least = Math.min(values[at - beside * width], values[at + beside * width]);
      result[at] = Math.min(MOST_DARK, Math.max(0, least - values[at]));
    }
  }
  return { width, height, values: result };
};

const medianOf = (values: readonly number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

type Rows = { spacing: number; first: number; clear: number };

/** The even spacing of lines down a profile, such as joints between rows, with how clear they are. */
const findRows = (dark: Field, scale: number, boardWidth?: number): Rows | undefined => {
  const { width, height, values } = dark;
  // Each part along the way on its own, with a little to spare for a line that leans
  const parts = Array.from({ length: PARTS }, (_, part) => {
    const [from, to] = [part, part + 1].map((edge) => Math.floor((width * edge) / PARTS));
    const profile = Array.from({ length: height }, (__, y) => {
      let sum = 0;
      for (let x = from; x < to; x++) sum += values[y * width + x];
      return sum / Math.max(1, to - from);
    });
    const usual = medianOf(profile);
    const spare = Math.round(2 / scale);
    return profile.map((_value, y) => Math.max(...profile.slice(Math.max(0, y - spare), y + spare + 1)) - usual);
  });
  // A joint between rows shows in most parts, but the end of a board, or a mark, only in some
  const shown = parts[0].map((_, y) => {
    const inOrder = parts.map((profile) => profile[y]).toSorted((a, b) => a - b);
    return inOrder[Math.floor(PARTS * PART_LEFT_OUT)];
  });
  const lines = shown.map((value, y) => (value + (shown[y - 1] ?? value) + (shown[y + 1] ?? value)) / 3);
  const edge = Math.round(BESIDE_MM / scale) + 2;
  const at = (y: number) => {
    const from = Math.floor(y);
    return lines[from] * (1 - y + from) + (lines[from + 1] ?? lines[from]) * (y - from);
  };
  const least = (boardWidth ? boardWidth * 0.93 : LEAST_BOARD_WIDTH_MM) / scale;
  const most = Math.min((boardWidth ? boardWidth * 1.07 : MOST_BOARD_WIDTH_MM) / scale, height - 2 * edge);
  let best: (Rows & { score: number }) | undefined;
  for (let spacing = least; spacing <= most; spacing += 0.5) {
    for (let first = edge; first < edge + spacing; first += 1.5) {
      const joints: number[] = [];
      for (let y = first; y < height - edge; y += spacing) joints.push(at(y));
      if (joints.length < 2) break;
      const strongest = Math.max(...joints);
      // Nearly all of them have to be there, which they aren't at half the spacing
      if (joints.filter((value) => value > strongest * 0.4).length < joints.length * 0.8) continue;
      const limit = 3 * medianOf(joints);
      const score =
        (joints.reduce((sum, value) => sum + Math.min(value, limit), 0) / joints.length) * Math.sqrt(joints.length);
      if (!best || score > best.score) best = { spacing, first, score, clear: 0 };
    }
  }
  if (!best) return undefined;
  const { spacing, first } = best;
  const [joints, others]: number[][] = [[], []];
  for (let y = edge; y < height - edge; y++) {
    const away = Math.abs(((((y - first) % spacing) + spacing * 1.5) % spacing) - spacing / 2);
    if (away * scale > 8) others.push(lines[y]);
  }
  for (let y = first; y < height - edge; y += spacing) {
    joints.push(Math.max(...lines.slice(Math.max(0, Math.round(y) - 3), Math.round(y) + 4)));
  }
  const rest = others.toSorted((a, b) => a - b)[Math.floor(others.length * 0.97)] ?? 0;
  return { spacing, first, clear: medianOf(joints) / Math.max(rest, 0.15) };
};

/** A joint that may lean a little: how far down it is at the left, and how much further for each pixel across. */
type Joint = { start: number; slope: number };
const downAt = ({ start, slope }: Joint, x: number) => start + slope * x;

/** A part of a field to look in, in pixels. */
type Window = { x: number; y: number; width: number; height: number };

const windowOf = ({ width, values }: Field, { x, y, width: across, height }: Window): Field => {
  const result = new Float32Array(across * height);
  for (let row = 0; row < height; row++) {
    const from = (y + row) * width + x;
    result.set(values.subarray(from, from + across), row * across);
  }
  return { width: across, height, values: result };
};

type Way = { isDown: boolean; dark: Field; window: Window; rows: Rows };

/** The clearest rows of boards, whichever way they run: over the whole field if they are even enough, or else in part of it. */
const clearestRows = (
  fields: readonly { isDown: boolean; dark: Field }[],
  scale: number,
  boardWidth?: number,
  isAnyPart = true,
) => {
  const clearestIn = (places: readonly (readonly [number, number, number])[]) =>
    fields
      .flatMap(({ isDown, dark }) =>
        places.flatMap(([left, top, part]): Way[] => {
          const [x, y] = [Math.floor(left * dark.width), Math.floor(top * dark.height)];
          const window = { x, y, width: Math.floor(dark.width * part), height: Math.floor(dark.height * part) };
          const rows = findRows(windowOf(dark, window), scale, boardWidth);
          return rows && rows.clear >= LEAST_CLEAR ? [{ isDown, dark, window, rows }] : [];
        }),
      )
      .toSorted((a, b) => b.rows.clear - a.rows.clear)[0] as Way | undefined;
  const whole = clearestIn([[0, 0, 1]]);
  // Too little to go by without knowing the width to look for
  if (whole || !boardWidth || !isAnyPart) return whole;
  return clearestIn([[0.25, 0.25, 0.5], [0, 0, 0.5], [0.5, 0, 0.5], [0, 0.5, 0.5], [0.5, 0.5, 0.5]]); // prettier-ignore
};

/**
 * Finds where each joint really is, going out from where the rows were found, as they may not be quite even or level
 * further off.
 */
const followJoints = ({ dark, window, rows }: Way, scale: number): Joint[] => {
  const { width, height, values } = dark;
  const near = Math.max(3, Math.round(Math.min(rows.spacing * 0.06, 9 / scale)));
  /** The darkest line near a place, over a part of the way along. */
  const darkest = (part: number, y: number) => {
    const [from, to] = [part, part + 1].map((edge) => Math.floor((width * edge) / PARTS));
    let best = { down: y, value: 0 };
    for (let down = Math.max(0, Math.round(y) - near); down <= Math.min(height - 1, Math.round(y) + near); down++) {
      let sum = 0;
      for (let x = from; x < to; x++) sum += values[down * width + x];
      const value = sum / (to - from);
      if (value > best.value) best = { down, value };
    }
    return { x: (from + to) / 2, ...best };
  };
  /** The line that most of the places agree on, going by each pair of them. */
  const lineThrough = (points: readonly { x: number; down: number; value: number }[], otherwise: Joint) => {
    let line: (Joint & { score: number }) | undefined;
    for (const a of points) {
      for (const b of points) {
        if (b.x - a.x < width / 3) continue;
        const slope = (b.down - a.down) / (b.x - a.x);
        const start = a.down - slope * a.x;
        const score = points.reduce(
          (sum, { x, down, value }) => sum + value * Math.max(0, 1 - Math.abs(down - start - slope * x) / 2.5),
          0,
        );
        if (!line || score > line.score) line = { start, slope, score };
      }
    }
    return line ?? otherwise;
  };
  const parts = Array.from({ length: PARTS }, (_, part) => part);
  // The joint nearest the middle of where they were found, followed both ways along
  const middle = Math.floor(((window.x + window.width / 2) / width) * PARTS);
  const nearest = Math.floor((window.height / 2 - rows.first) / rows.spacing);
  const level = window.y + rows.first + Math.max(0, nearest) * rows.spacing;
  const places = [darkest(middle, level)];
  for (const step of [1, -1]) {
    let y = places[0].down;
    for (let part = middle + step; part >= 0 && part < PARTS; part += step) {
      const place = darkest(part, y);
      y += (place.down - y) / 2;
      places.push(place);
    }
  }
  const joints = [lineThrough(places, { start: level, slope: 0 })];
  for (const step of [1, -1]) {
    let { spacing } = rows;
    let last = joints[step > 0 ? joints.length - 1 : 0];
    for (;;) {
      const expected: Joint = { start: last.start + step * spacing, slope: last.slope };
      const [left, right] = [downAt(expected, 0), downAt(expected, width)];
      if (Math.min(left, right) < 2 || Math.max(left, right) > height - 3) break;
      const next = lineThrough(
        parts.map((part) => darkest(part, downAt(expected, ((part + 0.5) * width) / PARTS))),
        expected,
      );
      spacing = (spacing + Math.abs(downAt(next, width / 2) - downAt(last, width / 2))) / 2;
      if (step > 0) joints.push(next);
      else joints.unshift(next);
      last = next;
    }
  }
  return joints;
};

/** What is between two joints, straightened, with as many pixels down it as given. */
const rowBetween = ({ width, height, values }: Picture, top: Joint, bottom: Joint, rowHeight: number): Picture => {
  const row = new Float32Array(width * rowHeight * 3);
  for (let x = 0; x < width; x++) {
    const [from, to] = [downAt(top, x), downAt(bottom, x)];
    for (let y = 0; y < rowHeight; y++) {
      const down = Math.min(height - 1.001, Math.max(0, from + ((to - from) * y) / rowHeight));
      const upper = Math.floor(down);
      const part = down - upper;
      for (let channel = 0; channel < 3; channel++) {
        const at = (upper * width + x) * 3 + channel;
        row[(y * width + x) * 3 + channel] = values[at] * (1 - part) + values[at + width * 3] * part;
      }
    }
  }
  return { width, height: rowHeight, values: row };
};

/** Where boards end along a row, in pixels, and how clear a line there is across it at every place. */
const findEnds = (row: Picture, scale: number) => {
  const lightness = relativeLightness(row, scale);
  const { width, height } = lightness;
  // Down each column, for what is above and below a place here to be before and after it
  const dark = darkAcross(transposed(lightness), scale).values;
  const smooth = blurDown(lightness, Math.round(4 / scale)).values;
  const trim = Math.round(5 / scale);
  const count = height - trim * 2;
  const scores = new Float32Array(width);
  const isDark = (x: number, y: number) =>
    dark[(x - 1) * height + y] > END_DARK || dark[x * height + y] > END_DARK || dark[(x + 1) * height + y] > END_DARK;
  const [near, far] = [Math.round(3 / scale), Math.round(16 / scale)];
  const edge = far + 2;
  for (let x = edge; x < width - edge; x++) {
    let line = 0;
    // It may lean a little
    for (let lean = -3; lean <= 3; lean++) {
      let shown = 0;
      for (let y = trim; y < height - trim; y++) {
        if (isDark(x + Math.round((y - height / 2) * lean * 0.01), y)) shown++;
      }
      line = Math.max(line, shown / count);
    }
    let [lighter, darker] = [0, 0];
    if (line > 0.25) {
      for (let y = trim; y < height - trim; y++) {
        let [before, after] = [0, 0];
        for (let by = near; by < far; by++) {
          before += smooth[y * width + x - by];
          after += smooth[y * width + x + by];
        }
        const change = (after - before) / (far - near);
        if (change > END_TONE) lighter++;
        else if (change < -END_TONE) darker++;
      }
    }
    const tone = Math.max(lighter, darker) / count;
    scores[x] = tone > LEAST_TONE_END ? Math.max(line, LEAST_END + 0.01 + tone - LEAST_TONE_END) : line;
  }
  const clear = scores.slice();
  const ends: number[] = [];
  const apart = Math.round(40 / scale);
  for (;;) {
    let best = 0;
    for (let x = 0; x < width; x++) if (scores[x] > scores[best]) best = x;
    if (scores[best] < LEAST_END) return { ends, clear };
    ends.push(best);
    scores.fill(0, Math.max(0, best - apart), best + apart);
  }
};

const lightTerms = (x: number, y: number) => [1, x, y, x * y, x * x, y * y, x ** 3, y ** 3, x * x * y, x * y * y];
// The colour of the light changes more gently than how much of it there is
const COLOUR_TERMS = 6;
const LIGHT_BLOCKS = 16;

/** The average of each block of a picture, as the logarithms of its lightness, and of each colour against that. */
const blocksOf = ({ width, height, values }: Picture, columns: number, rows: number) =>
  Array.from({ length: columns * rows }, (_, block) => {
    const [column, row] = [block % columns, Math.floor(block / columns)];
    const sums = [0, 0, 0];
    let count = 0;
    for (let y = Math.floor((row * height) / rows); y < ((row + 1) * height) / rows; y += 2) {
      for (let x = Math.floor((column * width) / columns); x < ((column + 1) * width) / columns; x += 2) {
        for (let channel = 0; channel < 3; channel++) sums[channel] += values[(y * width + x) * 3 + channel];
        count++;
      }
    }
    const logs = sums.map((sum) => Math.log(Math.max(4, sum / Math.max(1, count))));
    const lightness = (logs[0] + logs[1] + logs[2]) / 3;
    return [lightness, ...logs.map((log) => log - lightness)];
  });

/** Whether each block of a picture is all within the photo. */
const blocksInside = ({ width, height, values }: Field, columns: number, rows: number) => {
  const isInside = Array.from({ length: columns * rows }, () => true);
  for (let y = 0; y < height; y++) {
    const row = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x++) {
      if (values[y * width + x]) isInside[row * columns + Math.min(columns - 1, Math.floor((x * columns) / width))] = false; // prettier-ignore
    }
  }
  return isInside;
};

/** Whether the middle of each block of a picture is in part of it. */
const blocksWithin = ({ x, y, width, height }: Window, size: Size, columns: number, rows: number) =>
  Array.from({ length: columns * rows }, (_, block) => {
    const across = (((block % columns) + 0.5) * size.width) / columns;
    const down = ((Math.floor(block / columns) + 0.5) * size.height) / rows;
    return across >= x && across <= x + width && down >= y && down <= y + height;
  });

const LIGHTER_THAN_FLOOR = 0.45;
const DARKER_THAN_FLOOR = 0.6;
const COLOUR_UNLIKE_FLOOR = 0.13;
/** Whether the colour of part of a floor, given by how it differs from the rest, is unlike it. */
const isOddColour = ([, ...colours]: readonly number[], tolerance = 1) =>
  colours.some((colour) => Math.abs(colour) > COLOUR_UNLIKE_FLOOR * tolerance);
/** Whether part of a floor, given by how it differs from the rest, is more likely to be something on it. */
const isOdd = (unlike: readonly number[], tolerance = 1) =>
  unlike[0] > LIGHTER_THAN_FLOOR * tolerance ||
  unlike[0] < -DARKER_THAN_FLOOR * tolerance ||
  isOddColour(unlike, tolerance);

/** Divides out the light and its colour, where they change gently, leaving each board its own tone. */
const evenLight = ({ width, height, values }: Picture, outside: Field, floor: Window): Picture => {
  const place = (at: number, length: number) => ((at + 0.5) / length) * 2 - 1;
  const isInside = blocksInside(outside, LIGHT_BLOCKS, LIGHT_BLOCKS);
  const isFloor = blocksWithin(floor, { width, height }, LIGHT_BLOCKS, LIGHT_BLOCKS);
  const blocks = blocksOf({ width, height, values }, LIGHT_BLOCKS, LIGHT_BLOCKS)
    .map((measured, block) => ({
      measured,
      isFloor: isFloor[block],
      terms: lightTerms(
        place(block % LIGHT_BLOCKS, LIGHT_BLOCKS),
        place(Math.floor(block / LIGHT_BLOCKS), LIGHT_BLOCKS),
      ),
    }))
    .filter((_, block) => isInside[block]);
  // Starting with what is like the floor where the boards are clearest
  const known = blocks.filter((block) => block.isFloor);
  const usual = [0, 1, 2, 3].map((measure) => medianOf(known.map(({ measured }) => measured[measure])));
  const isLike = ({ measured }: (typeof blocks)[number]) =>
    !isOdd(measured.map((value, measure) => value - usual[measure]));
  let used = known.filter(isLike).length > known.length / 2 ? blocks.filter(isLike) : blocks;
  let fits: number[][] = [];
  let means: number[] = [];
  // Again without what isn't floor, once that shows
  for (let pass = 0; pass < 3; pass++) {
    fits = [0, 1, 2, 3].map((measure) => {
      const size = measure === 0 ? lightTerms(0, 0).length : COLOUR_TERMS;
      const equations = Array.from({ length: size }, (_, line) =>
        // A little towards no change, so that it is settled where little of the floor is left to go by
        Array.from({ length: size + 1 }, (__, at) => (line === at && line > 0 ? 0.5 : 0)),
      );
      for (const { measured, terms } of used) {
        for (let line = 0; line < size; line++) {
          for (let at = 0; at < size; at++) equations[line][at] += terms[line] * terms[at];
          equations[line][size] += terms[line] * measured[measure];
        }
      }
      return solve(equations);
    });
    const light = (terms: readonly number[], fit: readonly number[]) =>
      fit.reduce((sum, value, at) => sum + value * terms[at], 0);
    means = [0, 1, 2, 3].map(
      (measure) => used.reduce((sum, { measured }) => sum + measured[measure], 0) / Math.max(1, used.length),
    );
    const clear = blocks.filter(
      ({ measured, terms }) => !isOdd(measured.map((value, measure) => value - light(terms, fits[measure]))),
    );
    if (clear.length < used.length * 0.75) break;
    used = clear;
  }
  const result = values.slice();
  for (let channel = 0; channel < 3; channel++) {
    const [lightness, colour] = [fits[0], fits[channel + 1]];
    const mean = means[0] + means[channel + 1];
    const [one, x1, y1, xy, x2, y2, x3, y3, x2y, xy2] = lightness.map((value, at) => value + (colour[at] ?? 0));
    for (let row = 0; row < height; row++) {
      const y = place(row, height);
      // As a cubic along the row
      const [a, b, c] = [one + y * (y1 + y * (y2 + y * y3)), x1 + y * (xy + y * xy2), x2 + y * x2y];
      for (let column = 0; column < width; column++) {
        const x = place(column, width);
        const light = a + x * (b + x * (c + x * x3));
        result[(row * width + column) * 3 + channel] *= Math.exp(Math.max(-1, Math.min(1, mean - light)));
      }
    }
  }
  return { width, height, values: result };
};

const ODD_BLOCK_MM = 20;
// How far something can seem to reach over the end of a board that was put there by hand, as it isn't found exactly
const HAND_REACH_MM = 60;
const ODD_BLOCKS_DOWN = 4;

/** What a usual part of the floor is like, going by where the boards are clearest, to tell what isn't floor by. */
const usualFloor = (even: Picture, scale: number, outside: Field, floor: Window) => {
  const [columns, rows] = [even.width, even.height].map((length) =>
    Math.max(1, Math.round((length * scale) / ODD_BLOCK_MM / 2)),
  );
  const isInside = blocksInside(outside, columns, rows);
  const isFloor = blocksWithin(floor, even, columns, rows);
  const blocks = blocksOf(even, columns, rows).filter((_, block) => isInside[block] && isFloor[block]);
  if (blocks.length === 0) return undefined;
  const usual = [0, 1, 2, 3].map((measure) => medianOf(blocks.map((block) => block[measure])));
  const unlike = blocks.map((block) => block.map((value, measure) => value - usual[measure]));
  // Boards of many colours, or a glare, make more of it differ
  const tolerance = [1, 1.4, 2, 3].find((times) => unlike.filter((one) => isOdd(one, times)).length <= blocks.length * 0.1); // prettier-ignore
  return tolerance ? { usual, tolerance } : undefined;
};

/** The parts along a row, in pixels, that have something on them that isn't floor. */
const findOddParts = (
  row: Picture,
  scale: number,
  like: ReturnType<typeof usualFloor>,
  isOutside: (x: number) => boolean,
  /** The same before its light was made even, which can make something else look like the floor. */
  before: { row: Picture; like: ReturnType<typeof usualFloor> },
) => {
  const odd: (readonly [number, number])[] = [];
  for (let x = 0; x < row.width; x++) if (isOutside(x)) odd.push([x - 1, x + 2]);
  const look = (
    picture: Picture,
    like: ReturnType<typeof usualFloor>,
    blockMm: number,
    blocksDown: number,
    isThing: (unlike: readonly number[], tolerance: number) => boolean,
  ) => {
    const columns = Math.max(1, Math.round((row.width * scale) / blockMm));
    const blocks = blocksOf(picture, columns, blocksDown);
    blocks.forEach((block, index) => {
      if (!like) return;
      const unlike = block.map((value, measure) => value - like.usual[measure]);
      if (!isThing(unlike, like.tolerance)) return;
      const [left, right] = [index % columns, (index % columns) + 1].map((column) => (column * row.width) / columns);
      // With a little to either side, where its shadow is
      odd.push([left - ODD_BLOCK_MM / scale, right + ODD_BLOCK_MM / scale]);
    });
  };
  look(row, like, ODD_BLOCK_MM, ODD_BLOCKS_DOWN, isOdd);
  look(before.row, before.like, ODD_BLOCK_MM * 2, 2, (unlike, tolerance) => isOddColour(unlike, tolerance * 1.2));
  // The edge of something light can be thin, but so can a knot, which is dark
  look(
    row,
    like,
    ODD_BLOCK_MM / 2,
    ODD_BLOCKS_DOWN * 4,
    ([lightness], tolerance) => lightness > LIGHTER_THAN_FLOOR * tolerance,
  );
  // Joined where they meet
  const parts: [number, number][] = [];
  for (const [from, to] of odd.sort((a, b) => a[0] - b[0])) {
    const last = parts[parts.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else parts.push([from, to]);
  }
  return parts;
};

/** The part of a picture between places across it and down it. */
const cropped = ({ width, values }: Picture, left: number, right: number, top: number, bottom: number): Picture => {
  const result = new Float32Array((right - left) * (bottom - top) * 3);
  for (let y = top; y < bottom; y++) {
    result.set(values.subarray((y * width + left) * 3, (y * width + right) * 3), (y - top) * (right - left) * 3);
  }
  return { width: right - left, height: bottom - top, values: result };
};

/** The arrangement that the ends of boards in rows are nearest to. */
const arrangementOf = (rows: readonly (readonly number[])[], length: number): Arrangement => {
  const steps = rows.slice(1).flatMap((ends, index) => {
    const before = rows[index];
    if (ends.length === 0 || before.length === 0) return [];
    return [((((ends[0] - before[0]) / length) % 1) + 1) % 1];
  });
  const isEach = (part: number) =>
    steps.length >= 2 && steps.every((step) => Math.min(Math.abs(step - part), 1 - Math.abs(step - part)) < 0.04);
  if (isEach(0)) return "aligned";
  if (isEach(1 / 2)) return "half";
  return isEach(1 / 3) || isEach(2 / 3) ? "third" : "random";
};

/** How long boards are, from those between two ends and all the pieces, or undefined if that isn't clear. */
const lengthOf = (whole: readonly number[], pieces: readonly number[]) => {
  const alike = whole
    .map((length) => whole.filter((other) => Math.abs(other / length - 1) < 0.015))
    .toSorted((a, b) => b.length - a.length || b[0] - a[0])[0];
  if (!alike) return undefined;
  const length = Math.round(medianOf(alike));
  // An end that isn't one makes a board look shorter than it is, which a longer piece shows up
  return alike.length > 1 || Math.max(...pieces) <= length * 1.02 ? length : undefined;
};

const sampleArea = (straightened: StraightenedPhoto, area: FloorArea, mostPixels: number) => {
  // No finer than the photo
  const finest = Math.max(SCALE, Math.min(2, 1 / photoScale(straightened.toPhoto, area)));
  const scale = Math.max(finest, Math.sqrt((area.width * area.height) / mostPixels));
  const size: Size = {
    width: Math.max(1, Math.round(area.width / scale)),
    height: Math.max(1, Math.round(area.height / scale)),
  };
  const sampled = sampleFloor(straightened, area, size, 2);
  const values = new Float32Array(size.width * size.height * 3);
  const outside = new Float32Array(size.width * size.height);
  const sums = [0, 0, 0];
  let inside = 0;
  for (let at = 0; at < outside.length; at++) {
    if (sampled[at * 4 + 3] === 0) {
      outside[at] = 1;
      continue;
    }
    for (let channel = 0; channel < 3; channel++) sums[channel] += values[at * 3 + channel] = sampled[at * 4 + channel];
    inside++;
  }
  // Like the rest, so that the photo's edge isn't taken for a line
  for (let at = 0; at < outside.length; at++) {
    if (outside[at]) for (let channel = 0; channel < 3; channel++) values[at * 3 + channel] = sums[channel] / Math.max(1, inside); // prettier-ignore
  }
  return { picture: { ...size, values }, scale, outside: { ...size, values: outside } };
};

/** An area of floor, with the dark lines across it and down it. */
const lookAt = (straightened: StraightenedPhoto, area: FloorArea, isDown?: boolean, mostPixels = MOST_PIXELS) => {
  const { picture, scale, outside } = sampleArea(straightened, area, mostPixels);
  const lightness = relativeLightness(picture, scale);
  const fields = (isDown === undefined ? [false, true] : [isDown]).map((down) => ({
    isDown: down,
    dark: darkAcross(down ? transposed(lightness) : lightness, scale),
  }));
  return { picture, scale, outside, fields };
};

export type BoardHints = {
  /** To look only for boards of this width, in millimetres. */
  boardWidth?: number;
  /** Where they were found before, to go by where they are less clear or there is much else in the area. */
  before?: Pick<FoundBoards, "area" | "boardWidth" | "isDown" | "joints">;
  /** Whether they run down the photo, or across it; left out, either. */
  isDown?: boolean;
  /** How many rows there are, evenly spaced from one edge of the area to the other, instead of looking for them. */
  rows?: number;
  /** Joints moved by hand. */
  joints?: readonly MovedJoint[];
  /** Places on the floor where boards end, and where they don't although it looks like it. */
  ends?: BoardEnds;
};
/** How near to the end of a board, in millimetres along it, a place can be to count as that end. */
export const NEAR_END_MM = 30;
// How far a place that is pointed at is moved to the line there, and how much of the row the line has to show across
const NEAR_LINE_MM = 18;
const LEAST_LINE = 0.3;

/**
 * The boards in an area of floor that is clear, or undefined if rows of them aren't clear enough to be sure of. The area
 * can go past the edges of the photo, where there is nothing to use.
 */
export const findBoards = (
  straightened: StraightenedPhoto,
  area: FloorArea,
  {
    boardWidth,
    before,
    isDown: givenDown,
    rows: givenRows,
    joints: movedJoints = [],
    ends: givenEnds,
  }: BoardHints = {},
): FoundBoards | undefined => {
  const { picture, scale, outside, fields } = lookAt(straightened, area, givenDown);
  const wayBefore = () => {
    const field = before && fields.find((other) => other.isDown === before.isDown);
    if (!field) return undefined;
    const [left, top] = [Math.max(area.x, before.area.x), Math.max(area.y, before.area.y)];
    const right = Math.min(area.x + area.width, before.area.x + before.area.width);
    const bottom = Math.min(area.y + area.height, before.area.y + before.area.height);
    const [x, y, across, down] = [left - area.x, top - area.y, right - left, bottom - top].map((length) =>
      Math.floor(length / scale),
    );
    const window = before.isDown ? { x: y, y: x, width: down, height: across } : { x, y, width: across, height: down };
    const expected = before.boardWidth;
    if (boardWidth && Math.abs(boardWidth / expected - 1) > 0.07) return undefined;
    if (window.width * scale < LEAST_PIECE_MM || window.height * scale < expected) return undefined;
    // The joints that were found, rather than finding them again among whatever else is in the area now
    const middle = window.x + window.width / 2;
    const first = before.joints
      .map(({ x1, y1, x2, y2 }) => {
        const [[fromX, fromY], [toX, toY]] = before.isDown ? [[y1 - area.y, x1 - area.x], [y2 - area.y, x2 - area.x]] : [[x1 - area.x, y1 - area.y], [x2 - area.x, y2 - area.y]]; // prettier-ignore
        return (fromY + ((middle * scale - fromX) / (toX - fromX)) * (toY - fromY)) / scale - window.y;
      })
      .find((down) => down >= 0 && down <= window.height);
    if (first === undefined) return undefined;
    const rows = { spacing: expected / scale, first, clear: LEAST_CLEAR };
    return { isDown: before.isDown, dark: field.dark, window, rows };
  };
  const way = givenRows
    ? undefined
    : (wayBefore() ??
      clearestRows(fields, scale, boardWidth ?? before?.boardWidth) ??
      (boardWidth ? undefined : clearestRows(fields, scale)));
  if (!way && !givenRows) return undefined;
  const isDown = way ? way.isDown : (givenDown ?? false);
  const across: Picture = isDown ? transposed(picture, 3) : picture;
  const { width, height } = across;
  const joints: Joint[] = way
    ? followJoints(way, scale)
    : Array.from({ length: givenRows! + 1 }, (_, index) => ({ start: (index * (height - 1)) / givenRows!, slope: 0 }));
  if (movedJoints.length > 0) {
    const middles = joints.map((joint) => downAt(joint, width / 2));
    const apart = (middles[middles.length - 1] - middles[0]) / (middles.length - 1);
    const toPixels = (x: number, y: number) => {
      const [right, down] = [(x - area.x) / scale, (y - area.y) / scale];
      return isDown ? [down, right] : [right, down];
    };
    for (const { from, to } of movedJoints) {
      const [, place] = toPixels(...from);
      const distances = middles.map((middle) => Math.abs(middle - place));
      const nearest = distances.indexOf(Math.min(...distances));
      if (distances[nearest] > apart * 0.4) continue;
      const [[x1, y1], [x2, y2]] = [toPixels(to.x1, to.y1), toPixels(to.x2, to.y2)];
      const slope = (y2 - y1) / (x2 - x1);
      joints[nearest] = { start: y1 - slope * x1, slope };
    }
  }
  const beyond = isDown ? transposed(outside) : outside;
  const floor = way?.window ?? { x: 0, y: 0, width, height };
  const even = evenLight(across, beyond, floor);
  const usual = usualFloor(even, scale, beyond, floor);
  const usualBefore = usualFloor(across, scale, beyond, floor);
  /** Places given on the floor that are in a row, as how far along it they are in pixels. */
  const alongRow = (places: readonly { at: XY; isExact?: boolean }[], top: Joint, bottom: Joint) =>
    places.flatMap(({ at: place, isExact }) => {
      const [x, y] = [(place[0] - area.x) / scale, (place[1] - area.y) / scale];
      const [along, down] = isDown ? [y, x] : [x, y];
      return along > 0 && along < width && down > downAt(top, along) && down <= downAt(bottom, along)
        ? [{ at: Math.round(along), isExact }]
        : [];
    });

  const spacing = medianOf(
    joints.slice(1).map((joint, index) => downAt(joint, width / 2) - downAt(joints[index], width / 2)),
  );
  const rowHeight = Math.round(spacing);
  const trim = Math.max(2, Math.round(TRIM_MM / scale));
  if (rowHeight <= trim * 4) return undefined;
  const pieces: BoardPiece[] = [];
  const rowEnds: number[][] = [];
  const lengths: number[] = [];
  const endLines: BoardLine[] = [];
  const place = (along: number, down: number): XY => {
    const [x, y] = isDown ? [down, along] : [along, down];
    return [area.x + x * scale, area.y + y * scale];
  };
  const lineAt = (x1: number, y1: number, x2: number, y2: number): BoardLine => {
    const [[fromX, fromY], [toX, toY]] = [place(x1, y1), place(x2, y2)];
    return { x1: fromX, y1: fromY, x2: toX, y2: toY };
  };
  const cut = joints.slice(1).flatMap((bottom, index) => {
    const top = joints[index];
    const middle = downAt(bottom, width / 2) - downAt(top, width / 2);
    if (Math.abs(middle / spacing - 1) > (movedJoints.length > 0 ? 0.3 : 0.1)) return [];
    const row = rowBetween(even, top, bottom, rowHeight);
    const added = alongRow(givenEnds?.added ?? [], top, bottom);
    const removed = alongRow((givenEnds?.removed ?? []).map((at) => ({ at })), top, bottom); // prettier-ignore
    const isNear = (a: number, b: number) => Math.abs(a - b) * scale < NEAR_END_MM;
    const rowBefore = rowBetween(across, top, bottom, rowHeight);
    const odd = findOddParts(
      row,
      scale,
      usual,
      (x) => {
        const [from, to] = [downAt(top, x), downAt(bottom, x)].map((y) => Math.min(height - 1, Math.max(0, Math.round(y)))); // prettier-ignore
        // It has straight edges, so its middle is only outside if one of these is
        return beyond.values[from * width + x] + beyond.values[to * width + x] > 0;
      },
      { row: rowBefore, like: usualBefore },
    );
    const found = findEnds(rowBefore, scale);
    /** A place that was pointed at, moved onto the line it was meant for if there is one. */
    const onLine = (place: number) => {
      let best = place;
      for (let x = place - Math.round(NEAR_LINE_MM / scale); x <= place + NEAR_LINE_MM / scale; x++) {
        if (found.clear[x] > Math.max(LEAST_LINE, found.clear[best])) best = x;
      }
      return best;
    };
    const isOnFloor = (end: number, reach = 0) => !odd.some(([from, to]) => end >= from + reach && end <= to - reach);
    const placed = added.map(({ at, isExact }) => (isExact ? at : onLine(at)));
    /** What was found, with what was set by hand in place of it. */
    const corrected = (ends: readonly number[]) =>
      [...ends.filter((end) => ![...added, ...removed].some(({ at }) => isNear(at, end))), ...placed].sort((a, b) => a - b); // prettier-ignore
    const seen = found.ends.filter(isOnFloor).sort((a, b) => a - b);
    /** What is on a board between two ends, but for what only seems to reach over them from beside it. */
    const oddWithin = (left: number, right: number) => {
      const [over, under] = [left, right].map((end) => (placed.includes(end) ? HAND_REACH_MM : ODD_BLOCK_MM) / scale);
      return odd.filter(
        ([from, to]) =>
          to > left && from < right && !(from <= left && to <= left + over) && !(to >= right && from >= right - under),
      );
    };
    return [{ row, top, bottom, seen, corrected, isOnFloor, oddWithin, clear: found.clear }];
  });

  // With the length of some boards, the ends of others can be told from marks, and faint ones found
  /** Whether it could be a whole board between two ends, in pixels: long enough, with nothing on it. */
  const canBeWhole = (left: number, right: number, { oddWithin }: (typeof cut)[number]) =>
    right - left > rowHeight * LEAST_LENGTH && oddWithin(left, right).length === 0;
  const between = cut.flatMap((rowCut) =>
    rowCut
      .corrected(rowCut.seen)
      .flatMap((end, index, all) =>
        index > 0 && canBeWhole(all[index - 1], end, rowCut) ? [end - all[index - 1]] : [],
      ),
  );
  const known = lengthOf(between, []) ?? 0;
  const isLength = (length: number) => Math.abs(length / known - 1) < 0.015;
  const isKnown = known > 0 && between.filter(isLength).length > 1;
  const withLength = ({ seen, clear, isOnFloor }: (typeof cut)[number]) => {
    const ends = seen.filter((_, index) => !(index > 0 && isLength((seen[index + 1] ?? Infinity) - seen[index - 1])));
    for (const from of [...ends]) {
      for (const expected of [from - known, from + known]) {
        const near = Math.round(known * 0.02);
        let best = Math.round(expected);
        for (let x = best - near; x <= expected + near; x++) if ((clear[x] ?? 0) > (clear[best] ?? 0)) best = x;
        const isFree = ends.every((end) => Math.abs(end - best) > known * 0.1);
        // Even just beside something, as it is where one is expected
        if (isFree && isOnFloor(best, ODD_BLOCK_MM / scale) && (clear[best] ?? 0) > LEAST_LINE) ends.push(best);
      }
    }
    return ends.sort((a, b) => a - b);
  };

  for (const rowCut of cut) {
    const { row, top, bottom } = rowCut;
    const ends = rowCut.corrected(isKnown ? withLength(rowCut) : rowCut.seen);
    rowEnds.push(ends);
    for (const end of ends) endLines.push(lineAt(end, downAt(top, end), end, downAt(bottom, end)));
    const edges = [0, ...ends, width];
    edges.slice(1).forEach((right, part) => {
      const left = edges[part];
      const inside = rowCut.oddWithin(left, right);
      const isWhole = part > 0 && part < edges.length - 2 && canBeWhole(left, right, rowCut);
      if (isWhole) lengths.push((right - left) * scale);
      // What is clear between the ends and anything on it
      let from = left + trim;
      for (const [start, end] of [...inside, [right - trim, right]]) {
        const [first, last] = [Math.ceil(from), Math.floor(Math.min(start, right - trim))];
        if ((last - first) * scale >= LEAST_PIECE_MM) {
          pieces.push({
            picture: cropped(row, first, last, trim, rowHeight - trim),
            isWhole,
            corners: [
              place(first, downAt(top, first)),
              place(last, downAt(top, last)),
              place(last, downAt(bottom, last)),
              place(first, downAt(bottom, first)),
            ],
          });
        }
        from = Math.max(from, end);
      }
    });
  }
  if (pieces.length === 0) return undefined;

  const boardLength = lengthOf(
    lengths,
    pieces.map((piece) => piece.picture.width * scale),
  );
  // A longer one has an end in it that wasn't found
  const usable = pieces.filter(({ picture }) => !boardLength || picture.width * scale < boardLength * 1.03);
  if (usable.length === 0) return undefined;
  const joint = [0, 0, 0];
  let count = 0;
  for (const line of joints) {
    for (let x = 0; x < width; x += 3) {
      const down = Math.round(downAt(line, x));
      let [darkest, least] = [-1, Infinity];
      for (let y = Math.max(0, down - 2); y <= Math.min(height - 1, down + 2); y++) {
        const at = (y * width + x) * 3;
        const value = even.values[at] + even.values[at + 1] + even.values[at + 2];
        if (value < least) [darkest, least] = [at, value];
      }
      if (darkest < 0) continue;
      for (let channel = 0; channel < 3; channel++) joint[channel] += even.values[darkest + channel];
      count++;
    }
  }
  const [from, to] = [joints[0], joints[joints.length - 1]].map((line) => Math.round(downAt(line, width / 2) * scale));
  return {
    area,
    isDown,
    scale,
    boardWidth: Math.round(spacing * scale * 10) / 10,
    rows: {
      area: isDown ? { ...area, x: area.x + from, width: to - from } : { ...area, y: area.y + from, height: to - from },
      count: joints.length - 1,
    },
    boardLength,
    arrangement: boardLength ? arrangementOf(rowEnds, boardLength / scale) : "random",
    pieces: usable.map((piece) => ({
      ...piece,
      isWhole: !!boardLength && piece.isWhole && piece.picture.width * scale > boardLength * 0.93,
    })),
    joint: joint.map((sum) => sum / Math.max(1, count)),
    joints: joints.map((line) => lineAt(0, downAt(line, 0), width, downAt(line, width))),
    ends: endLines,
  };
};

// The floor is looked over in parts of this length along the boards when making the area larger
const PART_MM = 50;
const MOST_VIEW_PIXELS = 3e6;
// How strong a joint has to be there, against those where the boards were found
const LEAST_CARRIED_ON = 0.35;
// The longest a joint can be lost for, as in a glare, before it is taken to have something on it
const MOST_LOST_MM = 150;
// How many of the joints can have something on them, as a part, before the area stops there
const MOST_LOST = 0.25;
// How many of the areas grown to look for boards in, the largest first
const MOST_GROWN = 3;

type Look = ReturnType<typeof lookAt>;
/** Rows of boards to start from. */
type Start = { area: FloorArea; isDown: boolean; boardWidth: number; clear: number; joints: BoardLine[] };

/** The areas it can be made into, going each way for as long as the joints between the rows carry on, as they don't under a wall or mat. */
const grownArea = (
  straightened: StraightenedPhoto,
  found: Start,
  isBoardMarked: boolean,
  { scale, fields }: Look,
): FloorArea[] => {
  const { view, marked } = straightened;
  const { area, isDown, boardWidth } = found;
  const { dark } = fields.find((field) => field.isDown === isDown)!;
  // From here on, x is along the boards and y is across the rows, in millimetres from the corner of the view
  const along = isDown ? { from: area.y - view.y, length: area.height } : { from: area.x - view.x, length: area.width };
  const starts = found.joints
    .map(({ x1, y1, x2, y2 }) => (isDown ? (x1 + x2) / 2 - view.x : (y1 + y2) / 2 - view.y))
    .sort((a, b) => a - b);
  const across = isDown ? view.width : view.height;
  const parts = Math.floor((isDown ? view.height : view.width) / PART_MM);
  const seed = {
    first: Math.max(0, Math.ceil(along.from / PART_MM)),
    last: Math.min(parts, Math.floor((along.from + along.length) / PART_MM)) - 1,
  };
  if (seed.last < seed.first) return [];
  const margin = Math.max(marked.width, marked.height) / 20;
  const placeOf = (part: number, y: number, height: number): FloorArea =>
    isDown
      ? { x: view.x + y, y: view.y + part * PART_MM, width: height, height: PART_MM }
      : { x: view.x + part * PART_MM, y: view.y + y, width: PART_MM, height };

  /** How strong the line nearest to a place is in a part, and where it is. */
  const lineNear = (part: number, y: number) => {
    const [from, to] = [part, part + 1].map((edge) => Math.floor((edge * PART_MM) / scale));
    const reach = Math.round(Math.min(boardWidth * 0.3, 40) / scale);
    const middle = Math.round(y / scale);
    const profile: number[] = [];
    for (let down = middle - reach; down <= middle + reach; down++) {
      let sum = 0;
      if (down >= 0 && down < dark.height) {
        for (let x = from; x < Math.min(to, dark.width); x++) sum += dark.values[down * dark.width + x];
      }
      profile.push(sum / (to - from));
    }
    const near = Math.round(8 / scale);
    let best = reach;
    for (let at = reach - near; at <= reach + near; at++) if (profile[at] > profile[best]) best = at;
    return { strength: profile[best] - medianOf(profile), y: (middle - reach + best) * scale };
  };
  /** Each joint in every part, followed from where the boards were found, with how strong it is there. */
  const followed = new Map<number, { y: number; strength: number }[]>();
  let usual = 0;
  const follow = (index: number, start: number) => {
    const places: { y: number; strength: number }[] = [];
    const middle = Math.floor((seed.first + seed.last) / 2);
    for (const step of [1, -1]) {
      let y = start;
      for (let part = step > 0 ? middle : middle - 1; part >= 0 && part < parts; part += step) {
        const line = lineNear(part, y);
        // Only gently, so as not to be led off by a mark
        if (line.strength > usual * 0.5) y += (line.y - y) * 0.4;
        places[part] = { y, strength: line.strength };
      }
    }
    followed.set(index, places);
    return places;
  };
  starts.forEach((start, index) => follow(index, start));
  usual = medianOf(
    [...followed.values()].flatMap((places) => places.slice(seed.first, seed.last + 1).map(({ strength }) => strength)),
  );
  starts.forEach((start, index) => follow(index, start));
  const jointAt = (index: number, from: number) => {
    const known = followed.get(index);
    if (known) return known;
    // Beyond the last, so by the spacing there
    const next = followed.get(from)!;
    const middle = next[Math.floor((seed.first + seed.last) / 2)].y;
    return follow(index, middle + (index - from) * boardWidth);
  };

  const isClear = (part: number, places: { y: number }[], others: { y: number }[]) => {
    const [top, bottom] = [Math.min(places[part].y, others[part].y), Math.max(places[part].y, others[part].y)];
    const place = placeOf(part, top, bottom - top);
    if (top < 0 || bottom > across || (!isBoardMarked && overlaps(place, marked, margin))) return false;
    return arePointsInPhoto(straightened, [
      [place.x, place.y],
      [place.x + place.width, place.y],
      [place.x, place.y + place.height],
      [place.x + place.width, place.y + place.height],
    ]);
  };
  const isThere = (places: { strength: number }[], part: number) => {
    // With those beside it, as a joint is faint in places
    const near = [part - 1, part, part + 1].flatMap((at) => (places[at] ? [places[at].strength] : []));
    return near.reduce((sum, strength) => sum + strength, 0) / near.length > usual * LEAST_CARRIED_ON;
  };

  const grow = (isLongFirst: boolean): FloorArea => {
    let [first, last, top, bottom] = [seed.first, seed.last, 0, starts.length - 1];
    const canAddPart = (part: number) => {
      if (part < 0 || part >= parts) return false;
      let lost = 0;
      for (let index = top; index <= bottom; index++) {
        const places = jointAt(index, index);
        if (index > top && !isClear(part, jointAt(index - 1, index - 1), places)) return false;
        if (!isThere(places, part)) lost++;
      }
      return lost <= (bottom - top + 1) * MOST_LOST;
    };
    const canAddRow = (index: number, from: number) => {
      const [places, beside] = [jointAt(index, from), jointAt(from, from)];
      let lost = 0;
      for (let part = first; part <= last; part++) {
        if (!isClear(part, places, beside)) return false;
        lost = isThere(places, part) ? 0 : lost + 1;
        if (lost * PART_MM > MOST_LOST_MM) return false;
      }
      return true;
    };
    const isGrowing = [true, true, true, true];
    if (isLongFirst) {
      while (canAddPart(first - 1)) first--;
      while (canAddPart(last + 1)) last++;
    }
    while (isGrowing.some(Boolean)) {
      if (isGrowing[0] && (isGrowing[0] = canAddRow(top - 1, top))) top--;
      if (isGrowing[1] && (isGrowing[1] = canAddRow(bottom + 1, bottom))) bottom++;
      // About as far along as a row is across
      for (let step = 0; step < Math.max(1, Math.round(boardWidth / PART_MM)); step++) {
        if (isGrowing[2] && (isGrowing[2] = canAddPart(first - 1))) first--;
        if (isGrowing[3] && (isGrowing[3] = canAddPart(last + 1))) last++;
      }
    }
    // It can go a little way onto something before enough of the joints are lost to tell
    const isLost = (part: number) => {
      let lost = 0;
      for (let index = top; index <= bottom; index++) {
        if (jointAt(index, index)[part].strength < usual * LEAST_CARRIED_ON) lost++;
      }
      return lost > (bottom - top + 1) * MOST_LOST;
    };
    const shortened = (from: number, step: number, limit: number) => {
      for (let part = from; Math.abs(part - from) <= MOST_LOST_MM / PART_MM && part !== limit; part += step) {
        if (!isLost(part)) return part;
      }
      return from;
    };
    if (first < seed.first) first = shortened(first, 1, seed.first);
    if (last > seed.last) last = shortened(last, -1, seed.last);
    const within = (places: { y: number }[]) => places.slice(first, last + 1).map(({ y }) => y);
    const spare = BESIDE_MM + 6;
    const from = Math.max(0, Math.min(...within(jointAt(top, top))) - spare);
    const to = Math.min(across, Math.max(...within(jointAt(bottom, bottom))) + spare);
    const start = placeOf(first, from, to - from);
    const length = (last - first + 1) * PART_MM;
    const grown = isDown ? { ...start, height: length } : { ...start, width: length };
    const [x, y] = [Math.ceil(grown.x), Math.ceil(grown.y)];
    return { x, y, width: Math.floor(grown.x + grown.width) - x, height: Math.floor(grown.y + grown.height) - y };
  };
  // What is in the way of more rows may not be in the way of longer ones, or the other way round
  const [even, long] = [grow(false), grow(true)];
  return Object.values(even).join() === Object.values(long).join() ? [even] : [even, long];
};

/** Places to look for boards first: beside the paper, or around the board that was marked. */
const startingAreas = (straightened: StraightenedPhoto, isBoardMarked: boolean): FloorArea[] => {
  const { marked } = straightened;
  const [cx, cy] = [marked.x + marked.width / 2, marked.y + marked.height / 2];
  if (isBoardMarked) {
    const short = Math.min(marked.width, marked.height);
    const [width, height] = [marked.width, marked.height].map((side) => Math.max(short * 2.6, side * 0.8));
    return [{ x: cx - width / 2, y: cy - height / 2, width, height }];
  }
  const long = Math.max(marked.width, marked.height);
  const beside = [1.4, 2].flatMap((size) => {
    const side = long * size;
    const [across, down] = [marked.width, marked.height].map((length) => length / 2 + side * 0.55);
    return [[0, -down], [0, down], [-across, 0], [across, 0]].map(([dx, dy]) => ({ x: cx + dx - side / 2, y: cy + dy - side / 2, width: side, height: side })); // prettier-ignore
  });
  return [suggestedArea(straightened), ...beside];
};

const ALIKE = 0.05;
// How many places have to agree on how wide boards are, with none that differ, to look no further
const ENOUGH_ALIKE = 3;

/**
 * Rows of boards in the places to look first that agree on them. Any one of them can be misled, such as by boards whose joints are
 * faint, into rows of half or twice the width, so they are compared.
 */
const findStarts = (straightened: StraightenedPhoto, isBoardMarked: boolean, { scale, fields }: Look): Start[] => {
  const { view } = straightened;
  const looked: { area: FloorArea; within: Look["fields"] }[] = [];
  const seen: Start[] = [];
  const startAt = (area: FloorArea, way: Way): Start => ({
    area,
    isDown: way.isDown,
    boardWidth: way.rows.spacing * scale,
    clear: way.rows.clear,
    joints: followJoints(way, scale).map((joint) => {
      const { width } = way.dark;
      const [[x1, y1], [x2, y2]] = [0, width].map((along) => {
        const [x, y] = way.isDown ? [downAt(joint, along), along] : [along, downAt(joint, along)];
        return [area.x + x * scale, area.y + y * scale];
      });
      return { x1, y1, x2, y2 };
    }),
  });
  const isAlike = (one: Start, other: Start) =>
    one.isDown === other.isDown && Math.abs(one.boardWidth / other.boardWidth - 1) < ALIKE;
  const clearestOf = (starts: readonly Start[]) => starts.toSorted((a, b) => b.clear - a.clear).slice(0, ENOUGH_ALIKE);
  for (const { x, y, width, height } of startingAreas(straightened, isBoardMarked)) {
    const area = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
    if (!isInPhoto(straightened, area)) continue;
    const within = fields.map(({ isDown, dark }) => {
      const [left, top, across, down] = [area.x - view.x, area.y - view.y, width, height].map((length) =>
        Math.floor(length / scale),
      );
      const window = isDown
        ? { x: top, y: left, width: down, height: across }
        : { x: left, y: top, width: across, height: down };
      return { isDown, dark: windowOf(dark, window) };
    });
    looked.push({ area, within });
    const way = clearestRows(within, scale);
    if (way) seen.push(startAt(area, way));
    if (seen.length >= ENOUGH_ALIKE && seen.every((one) => isAlike(one, seen[0]))) return clearestOf(seen);
  }
  // Each width, and those it could have been mistaken for, looked for in all the places
  const tried = seen
    .flatMap(({ isDown, boardWidth }) => [0.5, 1, 2].map((times) => ({ isDown, boardWidth: boardWidth * times })))
    .filter(({ boardWidth }) => boardWidth >= LEAST_BOARD_WIDTH_MM && boardWidth <= MOST_BOARD_WIDTH_MM)
    .filter(
      (one, index, all) =>
        all.findIndex(
          (other) => one.isDown === other.isDown && Math.abs(one.boardWidth / other.boardWidth - 1) < ALIKE,
        ) === index,
    ) // prettier-ignore
    .map(({ isDown, boardWidth }) => {
      const places = looked.flatMap(({ area, within }) => {
        const way = clearestRows(within.filter((field) => field.isDown === isDown), scale, boardWidth, false); // prettier-ignore
        return way ? [startAt(area, way)] : [];
      });
      return { boardWidth, places, clear: places.reduce((sum, place) => sum + place.clear, 0) };
    })
    .filter(({ places }) => places.length >= Math.min(2, looked.length));
  const clearest = Math.max(...tried.map(({ clear }) => clear));
  // Every other joint is as clear as all of them, so the narrowest that is nearly as clear
  const best = tried
    .filter(({ clear }) => clear > clearest * 0.8)
    .toSorted((a, b) => a.boardWidth - b.boardWidth)[0] as (typeof tried)[number] | undefined;
  return best ? clearestOf(best.places) : [];
};

/** The boards of a floor, in as large an area as they can be followed over from beside what was marked. */
export const findBoardsAround = (straightened: StraightenedPhoto, isBoardMarked: boolean): FoundBoards | undefined => {
  const look = lookAt(straightened, straightened.view, undefined, MOST_VIEW_PIXELS);
  const starts = findStarts(straightened, isBoardMarked, look);
  if (starts.length === 0) return undefined;
  const { boardWidth, isDown } = starts[0];
  const sizeOf = ({ width, height }: FloorArea) => width * height;
  // An end that isn't one can make a board look whole, so only once their length is clear
  const wholeIn = ({ pieces, boardLength, scale }: FoundBoards) =>
    pieces.filter(
      ({ isWhole, picture }) => boardLength && isWhole && Math.abs((picture.width * scale) / boardLength - 1) < 0.03,
    ).length;
  const grown = starts
    .flatMap((start) => grownArea(straightened, start, isBoardMarked, look))
    .filter((area) => isInPhoto(straightened, area))
    .toSorted((a, b) => sizeOf(b) - sizeOf(a))
    // Not those that are much the same
    .filter((area, index, all) => index === 0 || sizeOf(area) < sizeOf(all[index - 1]) * 0.98)
    .slice(0, MOST_GROWN)
    .flatMap((area) => findBoards(straightened, area, { boardWidth, isDown }) ?? []);
  return (
    grown.toSorted((a, b) => wholeIn(b) - wholeIn(a) || sizeOf(b.area) - sizeOf(a.area))[0] ??
    findBoards(straightened, starts[0].area, { boardWidth, isDown })
  );
};

/** A joint moved by hand, from where its middle was found. */
export type MovedJoint = { from: XY; to: BoardLine };
export type BoardEnds = {
  /** One that `isExact` was put just where it is, rather than pointed at. */
  added: readonly { at: XY; isExact?: boolean }[];
  removed: readonly XY[];
};
const middleOf = ({ x1, y1, x2, y2 }: BoardLine): XY => [(x1 + x2) / 2, (y1 + y2) / 2];

/** Moves a joint that was found, or was moved before. */
export const moveJoint = (found: FoundBoards, moved: readonly MovedJoint[], index: number, to: BoardLine) => {
  const middle = middleOf(found.joints[index]);
  const [along, across] = found.isDown ? [1, 0] : [0, 1];
  const before = moved.find(({ to: { x1, y1, x2, y2 } }) => {
    const [from, end] = [[x1, y1], [x2, y2]]; // prettier-ignore
    const part = (middle[along] - from[along]) / (end[along] - from[along]);
    return Math.abs(from[across] + part * (end[across] - from[across]) - middle[across]) < 2;
  });
  return [...moved.filter((other) => other !== before), { from: before?.from ?? middle, to }];
};

const withoutEnd = (found: FoundBoards, ends: BoardEnds, index: number): BoardEnds => {
  const [along, across] = found.isDown ? [1, 0] : [0, 1];
  const middle = middleOf(found.ends[index]);
  const isIt = ({ at }: { at: XY }) =>
    Math.abs(at[along] - middle[along]) <= NEAR_END_MM && Math.abs(at[across] - middle[across]) <= found.boardWidth / 2;
  return { added: ends.added.filter((other) => !isIt(other)), removed: [...ends.removed, middle] };
};

/** Moves the end of a board to just where it is put. */
export const moveEnd = (found: FoundBoards, ends: BoardEnds, index: number, to: XY): BoardEnds => {
  const without = withoutEnd(found, ends, index);
  return { ...without, added: [...without.added, { at: to, isExact: true }] };
};

/**
 * Takes away the end of a board at a place on the floor, within `reach` millimetres, or puts one there if there isn't one.
 * The same ends as before if the place isn't on a board.
 */
export const toggleEnd = (found: FoundBoards, ends: BoardEnds, place: XY, reach: number): BoardEnds => {
  const [along, across] = found.isDown ? [1, 0] : [0, 1];
  const isNear = (other: XY, distance: number) =>
    Math.abs(other[along] - place[along]) <= distance &&
    Math.abs(other[across] - place[across]) <= found.boardWidth / 2;
  const away = found.ends.map((end) => {
    const middle = middleOf(end);
    return isNear(middle, reach) ? Math.abs(middle[along] - place[along]) : Infinity;
  });
  const nearest = away.indexOf(Math.min(...away));
  if (away[nearest] < Infinity) return withoutEnd(found, ends, nearest);
  const { x, y, width, height } = found.rows.area;
  if (place[0] < x || place[0] > x + width || place[1] < y || place[1] > y + height) return ends;
  return {
    added: [...ends.added, { at: place }],
    removed: ends.removed.filter((other) => !isNear(other, NEAR_END_MM)),
  };
};
