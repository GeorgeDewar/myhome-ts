import { describe, expect, it } from "vitest";
import { makeTexture, straightenPhoto, type Pixels, type XY } from "./photoTexture";
import {
  measuredTile,
  startingGrid,
  straightenByTiles,
  tileLines,
  withFewerTiles,
  withMoreTiles,
  type TileGrid,
} from "./tileFit";

// A photo of the floor from straight above, a pixel to a millimetre, with a sheet of paper in the middle at the bottom
const photo = (value: (x: number, y: number) => number): Pixels => {
  const [width, height] = [800, 900];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.fill(value(x, y), (y * width + x) * 4, (y * width + x) * 4 + 3);
  }
  return { width, height, data };
};
const sheet: XY[] = [[250, 650], [547, 650], [547, 860], [250, 860]]; // prettier-ignore
const floorOf = (pixels: Pixels) => straightenPhoto(pixels, sheet, { width: 210, height: 297 })!;

describe("a grid of tiles on a photo", () => {
  it("starts with four tiles each way, clear of the paper", () => {
    const grid = startingGrid(floorOf(photo(() => 128)), false);
    expect([grid.across, grid.down]).toEqual([4, 4]);
    // The paper's top edge is at 0
    expect(Math.max(...grid.corners.map(([, y]) => y))).toBeLessThanOrEqual(0);
  });

  it("starts with tiles like the one that was marked, as many as there is room for", () => {
    const grid = startingGrid(floorOf(photo(() => 128)), true);
    expect(measuredTile(grid)).toEqual({ width: 297, height: 210 });
    expect([grid.across, grid.down]).toEqual([1, 4]);
  });

  it("adds tiles where there is room for them, and takes away the last ones added", () => {
    const floor = floorOf(photo(() => 128));
    const steps = [{ corners: [[0, -400], [100, -400], [100, -300], [0, -300]], across: 1, down: 1, atStart: { across: 0, down: 0 } } as TileGrid]; // prettier-ignore
    for (;;) {
      const more = withMoreTiles(floor, steps.at(-1)!, "down", false);
      if (!more) break;
      steps.push(more);
    }
    // Three more down to the paper, then two up to the top of the photo
    expect(steps.at(-1)!.down).toBe(6);
    expect(measuredTile(steps.at(-1)!)).toEqual({ width: 100, height: 100 });
    for (let index = steps.length - 1; index > 0; index--) {
      const fewer = withFewerTiles(steps[index], "down")!;
      fewer.corners.flat().forEach((value, at) => expect(value).toBeCloseTo(steps[index - 1].corners.flat()[at]));
    }
    expect(withFewerTiles(steps[0], "down")).toBeUndefined();
  });

  it("straightens the floor by the corners of the grid", () => {
    // Light and dark tiles that lean, as they do when the paper's corners weren't placed exactly
    const lean = 0.08;
    const pixels = photo((x, y) => ((Math.floor((x - lean * y) / 100) + Math.floor(y / 100)) % 2 === 0 ? 200 : 60));
    const floor = floorOf(pixels);
    const at = (across: number, down: number): XY => [across * 100 + lean * down * 100 - 250, down * 100 - 650];
    const grid = {
      corners: [at(1, 1), at(5, 1), at(5, 5), at(1, 5)],
      across: 4,
      down: 4,
      atStart: { across: 0, down: 0 },
    };
    expect(tileLines(grid)).toHaveLength(10);
    const texture = makeTexture(
      straightenByTiles(floor, grid, { width: 400, height: 400 }),
      { x: 0, y: 0, width: 400, height: 400 },
      { maximum: 200 },
    );
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 4; column++) {
        // Near the corners of each tile, where any lean would show
        for (const [x, y] of [
          [4, 4],
          [45, 4],
          [4, 45],
          [45, 45],
        ]) {
          // prettier-ignore
          const value = texture.data[((row * 50 + y) * texture.width + column * 50 + x) * 4];
          expect(Math.abs(value - ((row + column) % 2 === 0 ? 200 : 60))).toBeLessThan(8);
        }
      }
    }
  });
});
