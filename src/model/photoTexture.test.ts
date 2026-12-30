import { describe, expect, it } from "vitest";
import {
  averageColour,
  isInPhoto,
  makeTexture,
  orderCorners,
  straightenPhoto,
  suggestedArea,
  turnFloor,
  type Pixels,
  type XY,
} from "./photoTexture";

const noise = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/**
 * A photo, 800 × 600, of a floor looked down on from an angle. `floor` gives the brightness of a place on it in
 * millimetres, and the corners are of a rectangle at its origin.
 */
const photograph = (floor: (x: number, y: number) => number, sheet: { width: number; height: number }) => {
  const [width, height, focal, tilt, distance] = [800, 600, 600, 0.5, 1100];
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
  const project = (x: number, y: number): XY => {
    const depth = distance - y * sin;
    return [width / 2 + (focal * x) / depth, height / 2 + (focal * y * cos) / depth];
  };
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const [u, v] = [(column + 0.5 - width / 2) / focal, (row + 0.5 - height / 2) / focal];
      const y = (v * distance) / (cos + v * sin);
      const x = u * (distance - y * sin);
      data.fill(floor(x, y), (row * width + column) * 4, (row * width + column) * 4 + 3);
    }
  }
  const corners = [
    [0, 0],
    [sheet.width, 0],
    [sheet.width, sheet.height],
    [0, sheet.height],
  ].map(([x, y]) => project(x, y));
  return { photo: { width, height, data } satisfies Pixels, corners };
};

const grey = ({ data, width }: Pixels, x: number, y: number) => data[(y * width + x) * 4];

describe("a photo of a floor", () => {
  it("puts corners in order, and refuses ones that don't make a four-sided shape", () => {
    expect(orderCorners([[90, 95], [10, 12], [8, 90], [100, 5]])).toEqual([[10, 12], [100, 5], [90, 95], [8, 90]]); // prettier-ignore
    expect(orderCorners([[0, 0], [100, 0], [30, 30], [0, 100]])).toBeUndefined(); // prettier-ignore
  });

  it("finds which way round a sheet lies, whichever way its size is given", () => {
    for (const sheet of [
      { width: 210, height: 297 },
      { width: 297, height: 210 },
    ]) {
      const { photo, corners } = photograph(() => 128, sheet);
      expect(straightenPhoto(photo, corners, { width: 210, height: 297 })!.marked).toMatchObject(sheet);
    }
  });

  it("straightens it, at its real size", () => {
    // Tiles 100 mm square
    const tiles = (x: number, y: number) => ((Math.floor(x / 100) + Math.floor(y / 100)) % 2 === 0 ? 200 : 60);
    const { photo, corners } = photograph(tiles, { width: 210, height: 297 });
    const straightened = straightenPhoto(photo, corners, { width: 210, height: 297 })!;
    const texture = makeTexture(straightened, { x: -200, y: 0, width: 200, height: 200 }, { maximum: 64 });
    expect([texture.width, texture.height]).toEqual([64, 64]);
    for (const [x, y, value] of [
      [16, 16, 200],
      [48, 16, 60],
      [16, 48, 60],
      [48, 48, 200],
    ]) {
      // The pattern stays, rather than being taken for a change in the light
      expect(Math.abs(grey(texture, x, y) - value)).toBeLessThan(6);
    }
  });

  it("turns the floor to line up with a pattern that what was marked isn't square to", () => {
    // Tiles 100 mm square, turned 10 degrees anticlockwise about the middle of the sheet
    const [cos, sin] = [Math.cos(Math.PI / 18), Math.sin(Math.PI / 18)];
    const tiles = (x: number, y: number) => {
      const [dx, dy] = [x - 105, y - 148.5];
      const [across, down] = [Math.floor((cos * dx - sin * dy) / 100), Math.floor((sin * dx + cos * dy) / 100)];
      return (across + down) % 2 === 0 ? 200 : 60;
    };
    const { photo, corners } = photograph(tiles, { width: 210, height: 297 });
    const straightened = straightenPhoto(photo, corners, { width: 210, height: 297 })!;
    const area = { x: -195, y: 48.5, width: 200, height: 200 };
    const texture = makeTexture(turnFloor(straightened, 10), area, { maximum: 64 });
    for (const [x, y, value] of [
      [10, 10, 200],
      [54, 10, 60],
      [10, 54, 60],
      [54, 54, 200],
    ]) {
      // prettier-ignore
      expect(Math.abs(grey(texture, x, y) - value)).toBeLessThan(6);
    }
  });

  it("evens out the light", () => {
    const carpet = (x: number, y: number) => (110 + 40 * noise(Math.floor(x / 6), Math.floor(y / 6))) * (1 + x / 900);
    const { photo, corners } = photograph(carpet, { width: 210, height: 297 });
    const straightened = straightenPhoto(photo, corners, { width: 210, height: 297 })!;
    const texture = makeTexture(straightened, { x: -330, y: -100, width: 300, height: 300 }, { maximum: 128 });
    const columns = Array.from({ length: texture.width }, (_, x) => {
      let sum = 0;
      for (let y = 0; y < texture.height; y++) sum += grey(texture, x, y);
      return sum / texture.height;
    });
    // Unevened, one side would be over 30 brighter than the other
    const quarter = (from: number) => columns.slice(from, from + 32).reduce((sum, value) => sum + value, 0) / 32;
    expect(Math.abs(quarter(0) - quarter(96))).toBeLessThan(4);
  });

  it("joins the edges, using the floor beside the area", () => {
    const blotches = (x: number, y: number) => 128 + 50 * Math.sin(x / 23 + 1) * Math.cos(y / 31);
    const { photo, corners } = photograph(blotches, { width: 210, height: 297 });
    const straightened = straightenPhoto(photo, corners, { width: 210, height: 297 })!;
    const { width, height, ...texture } = makeTexture(
      straightened,
      { x: -330, y: -100, width: 300, height: 300 },
      { maximum: 128 },
    );
    const step = (a: number, b: number, across: boolean) => {
      let sum = 0;
      for (let line = 0; line < 128; line++) {
        const at = (index: number) => texture.data[(across ? line * width + index : index * width + line) * 4];
        sum += Math.abs(at(a) - at(b));
      }
      return sum / 128;
    };
    expect([width, height]).toEqual([128, 128]);
    for (const across of [true, false]) {
      // Neighbours either side of the join differ no more than those elsewhere
      const steps = Array.from({ length: 127 }, (_, index) => step(index, index + 1, across));
      expect(step(127, 0, across)).toBeLessThanOrEqual(Math.max(...steps));
    }
  });

  it("evens out marks when asked, keeping the grain", () => {
    // A grainy floor with a stain 60 mm across in the middle of the area
    const floor = (x: number, y: number) =>
      120 + 40 * noise(Math.floor(x / 4), Math.floor(y / 4)) - (Math.hypot(x + 100, y - 100) < 30 ? 25 : 0);
    const { photo, corners } = photograph(floor, { width: 210, height: 297 });
    const straightened = straightenPhoto(photo, corners, { width: 210, height: 297 })!;
    const measure = (evenOutMarks: boolean) => {
      const texture = makeTexture(straightened, { x: -200, y: 0, width: 200, height: 200 }, { evenOutMarks });
      const scale = texture.width / 200;
      const patch = (x: number, y: number) => {
        const values: number[] = [];
        for (let dy = -15; dy < 15; dy++) {
          for (let dx = -15; dx < 15; dx++) {
            values.push(grey(texture, Math.round((x + dx) * scale), Math.round((y + dy) * scale)));
          }
        }
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        return { mean, grain: Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) };
      };
      return { stain: patch(100, 100), clean: patch(40, 40) };
    };
    const [before, after] = [measure(false), measure(true)];
    expect(before.clean.mean - before.stain.mean).toBeGreaterThan(18);
    expect(Math.abs(after.clean.mean - after.stain.mean)).toBeLessThan(4);
    expect(after.clean.grain).toBeGreaterThan(before.clean.grain * 0.8);
  });

  it("suggests an area in the photo that is clear of what was marked", () => {
    const { photo, corners } = photograph(() => 128, { width: 210, height: 297 });
    const straightened = straightenPhoto(photo, corners, { width: 210, height: 297 })!;
    const area = suggestedArea(straightened);
    expect(isInPhoto(straightened, area)).toBe(true);
    expect(area.width).toBeGreaterThanOrEqual(300);
    expect(area.x >= 210 || area.x + area.width <= 0 || area.y >= 297 || area.y + area.height <= 0).toBe(true);
  });

  it("averages colours", () => {
    expect(averageColour({ width: 1, height: 1, data: Uint8ClampedArray.of(18, 52, 86, 255) })).toBe("123456");
  });
});
