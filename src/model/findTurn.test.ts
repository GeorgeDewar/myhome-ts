import { describe, expect, it } from "vitest";
import { findTurn } from "./findTurn";
import { straightenPhoto, type Pixels, type XY } from "./photoTexture";

const noise = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
const sheet: XY[] = [[250, 650], [547, 650], [547, 860], [250, 860]]; // prettier-ignore

/** A grainy floor from straight above, a pixel to a millimetre, with a sheet of paper on it. */
const floorWith = (lightness: (x: number, y: number) => number) => {
  const [width, height] = [800, 900];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isSheet = x > 250 && x < 547 && y > 650 && y < 860;
      const value = isSheet ? 240 : lightness(x, y) + 30 * noise(x >> 1, y >> 1);
      data.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return straightenPhoto({ width, height, data } satisfies Pixels, sheet, { width: 210, height: 297 })!;
};
const tiles = (degrees: number) => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return (x: number, y: number) => {
    const [across, down] = [cos * x + sin * y + 1000, cos * y - sin * x + 1000];
    return (
      (across % 120 < 3 || down % 120 < 3 ? 135 : 115) + 20 * noise(Math.floor(across / 120), Math.floor(down / 120))
    );
  };
};

describe("finding how far to turn a floor", () => {
  it("lines it up with the joints between tiles, and finds where they cross", () => {
    for (const degrees of [0, -7.3, 31]) {
      const floor = floorWith(tiles(degrees));
      const found = findTurn(floor, false);
      expect(found?.degrees).toBeCloseTo(-degrees, 0);
      const { view } = floor;
      // In the photo, whose own 0, 0 is where the sheet's corner is less its place in the photo
      const [x, y] = [view.x + found!.crossing[0] * view.width + 250, view.y + found!.crossing[1] * view.height + 650];
      const angle = (degrees * Math.PI) / 180;
      for (const along of [Math.cos(angle) * x + Math.sin(angle) * y, Math.cos(angle) * y - Math.sin(angle) * x]) {
        const beside = (((along + 1000 - 1.5) % 120) + 120) % 120;
        expect(Math.min(beside, 120 - beside)).toBeLessThan(4);
      }
    }
  });

  it("finds none on a plain floor, or with lines only one way", () => {
    expect(
      findTurn(
        floorWith(() => 115),
        false,
      ),
    ).toBeUndefined();
    expect(
      findTurn(
        floorWith((x, y) => (Math.abs(x - y / 5 - 200) < 4 ? 90 : 115)),
        false,
      ),
    ).toBeUndefined();
  });
});
