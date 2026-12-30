/** What stands out on a straightened floor, such as the joints between tiles, for finding a pattern in it. */
import { floorPicture, overlaps, type StraightenedPhoto } from "./photoTexture";

export type FloorDetail = {
  width: number;
  height: number;
  /** Millimetres to a pixel. */
  scale: number;
  /** How much lighter each place in the view is than what is around it, by rows. */
  values: Float32Array;
  /** 1 where there is a value, which leaves out the paper, and what isn't in the photo. */
  isFloor: Uint8Array;
};

// How much lighter or darker a place can count as, so that a glare or a shadow doesn't count more than the joints
const MOST_VALUE = 14;

/** The detail of a floor, with at most `maximum` pixels along its longer side. */
export const floorDetail = (straightened: StraightenedPhoto, maximum: number, isTileMarked: boolean): FloorDetail => {
  const { view, marked } = straightened;
  const { width, height, data } = floorPicture(straightened, maximum);
  const scale = view.width / width;
  const isClear = new Uint8Array(width * height);
  const lightness = new Float32Array(width * height);
  const margin = Math.max(marked.width, marked.height) / 25;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = row * width + column;
      const place = { x: view.x + column * scale, y: view.y + row * scale, width: scale, height: scale };
      if (data[at * 4 + 3] === 0 || (!isTileMarked && overlaps(place, marked, margin))) continue;
      isClear[at] = 1;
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
        [counts, isClear[at]],
      ] as const) {
        // prettier-ignore
        totals[to] = value + totals[to - 1] + totals[to - width - 1] - totals[to - width - 2];
      }
    }
  }
  const around = Math.max(3, Math.round(maximum / 80));
  const values = new Float32Array(width * height);
  const isFloor = new Uint8Array(width * height);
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
      isFloor[at] = 1;
      values[at] = Math.min(MOST_VALUE, Math.max(-MOST_VALUE, difference));
    }
  }
  return { width, height, scale, values, isFloor };
};
