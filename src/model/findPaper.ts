/**
 * Finding a sheet of white paper in a photo of a floor. It looks for something light with four straight sides in a small
 * copy of the photo, then fits a line to each side in the photo itself. A curled corner or a shadow across the sheet
 * does little harm, as each corner is where the lines of two sides meet.
 */
import { aspectOfCorners, orderCorners, type Pixels, type Size, type XY } from "./photoTexture";

/** Lightness by rows: the lowest of red, green and blue, which white paper has high and a coloured floor has low. */
type Lightness = Size & {
  /** From 0 to about 230, which is made the lightest that there is much of, however dark the photo is. */
  values: Float32Array;
  /** What the photo's own values are multiplied by for that. */
  gain: number;
};
type Candidate = { corners: XY[]; score: number };

const SMALL_PX = 400;
const LIGHTNESS_STEP = 6;
// Parts of the photo that the sheet can take up
const LEAST_PART = 0.004;
const MOST_PART = 0.6;
// The least of the sheet that has to be light, as a shadow can fall on it
const LEAST_LIGHT = 0.6;
// Places along each side where the sheet is compared with the floor, how much lighter it has to be, and at how many
const PLACES = 9;
const LEAST_DIFFERENCE = 12;
const LEAST_CLEAR = 0.85;
// A2, A3, A4 and so on are 1.41 times as long as wide, and Letter 1.29. How long it looks is only near that, and a
// square is a tile
const LEAST_ASPECT = 1.17;
const MOST_ASPECT = 1.7;

const shrink = ({ width, height, data }: Pixels, scale: number): Lightness => {
  const small = { width: Math.floor(width / scale), height: Math.floor(height / scale) };
  const values = new Float32Array(small.width * small.height);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const sums = [0, 0, 0];
      for (let row = y * scale; row < (y + 1) * scale; row++) {
        for (let at = (row * width + x * scale) * 4, end = at + scale * 4; at < end; at += 4) {
          for (let channel = 0; channel < 3; channel++) sums[channel] += data[at + channel];
        }
      }
      values[y * small.width + x] = Math.min(...sums) / (scale * scale);
    }
  }
  const lightest = values.slice().sort()[Math.floor(values.length * 0.995)];
  const gain = Math.min(5, 230 / Math.max(1, lightest));
  return { ...small, values: values.map((value) => value * gain), gain };
};

/** The groups of neighbouring places at least as light as `least`, leaving out those that reach the photo's edge. */
const lightPatches = ({ width, height, values }: Lightness, least: number) => {
  const seen = new Uint8Array(values.length);
  const patches: number[][] = [];
  for (let start = 0; start < values.length; start++) {
    if (seen[start] || values[start] < least) continue;
    seen[start] = 1;
    // Added to as it is gone through
    const patch = [start];
    let atEdge = false;
    for (let index = 0; index < patch.length; index++) {
      const at = patch[index];
      const [x, y] = [at % width, Math.floor(at / width)];
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        atEdge = true;
        continue;
      }
      for (const next of [at - 1, at + 1, at - width, at + width]) {
        if (seen[next] || values[next] < least) continue;
        seen[next] = 1;
        patch.push(next);
      }
    }
    if (!atEdge) patches.push(patch);
  }
  return patches;
};

const cross = ([x0, y0]: XY, [x1, y1]: XY, [x2, y2]: XY) => (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);

const convexHull = (points: readonly XY[]) => {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (ordered: readonly XY[]) => {
    const hull: XY[] = [];
    for (const point of ordered) {
      while (hull.length > 1 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
      hull.push(point);
    }
    return hull.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
};

/** The four corners that keep the most of a shape with no dents, or undefined if it has fewer. */
const fourCorners = (hull: readonly XY[]) => {
  const corners = [...hull];
  while (corners.length > 4) {
    const losses = corners.map((corner, index) =>
      cross(corners[(index + corners.length - 1) % corners.length], corner, corners[(index + 1) % corners.length]),
    );
    corners.splice(losses.indexOf(Math.min(...losses)), 1);
  }
  return corners.length === 4 ? orderCorners(corners) : undefined;
};

const areaOf = (corners: readonly XY[]) =>
  Math.abs(
    corners.reduce((sum, [x, y], index) => {
      const [nextX, nextY] = corners[(index + 1) % corners.length];
      return sum + x * nextY - nextX * y;
    }, 0),
  ) / 2;

/** How well a patch would do as a sheet of paper, or undefined if it can't be one. */
const asPaper = (small: Lightness, patch: readonly number[]): Candidate | undefined => {
  const { width, height, values } = small;
  const corners = fourCorners(convexHull(patch.map((at) => [(at % width) + 0.5, Math.floor(at / width) + 0.5])));
  if (!corners) return undefined;
  const light = patch.length / areaOf(corners);
  const aspect = aspectOfCorners(corners, small);
  const long = Math.max(aspect, 1 / aspect);
  if (light < LEAST_LIGHT || !(long > LEAST_ASPECT && long < MOST_ASPECT)) return undefined;
  const at = (x: number, y: number) =>
    values[Math.min(height - 1, Math.max(0, Math.floor(y))) * width + Math.min(width - 1, Math.max(0, Math.floor(x)))];
  let [clear, difference] = [0, 0];
  corners.forEach(([x0, y0], index) => {
    const [x1, y1] = corners[(index + 1) % 4];
    const length = Math.hypot(x1 - x0, y1 - y0);
    // Out from the sheet, as its corners go clockwise
    const [outX, outY] = [((y1 - y0) / length) * 3, ((x0 - x1) / length) * 3];
    for (let place = 1; place <= PLACES; place++) {
      const along = place / (PLACES + 1);
      const [x, y] = [x0 + (x1 - x0) * along, y0 + (y1 - y0) * along];
      const lighter = at(x - outX, y - outY) - at(x + outX, y + outY);
      if (lighter > LEAST_DIFFERENCE) clear++;
      difference += lighter;
    }
  });
  const places = PLACES * 4;
  if (clear < places * LEAST_CLEAR) return undefined;
  return { corners, score: (clear / places) ** 2 * (difference / places) * Math.min(1, light) };
};

/** Where to look for a side: how far either way of where it seems to be, and how far apart to compare, in pixels. */
type Search = { reach: number; apart: number; least: number };

/** The steepest change across a side, at each of a number of places along it, as how far along and how far out it is. */
const edgePlaces = ({ width, height, data }: Pixels, [x0, y0]: XY, [x1, y1]: XY, { reach, apart, least }: Search) => {
  const lightness = (x: number, y: number) => {
    const column = Math.min(width - 1, Math.max(0, Math.floor(x)));
    const row = Math.min(height - 1, Math.max(0, Math.floor(y)));
    const at = (row * width + column) * 4;
    return Math.min(data[at], data[at + 1], data[at + 2]);
  };
  const length = Math.hypot(x1 - x0, y1 - y0);
  const [alongX, alongY] = [(x1 - x0) / length, (y1 - y0) / length];
  const steps = Math.ceil(reach * 2);
  const found: XY[] = [];
  for (let place = 0; place < 80; place++) {
    // Clear of the corners, which may be curled
    const along = length * (0.06 + (0.88 * place) / 79);
    const across = Array.from({ length: steps * 2 + 1 }, (_, step) => {
      const out = (step - steps) / 2;
      let sum = 0;
      for (let beside = -3; beside <= 3; beside++) {
        sum += lightness(x0 + alongX * (along + beside) + alongY * out, y0 + alongY * (along + beside) - alongX * out);
      }
      return sum / 7;
    });
    const changes = across.slice(apart * 2).map((outside, step) => across[step] - outside);
    const steepest = Math.max(...changes);
    if (steepest < least) continue;
    // The middle of the steep part, as a sharp edge gives the same change over several steps
    const steep = changes.flatMap((change, step) => (change > steepest * 0.9 ? [step] : []));
    const middle = (steep[0] + steep[steep.length - 1]) / 2 + apart;
    found.push([along, (middle - steps) / 2]);
  }
  return found;
};

/** The line through most of some places, as its slope and where it starts, or undefined if they aren't in a line. */
const fitLine = (places: readonly XY[]) => {
  let used = places;
  let line = { slope: 0, start: 0 };
  for (let pass = 0; pass < 6; pass++) {
    if (used.length < 40) return undefined;
    const [meanX, meanY] = [0, 1].map((axis) => used.reduce((sum, place) => sum + place[axis], 0) / used.length);
    const slope =
      used.reduce((sum, [x, y]) => sum + (x - meanX) * (y - meanY), 0) /
      used.reduce((sum, [x]) => sum + (x - meanX) ** 2, 0);
    line = { slope, start: meanY - slope * meanX };
    const distance = ([x, y]: XY) => Math.abs(y - line.start - slope * x);
    const usual = places.map(distance).sort((a, b) => a - b)[places.length >> 1];
    used = places.filter((place) => distance(place) <= Math.max(1, usual * 2.5));
  }
  return line;
};

/** Moves corners to where lines fitted to the sides meet, or gives undefined if they can't be. */
const refine = (photo: Pixels, corners: readonly XY[], search: Search): XY[] | undefined => {
  const sides = corners.map(([x0, y0], index) => {
    const [x1, y1] = corners[(index + 1) % 4];
    const line = fitLine(edgePlaces(photo, [x0, y0], [x1, y1], search));
    if (!line) return undefined;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const [alongX, alongY] = [(x1 - x0) / length, (y1 - y0) / length];
    return {
      x: x0 + alongY * line.start,
      y: y0 - alongX * line.start,
      dx: alongX + alongY * line.slope,
      dy: alongY - alongX * line.slope,
    };
  });
  const moved = corners.flatMap(([x, y], index): XY[] => {
    const [before, after] = [sides[(index + 3) % 4], sides[index]];
    if (!before || !after) return [];
    const along =
      ((after.x - before.x) * after.dy - (after.y - before.y) * after.dx) /
      (before.dx * after.dy - before.dy * after.dx);
    const corner: XY = [before.x + before.dx * along, before.y + before.dy * along];
    const inPhoto = corner[0] >= 0 && corner[1] >= 0 && corner[0] <= photo.width && corner[1] <= photo.height;
    return inPhoto && Math.hypot(corner[0] - x, corner[1] - y) < search.reach * 3 ? [corner] : [];
  });
  return moved.length === 4 ? orderCorners(moved) : undefined;
};

/** The corners of a sheet of paper in a photo, or undefined if there isn't one that is clear enough to be sure of. */
export const findPaper = (photo: Pixels): XY[] | undefined => {
  const scale = Math.max(1, Math.round(Math.max(photo.width, photo.height) / SMALL_PX));
  const small = shrink(photo, scale);
  const total = small.values.length;
  let best: Candidate | undefined;
  for (let least = 70; least < 250; least += LIGHTNESS_STEP) {
    for (const patch of lightPatches(small, least)) {
      if (patch.length < total * LEAST_PART || patch.length > total * MOST_PART) continue;
      const candidate = asPaper(small, patch);
      if (candidate && !(best && best.score >= candidate.score)) best = candidate;
    }
  }
  if (!best) return undefined;
  const rough = best.corners.map(([x, y]): XY => [x * scale, y * scale]);
  const least = LEAST_DIFFERENCE / small.gain;
  // Widely first, which finds a side that isn't sharp, then as exactly as the photo allows
  const reach = Math.max(4, scale * 4);
  const near = refine(photo, rough, { reach, apart: Math.max(2, Math.round(reach / 4)), least });
  return near && (refine(photo, near, { reach: Math.max(4, scale * 1.5), apart: 2, least }) ?? near);
};
