import { describe, expect, it } from "vitest";
import { findPaper } from "./findPaper";
import type { Pixels, XY } from "./photoTexture";

const noise = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
const isInside = (corners: readonly XY[], x: number, y: number) =>
  corners.every(([x0, y0], index) => {
    const [x1, y1] = corners[(index + 1) % corners.length];
    return (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0) >= 0;
  });

type Colour = readonly [number, number, number];
/** A photo of a grainy floor, with what `at` gives a colour for on it. */
const photograph = (at: (x: number, y: number) => Colour | undefined): Pixels => {
  const [width, height] = [900, 1200];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const grain = 30 * noise(x >> 1, y >> 1);
      data.set(at(x + 0.5, y + 0.5) ?? [120 + grain, 100 + grain, 80 + grain], (y * width + x) * 4);
    }
  }
  return { width, height, data };
};

const sheet: XY[] = [[260, 700], [560, 685], [575, 905], [250, 915]]; // prettier-ignore
const white: Colour = [215, 220, 235];

const expectSheet = (found: XY[] | undefined) => {
  expect(found).toBeDefined();
  found!.forEach(([x, y], index) => {
    expect(Math.hypot(x - sheet[index][0], y - sheet[index][1])).toBeLessThan(2);
  });
};

describe("finding paper in a photo", () => {
  it("finds the corners of a sheet", () => {
    expectSheet(findPaper(photograph((x, y) => (isInside(sheet, x, y) ? white : undefined))));
  });

  it("finds them when a shadow falls across an edge, or a corner is curled", () => {
    const shadow = (x: number, y: number) => x > 330 && x < 420 && y > 760;
    expectSheet(
      findPaper(
        photograph((x, y) =>
          !isInside(sheet, x, y) || x + y < 975 ? undefined : shadow(x, y) ? [125, 122, 125] : white,
        ),
      ),
    );
  });

  it("finds none when there is only the floor, or something square", () => {
    expect(findPaper(photograph(() => undefined))).toBeUndefined();
    // Pale tiles with dark joints
    expect(
      findPaper(photograph((x, y) => (x % 220 < 6 || y % 220 < 6 ? [70, 70, 70] : [225, 222, 215]))),
    ).toBeUndefined();
  });

  it("finds none when the sheet goes out of the photo", () => {
    const low = sheet.map(([x, y]): XY => [x, y + 350]);
    expect(findPaper(photograph((x, y) => (isInside(low, x, y) ? white : undefined)))).toBeUndefined();
  });
});
