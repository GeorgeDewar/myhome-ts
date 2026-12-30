/**
 * Turning a photo of a floor into a texture: straightening it by four marked corners of something whose size is known,
 * then taking an area of it, evening out its light and joining its edges, so that it can be repeated. This works on
 * plain pixels, so that it doesn't need a browser.
 */

/** Pixels as red, green, blue and alpha, by rows. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray };
export type XY = readonly [number, number];
export type Size = { width: number; height: number };
/** A rectangle of floor in millimetres, across and down from where the first corner marked was before any turning. */
export type FloorArea = { x: number; y: number; width: number; height: number };

/** The bottom right value is 1. */
type Homography = readonly number[];

/** A photo of a floor, with what is needed to find where a place on the floor is in it. */
export type StraightenedPhoto = {
  photo: Pixels;
  /** From millimetres on the floor to pixels in the photo. */
  toPhoto: Homography;
  /**
   * Where what was marked is. Its longer side is across when it appears that way round. Once the floor has been turned,
   * this is the area that holds it.
   */
  marked: FloorArea;
  /** The part of the floor worth showing. */
  view: FloorArea;
};

/** The largest texture made, in pixels along its longer side. */
export const MAXIMUM_TEXTURE_PX = 1024;
/** The least size of the area that can be repeated. */
export const MINIMUM_AREA_MM = 20;
// The part of the texture, along each side, over which one edge fades into the other
const JOIN_FRACTION = 0.12;
// Marks are what is left when the floor is blurred this much, which hides the pile of a carpet
const MARK_BLUR_MM = 12;
// Enough to tell a small spot from the grain
const SPOT_BLUR_MM = 1.2;

/** Four points in order around the shape from the one nearest the top left, or undefined if one is inside the others. */
export const orderCorners = (corners: readonly XY[]): XY[] | undefined => {
  const centre = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length);
  const angle = ([x, y]: XY) => Math.atan2(y - centre[1], x - centre[0]);
  const around = [...corners].sort((a, b) => angle(a) - angle(b));
  const first = around.reduce((best, [x, y], index) => (x + y < around[best][0] + around[best][1] ? index : best), 0);
  const ordered = around.map((_, index) => around[(first + index) % around.length]);
  const convex = ordered.every(([x, y], index) => {
    const [x1, y1] = ordered[(index + 1) % 4];
    const [x2, y2] = ordered[(index + 2) % 4];
    return (x1 - x) * (y2 - y1) - (y1 - y) * (x2 - x1) > 1;
  });
  return convex ? ordered : undefined;
};

/** Takes the corners of a unit square, clockwise from the origin, to the given points. */
export const unitSquareTo = ([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: readonly XY[]): Homography => {
  const [dx1, dy1, dx2, dy2] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2];
  const [sx, sy] = [x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / determinant;
  const h = (dx1 * sy - sx * dy1) / determinant;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
};

const depthAt = (m: Homography, x: number, y: number) => m[6] * x + m[7] * y + 1;
/** Where a homography takes a place. */
export const project = (m: Homography, x: number, y: number): XY => {
  const depth = depthAt(m, x, y);
  return [(m[0] * x + m[1] * y + m[2]) / depth, (m[3] * x + m[4] * y + m[5]) / depth];
};

/**
 * How many times longer the marked shape is across than down, from its perspective. The lens is taken to be a usual
 * one, which is near enough to tell which way round a sheet of paper lies.
 */
const aspectOf = (square: Homography, { width, height }: Size) => {
  const focal = 0.75 * Math.max(width, height);
  const length = (x: number, y: number, z: number) =>
    Math.hypot((x - (width / 2) * z) / focal, (y - (height / 2) * z) / focal, z);
  return length(square[0], square[3], square[6]) / length(square[1], square[4], square[7]);
};

/** How many times longer a shape is across than down, given its corners in a photo, in order. */
export const aspectOfCorners = (corners: readonly XY[], photo: Size) => aspectOf(unitSquareTo(corners), photo);

// The part of a convex polygon where `inside` is positive; `inside` must be linear
const clip = (polygon: readonly XY[], inside: (point: XY) => number): XY[] =>
  polygon.flatMap((point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    const [here, there] = [inside(point), inside(next)];
    const kept = here >= 0 ? [point] : [];
    if (here >= 0 === there >= 0) return kept;
    const t = here / (here - there);
    return [...kept, [point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t] as const];
  });

const cornersOf = ({ x, y, width, height }: FloorArea): XY[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];

/** The smallest area that holds the given places. */
export const areaAround = (points: readonly XY[]): FloorArea => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

/** The floor within `reach` of a place, as far as the photo's edges, leaving out what is so far off that it is blurred. */
const floorInPhoto = (
  photo: Pixels,
  toPhoto: Homography,
  [cx, cy]: XY,
  reach: number,
  leastDepth = 0.02,
): FloorArea => {
  const nearest = depthAt(toPhoto, cx, cy);
  let floor = cornersOf({ x: cx - reach, y: cy - reach, width: reach * 2, height: reach * 2 });
  // Depth is linear over the floor, and is less further from the camera
  floor = clip(floor, ([x, y]) => depthAt(toPhoto, x, y) - nearest * leastDepth);
  const [a, b, c, d, e, f, g, h] = toPhoto;
  floor = clip(floor, ([x, y]) => a * x + b * y + c);
  floor = clip(floor, ([x, y]) => d * x + e * y + f);
  floor = clip(floor, ([x, y]) => photo.width * (g * x + h * y + 1) - (a * x + b * y + c));
  floor = clip(floor, ([x, y]) => photo.height * (g * x + h * y + 1) - (d * x + e * y + f));
  const around = areaAround(floor);
  const [x, y] = [Math.floor(around.x), Math.floor(around.y)];
  return { x, y, width: Math.ceil(around.x + around.width) - x, height: Math.ceil(around.y + around.height) - y };
};

// How far from what was marked to go, in lengths of its longer side
const REACH = 3.5;

/**
 * Finds the floor in a photo from four corners marked on it, which are of something of the given size, whichever way
 * round it lies. Undefined if the corners don't make a four-sided shape.
 */
export const straightenPhoto = (photo: Pixels, corners: readonly XY[], size: Size): StraightenedPhoto | undefined => {
  const ordered = orderCorners(corners);
  if (!ordered) return undefined;
  const square = unitSquareTo(ordered);
  const [short, long] = [Math.min(size.width, size.height), Math.max(size.width, size.height)];
  const across = aspectOf(square, photo) > 1;
  const marked = { x: 0, y: 0, width: across ? long : short, height: across ? short : long };
  const toPhoto = square.map((value, index) =>
    index % 3 === 0 ? value / marked.width : index % 3 === 1 ? value / marked.height : value,
  );
  const view = floorInPhoto(photo, toPhoto, [marked.width / 2, marked.height / 2], REACH * long);
  return { photo, toPhoto, marked, view };
};

/** The homography that does `first` and then `second`. */
const compose = (second: Homography, first: Homography): Homography => {
  const product = [0, 3, 6].flatMap((row) =>
    [0, 1, 2].map(
      (column) =>
        second[row] * first[column] + second[row + 1] * first[column + 3] + second[row + 2] * first[column + 6],
    ),
  );
  return product.map((value) => value / product[8]);
};

const inverse = ([a, b, c, d, e, f, g, h, i]: Homography): Homography => {
  const adjugate = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]; // prettier-ignore
  return adjugate.map((value) => value / adjugate[8]);
};

/** The floor straightened again, so that a shape on it with the given corners becomes a rectangle at 0, 0. */
export const throughSquare = (
  { photo, toPhoto, marked }: StraightenedPhoto,
  corners: readonly XY[],
  { width, height }: Size,
): StraightenedPhoto => {
  const back = compose(unitSquareTo(corners), [1 / width, 0, 0, 0, 1 / height, 0, 0, 0, 1]);
  const forward = inverse(back);
  const straightToPhoto = compose(toPhoto, back);
  return {
    photo,
    toPhoto: straightToPhoto,
    marked: areaAround(cornersOf(marked).map(([x, y]) => project(forward, x, y))),
    view: floorInPhoto(photo, straightToPhoto, [width / 2, height / 2], REACH * Math.max(width, height)),
  };
};

/**
 * The floor turned clockwise about the middle of what was marked, as that may not lie square to a pattern on it. This is
 * for a photo that hasn't been turned already.
 */
export const turnFloor = (straightened: StraightenedPhoto, degrees: number): StraightenedPhoto => {
  if (degrees === 0) return straightened;
  const { photo, toPhoto, marked } = straightened;
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const [cx, cy] = [marked.x + marked.width / 2, marked.y + marked.height / 2];
  // From a place on the turned floor back to where it was
  const back = [cos, sin, cx - cos * cx - sin * cy, -sin, cos, cy + sin * cx - cos * cy, 0, 0, 1];
  const turnedToPhoto = compose(toPhoto, back);
  return {
    photo,
    toPhoto: turnedToPhoto,
    marked: areaAround(
      cornersOf(marked).map(([x, y]) => [cx + cos * (x - cx) - sin * (y - cy), cy + sin * (x - cx) + cos * (y - cy)]),
    ),
    view: floorInPhoto(photo, turnedToPhoto, [cx, cy], REACH * Math.max(marked.width, marked.height)),
  };
};

// How far to go for what needs more of the floor, in millimetres, unless it is this much smaller in the photo there
const WIDE_REACH_MM = 4000;
const WIDE_LEAST_DEPTH = 0.4;

/** The same floor with as much of it in view as is clear in the photo, for what is larger than tiles, such as boards. */
export const withWideView = (straightened: StraightenedPhoto): StraightenedPhoto => {
  const { photo, toPhoto, marked } = straightened;
  const middle: XY = [marked.x + marked.width / 2, marked.y + marked.height / 2];
  const reach = Math.max(WIDE_REACH_MM, REACH * Math.max(marked.width, marked.height));
  return { ...straightened, view: floorInPhoto(photo, toPhoto, middle, reach, WIDE_LEAST_DEPTH) };
};

/** Whether places on the floor are in the photo, and in the part of it worth showing. */
export const arePointsInPhoto = ({ photo, toPhoto, view }: StraightenedPhoto, points: readonly XY[]) =>
  points.every(([x, y]) => {
    if (x < view.x || y < view.y || x > view.x + view.width || y > view.y + view.height) return false;
    if (depthAt(toPhoto, x, y) <= 0) return false;
    const [u, v] = project(toPhoto, x, y);
    return u >= 0 && v >= 0 && u <= photo.width && v <= photo.height;
  });

/** Whether all of an area is in the photo. */
export const isInPhoto = (straightened: StraightenedPhoto, area: FloorArea) =>
  arePointsInPhoto(straightened, cornersOf(area));

/** Whether areas overlap, or are closer than `gap`. */
export const overlaps = (area: FloorArea, other: FloorArea, gap = 0) =>
  area.x < other.x + other.width + gap &&
  area.x + area.width > other.x - gap &&
  area.y < other.y + other.height + gap &&
  area.y + area.height > other.y - gap;

/** An area to start from: a clear square beside what was marked, as large as there is room for up to a size to suit it. */
export const suggestedArea = (straightened: StraightenedPhoto): FloorArea => {
  const { marked, view } = straightened;
  const long = Math.max(marked.width, marked.height);
  const step = long / 12;
  for (let size = long * 1.4; size > long / 6; size *= 0.85) {
    const side = size >= 100 ? Math.floor(size / 50) * 50 : Math.max(MINIMUM_AREA_MM, Math.round(size));
    let best: { area: FloorArea; distance: number } | undefined;
    for (let y = view.y; y + side <= view.y + view.height; y += step) {
      for (let x = view.x; x + side <= view.x + view.width; x += step) {
        const area = { x: Math.round(x), y: Math.round(y), width: side, height: side };
        const distance = Math.hypot(
          x + side / 2 - marked.x - marked.width / 2,
          y + side / 2 - marked.y - marked.height / 2,
        );
        if (best && best.distance <= distance) continue;
        // Clear of the shadow it casts, too
        if (!overlaps(area, marked, long / 20) && isInPhoto(straightened, area)) best = { area, distance };
      }
    }
    if (best) return best.area;
  }
  return marked;
};

/** How many of the photo's pixels there are to a millimetre in the middle of an area. */
export const photoScale = (toPhoto: Homography, { x, y, width, height }: FloorArea) => {
  const [cx, cy] = [x + width / 2, y + height / 2];
  const [u, v] = project(toPhoto, cx, cy);
  const [ux, vx] = project(toPhoto, cx + 1, cy);
  const [uy, vy] = project(toPhoto, cx, cy + 1);
  return Math.sqrt(Math.abs((ux - u) * (vy - v) - (vx - v) * (uy - u)));
};

/** Samples an area of floor. Each pixel is averaged from enough places not to be speckled; outside the photo is clear. */
export const sampleFloor = (
  { photo, toPhoto }: StraightenedPhoto,
  area: FloorArea,
  { width, height }: Size,
  maximumSamples: number,
) => {
  const result = new Float32Array(width * height * 4);
  const step = area.width / width;
  const samples = Math.min(maximumSamples, Math.max(1, Math.ceil(photoScale(toPhoto, area) * step - 0.25)));
  const { data } = photo;
  const [a, b, c, d, e, f, g, h] = toPhoto;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const to = (row * width + column) * 4;
      let count = 0;
      for (let index = 0; index < samples * samples; index++) {
        const x = area.x + ((column + ((index % samples) + 0.5) / samples) / width) * area.width;
        const y = area.y + ((row + (Math.floor(index / samples) + 0.5) / samples) / height) * area.height;
        const depth = g * x + h * y + 1;
        if (depth <= 0) continue;
        const u = (a * x + b * y + c) / depth;
        const v = (d * x + e * y + f) / depth;
        if (u < 0 || v < 0 || u > photo.width || v > photo.height) continue;
        // Between the centres of the four nearest pixels
        const px = Math.min(Math.max(u - 0.5, 0), photo.width - 1);
        const py = Math.min(Math.max(v - 0.5, 0), photo.height - 1);
        const [left, top] = [Math.floor(px), Math.floor(py)];
        const [fx, fy] = [px - left, py - top];
        const from = (top * photo.width + left) * 4;
        const right = left + 1 < photo.width ? 4 : 0;
        const below = top + 1 < photo.height ? photo.width * 4 : 0;
        for (let channel = 0; channel < 3; channel++) {
          const at = from + channel;
          const upper = data[at] * (1 - fx) + data[at + right] * fx;
          const lower = data[at + below] * (1 - fx) + data[at + below + right] * fx;
          result[to + channel] += upper * (1 - fy) + lower * fy;
        }
        count++;
      }
      if (count === 0) continue;
      for (let channel = 0; channel < 3; channel++) result[to + channel] /= count;
      result[to + 3] = 255;
    }
  }
  return result;
};

const toPixels = (values: Float32Array, { width, height }: Size): Pixels => ({
  width,
  height,
  data: Uint8ClampedArray.from(values),
});

/** The straightened floor, to choose an area on, with at most `maximum` pixels along its longer side. */
export const floorPicture = (straightened: StraightenedPhoto, maximum: number): Pixels => {
  const { view } = straightened;
  const scale = maximum / Math.max(view.width, view.height);
  const size = {
    width: Math.max(1, Math.round(view.width * scale)),
    height: Math.max(1, Math.round(view.height * scale)),
  };
  return toPixels(sampleFloor(straightened, view, size, 2), size);
};

// The terms of a gentle change in light across an area, given places from -1 to 1
const lightTerms = (x: number, y: number) => [1, x, y, x * x, y * y];
const BLOCKS = 12;

/** Solves a set of linear equations, each a row ending with its constant. */
export const solve = (rows: number[][]) => {
  const size = rows.length;
  for (let column = 0; column < size; column++) {
    let pivot = column;
    for (let row = column + 1; row < size; row++) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    }
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    for (let row = 0; row < size; row++) {
      if (row === column) continue;
      const factor = rows[row][column] / rows[column][column];
      for (let index = column; index <= size; index++) rows[row][index] -= factor * rows[column][index];
    }
  }
  return rows.map((row, index) => row[size] / row[index]);
};

/**
 * Divides out a gentle change in light across the area, which is `inner` within the values given. What doesn't change
 * gently, such as a pattern of light and dark tiles, is left as it is.
 */
const evenLight = (values: Float32Array, size: Size, inner: FloorArea) => {
  const place = (at: number, from: number, length: number) => ((at + 0.5 - from) / length) * 2 - 1;
  for (let channel = 0; channel < 3; channel++) {
    // Averages of blocks, so that the grain of the floor doesn't count against the fit
    const sums = new Float64Array(BLOCKS * BLOCKS);
    const counts = new Float64Array(BLOCKS * BLOCKS);
    for (let row = 0; row < inner.height; row++) {
      for (let column = 0; column < inner.width; column++) {
        const block = Math.floor((row * BLOCKS) / inner.height) * BLOCKS + Math.floor((column * BLOCKS) / inner.width);
        sums[block] += values[((row + inner.y) * size.width + column + inner.x) * 4 + channel];
        counts[block]++;
      }
    }
    const equations = lightTerms(0, 0).map(() => Array<number>(6).fill(0));
    const blocks = [...sums].flatMap((sum, block) => {
      if (counts[block] === 0) return [];
      const terms = lightTerms(
        (((block % BLOCKS) + 0.5) / BLOCKS) * 2 - 1,
        ((Math.floor(block / BLOCKS) + 0.5) / BLOCKS) * 2 - 1,
      );
      const value = sum / counts[block];
      terms.forEach((term, row) => {
        terms.forEach((other, column) => (equations[row][column] += term * other));
        equations[row][5] += term * value;
      });
      return [{ terms, value }];
    });
    const fit = solve(equations);
    const light = (terms: number[]) => terms.reduce((sum, term, index) => sum + term * fit[index], 0);
    const mean = blocks.reduce((sum, { value }) => sum + value, 0) / blocks.length;
    const spread = blocks.reduce((sum, { value }) => sum + (value - mean) ** 2, 0);
    const left = blocks.reduce((sum, { terms, value }) => sum + (value - light(terms)) ** 2, 0);
    if (!(mean > 1) || !(spread > 0)) continue;
    // A slope fits plain halves, light and dark, up to 0.75, so only a better fit than that is the light
    const strength = Math.min(1, Math.max(0, (1 - left / spread - 0.75) / 0.15));
    for (let row = 0; row < size.height; row++) {
      for (let column = 0; column < size.width; column++) {
        const here = light(lightTerms(place(column, inner.x, inner.width), place(row, inner.y, inner.height)));
        const gain = Math.min(2.5, Math.max(0.4, mean / Math.max(here, 1)));
        values[(row * size.width + column) * 4 + channel] *= 1 + (gain - 1) * strength;
      }
    }
  }
};

/**
 * Fades one edge of the inner part into what is beyond the opposite edge, so that it carries on from there when
 * repeated. `beyond` is 1 when that is after the inner part, -1 when it is before it, and 0 when there is nothing to
 * use, when the two edges are faded into their average instead.
 */
const joinEdges = (
  values: Float32Array,
  size: Size,
  inner: FloorArea,
  axis: "x" | "y",
  beyond: number,
  margin: number,
) => {
  const horizontal = axis === "x";
  const [start, length] = horizontal ? [inner.x, inner.width] : [inner.y, inner.height];
  // Rows beyond the inner part are joined too, as they are used to join the other way
  const lines = horizontal ? size.height : size.width;
  const at = (along: number, line: number) =>
    (horizontal ? line * size.width + start + along : (start + along) * size.width + line) * 4;
  // The places in the strip that is changed, each with what it is mixed with and how much of that at most
  const pairs: { to: number; from: number; share: number }[] = [];
  for (let index = 0; index < margin; index++) {
    const fade = 1 - (index + 0.5) / margin;
    const share = fade * fade * (3 - 2 * fade);
    if (beyond === 1) pairs.push({ to: index, from: length + index, share });
    else if (beyond === -1) pairs.push({ to: length - 1 - index, from: -1 - index, share });
    else {
      pairs.push({ to: index, from: length - 1 - index, share: share / 2 });
      pairs.push({ to: length - 1 - index, from: index, share: share / 2 });
    }
  }
  if (pairs.length === 0) return;
  for (let channel = 0; channel < 3; channel++) {
    let [sumA, sumB, squareA, squareB, product, count] = [0, 0, 0, 0, 0, 0];
    for (let line = 0; line < lines; line++) {
      for (const { to, from } of pairs) {
        const [a, b] = [values[at(to, line) + channel], values[at(from, line) + channel]];
        sumA += a;
        sumB += b;
        squareA += a * a;
        squareB += b * b;
        product += a * b;
        count++;
      }
    }
    const [meanA, meanB] = [sumA / count, sumB / count];
    const deviations = Math.sqrt(
      Math.max(0, squareA / count - meanA * meanA) * Math.max(0, squareB / count - meanB * meanB),
    );
    // How alike the two are: a grain that differs would be flattened by averaging it, and a pattern that repeats isn't
    const alike = deviations > 0 ? Math.max(0, Math.min(1, (product / count - meanA * meanB) / deviations)) : 1;
    for (let line = 0; line < lines; line++) {
      const mixed = pairs.map(({ to, from, share }) => {
        const keep = 1 - share;
        const mean = meanA * keep + meanB * share;
        const value = values[at(to, line) + channel] * keep + values[at(from, line) + channel] * share;
        return mean + (value - mean) / Math.sqrt(keep * keep + share * share + 2 * keep * share * alike);
      });
      pairs.forEach(({ to }, index) => (values[at(to, line) + channel] = mixed[index]));
    }
  }
};

/** Blurs a repeated picture, of `channels` values to a pixel, going round its edges so that it still repeats. */
const blurRepeated = (values: Float32Array, { width, height }: Size, channels: number, sigma: number) => {
  // Three averages in a row are near enough to a Gaussian blur, and take no longer for a larger one
  const radius = Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2);
  let from = values;
  if (radius === 0) return from;
  for (const [length, step, lines, lineStep] of [
    [width, channels, height, width * channels],
    [height, width * channels, width, channels],
  ]) {
    for (let pass = 0; pass < 3; pass++) {
      const to = new Float32Array(values.length);
      for (let line = 0; line < lines; line++) {
        for (let channel = 0; channel < channels; channel++) {
          const start = line * lineStep + channel;
          const at = (index: number) => from[start + (((index % length) + length) % length) * step];
          let sum = 0;
          for (let index = -radius; index <= radius; index++) sum += at(index);
          for (let index = 0; index < length; index++) {
            to[start + index * step] = sum / (2 * radius + 1);
            sum += at(index + radius + 1) - at(index - radius);
          }
        }
      }
      from = to;
    }
  }
  return from;
};

const median = (values: Float32Array) => values.slice().sort()[values.length >> 1];

/**
 * Takes the marks out of a texture that repeats, as even faint ones show once they are in a grid: patches of another
 * shade or colour are evened out, leaving the grain, and small spots are covered with another part of the texture.
 * This takes out a pattern as well.
 */
const evenMarks = (values: Float32Array, size: Size, pixelsPerMm: number) => {
  const { width, height } = size;
  const patches = blurRepeated(values, size, 4, MARK_BLUR_MM * pixelsPerMm);
  for (let channel = 0; channel < 3; channel++) {
    let sum = 0;
    for (let index = channel; index < values.length; index += 4) sum += values[index];
    const mean = sum / (width * height);
    for (let index = channel; index < values.length; index += 4) values[index] *= mean / Math.max(patches[index], 1);
  }

  const brightness = Float32Array.from(
    { length: width * height },
    (_, index) => (values[index * 4] + values[index * 4 + 1] + values[index * 4 + 2]) / 3,
  );
  const spots = blurRepeated(brightness, size, 1, SPOT_BLUR_MM * pixelsPerMm);
  const middle = median(spots);
  const differences = spots.map((value) => Math.abs(value - middle));
  // The standard deviation, if it weren't for the spots
  const usual = 1.4826 * median(differences);
  if (!(usual > 0)) return;
  const found = differences.map((difference) => Math.min(1, Math.max(0, (difference / usual - 3) / 1.5)));
  const shares = blurRepeated(found, size, 1, pixelsPerMm);
  const [across, down] = [Math.floor(width / 3), Math.floor(height / 2)];
  const original = values.slice();
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column;
      const share = Math.min(1, shares[index] * 2);
      if (share <= 0) continue;
      const other = ((row + down) % height) * width + ((column + across) % width);
      for (let channel = 0; channel < 3; channel++) {
        const at = index * 4 + channel;
        values[at] = original[at] * (1 - share) + original[other * 4 + channel] * share;
      }
    }
  }
};

/**
 * A texture of an area of the floor that can be repeated, with at most `maximum` pixels along its longer side. Evening
 * out its marks suits a plain floor, not one with a pattern.
 */
export const makeTexture = (
  straightened: StraightenedPhoto,
  area: FloorArea,
  { evenOutMarks = false, maximum = MAXIMUM_TEXTURE_PX }: { evenOutMarks?: boolean; maximum?: number } = {},
): Pixels => {
  const long = Math.max(area.width, area.height);
  // No finer than the photo
  const scale = Math.min(maximum / long, Math.max(photoScale(straightened.toPhoto, area), 32 / long));
  const size = {
    width: Math.max(8, Math.round(area.width * scale)),
    height: Math.max(8, Math.round(area.height * scale)),
  };
  const margins = { x: Math.round(size.width * JOIN_FRACTION), y: Math.round(size.height * JOIN_FRACTION) };
  const perPixel = { x: area.width / size.width, y: area.height / size.height };
  // What was marked is in the way unless it is part of the floor, such as a tile
  const isFloor = overlaps(area, straightened.marked);
  const around = [1, -1, 0]
    .flatMap((x) => [1, -1, 0].map((y) => ({ x, y })))
    .sort((a, b) => Math.abs(b.x) + Math.abs(b.y) - Math.abs(a.x) - Math.abs(a.y))
    .map((beyond) => {
      const before = { x: beyond.x === -1 ? margins.x : 0, y: beyond.y === -1 ? margins.y : 0 };
      const outer = {
        width: size.width + Math.abs(beyond.x) * margins.x,
        height: size.height + Math.abs(beyond.y) * margins.y,
      };
      const floor = {
        x: area.x - before.x * perPixel.x,
        y: area.y - before.y * perPixel.y,
        width: outer.width * perPixel.x,
        height: outer.height * perPixel.y,
      };
      return { beyond, before, outer, floor };
    })
    .find(
      ({ beyond, floor }) =>
        (beyond.x === 0 && beyond.y === 0) ||
        (isInPhoto(straightened, floor) && (isFloor || !overlaps(floor, straightened.marked))),
    )!;
  const { beyond, before, outer, floor } = around;
  const inner = { ...before, ...size };
  const values = sampleFloor(straightened, floor, outer, 4);
  evenLight(values, outer, inner);
  joinEdges(values, outer, inner, "x", beyond.x, margins.x);
  joinEdges(values, outer, inner, "y", beyond.y, margins.y);
  const tile = new Float32Array(size.width * size.height * 4);
  for (let row = 0; row < size.height; row++) {
    const from = ((row + inner.y) * outer.width + inner.x) * 4;
    tile.set(values.subarray(from, from + size.width * 4), row * size.width * 4);
  }
  if (evenOutMarks) evenMarks(tile, size, scale);
  for (let index = 3; index < tile.length; index += 4) tile[index] = 255;
  return toPixels(tile, size);
};

/** The average colour of a picture, as light adds up, as six hex digits. */
export const averageColour = ({ data }: Pixels) =>
  [0, 1, 2]
    .map((channel) => {
      let sum = 0;
      for (let index = channel; index < data.length; index += 4) sum += (data[index] / 255) ** 2.2;
      return Math.round((sum / (data.length / 4)) ** (1 / 2.2) * 255);
    })
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
