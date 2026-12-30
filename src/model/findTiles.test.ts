import { describe, expect, it } from "vitest";
import { findTiles } from "./findTiles";
import { straightenPhoto, type Pixels, type XY } from "./photoTexture";
import { measuredTile } from "./tileFit";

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
      const value = isSheet ? 240 : lightness(x, y) + 10 * noise(x >> 1, y >> 1);
      data.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return straightenPhoto({ width, height, data } satisfies Pixels, sheet, { width: 210, height: 297 })!;
};

/** Tiles with a joint around each and a mark on it in its own place, which come again after `repeat` of them. */
const tiles = (width: number, height: number, repeat: number) => (x: number, y: number) => {
  const [column, row] = [Math.floor(x / width), Math.floor(y / height)];
  const [across, down] = [x - column * width, y - row * height];
  if (across < 3 || down < 3) return 150;
  const which = (row % repeat) * repeat + (column % repeat);
  const [markX, markY] = [width * (0.2 + 0.6 * noise(which, 1)), height * (0.2 + 0.6 * noise(which, 2))];
  return Math.hypot(across - markX, down - markY) < 14 ? 85 : 115;
};

const expectOnJoints = (corners: readonly XY[], width: number, height: number) => {
  for (const [x, y] of corners) {
    // In the photo, and from the middle of a joint
    for (const [place, size] of [
      [x + 250 - 1.5, width],
      [y + 650 - 1.5, height],
    ]) {
      // prettier-ignore
      const beside = ((place % size) + size) % size;
      expect(Math.min(beside, size - beside)).toBeLessThan(2.5);
    }
  }
};

describe("finding the tiles of a floor", () => {
  it("puts a grid on the joints, around as many tiles as the pattern takes to repeat", () => {
    const grid = findTiles(floorWith(tiles(110, 90, 3)), false)!;
    expect([grid.across, grid.down]).toEqual([3, 3]);
    expect(Math.abs(measuredTile(grid).width - 110)).toBeLessThan(1);
    expect(Math.abs(measuredTile(grid).height - 90)).toBeLessThan(1);
    expectOnJoints(grid.corners, 110, 90);
  });

  it("finds none on a plain floor", () => {
    expect(
      findTiles(
        floorWith(() => 115),
        false,
      ),
    ).toBeUndefined();
  });
});
