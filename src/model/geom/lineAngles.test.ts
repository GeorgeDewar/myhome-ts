import { describe, expect, it } from "vitest";
import { Fence } from "../Fence";
import { lineAngles } from "./lineAngles";
import { Point2D } from "./Point2D";

type Ends = [[number, number], [number, number]];

const anglesOf = (...lines: Ends[]) =>
  lineAngles(lines.map(([from, to], index) => new Fence(`${index}`, Point2D.fromJson(from), Point2D.fromJson(to))));
const sizes = (...lines: Ends[]) =>
  anglesOf(...lines)
    .map(({ degrees }) => Math.round(degrees * 10) / 10)
    .toSorted((a, b) => a - b);

// Along the x axis
const line: Ends = [[0, 0], [4000, 0]]; // prettier-ignore

describe("lineAngles", () => {
  it("gives the inside of a corner only", () => {
    const [angle, ...others] = anglesOf(line, [[4000, 0], [4000, 3000]]); // prettier-ignore
    expect(others).toEqual([]);
    expect(angle).toMatchObject({ at: { x: 4, y: 0 }, right: true });
    expect(sizes(line, [[0, 0], [3000, 3000]])).toEqual([45]); // prettier-ignore
  });

  it("leaves out lines that carry straight on, but not where another meets them", () => {
    const next: Ends = [[4000, 0], [8000, 0]]; // prettier-ignore
    expect(sizes(line, next)).toEqual([]);
    expect(sizes(line, next, [[4000, 0], [4000, 3000]])).toEqual([90, 90]); // prettier-ignore
  });

  it("gives both sides of a line that ends partway along another, and all four where they cross", () => {
    expect(sizes(line, [[2000, 0], [3000, 3000]])).toEqual([71.6, 108.4]); // prettier-ignore
    expect(sizes(line, [[2000, -1000], [2000, 1000]])).toEqual([90, 90, 90, 90]); // prettier-ignore
  });

  it("takes a line that reaches past another only within its thickness as ending there", () => {
    // Fences are 50mm wide
    expect(sizes(line, [[2000, -20], [2000, 1000]])).toEqual([90, 90]); // prettier-ignore
  });

  it("allows a right angle for rounding, by more for short lines", () => {
    // Both 1mm out of square, which is 0.03° over 2m and 0.19° over 300mm
    expect(anglesOf(line, [[0, 0], [1, 2000]])[0].right).toBe(true); // prettier-ignore
    expect(anglesOf(line, [[0, 0], [1, 300]])[0].right).toBe(false); // prettier-ignore
    expect(anglesOf([[0, 0], [300, 0]], [[0, 0], [1, 300]])[0].right).toBe(true); // prettier-ignore
    expect(anglesOf(line, [[0, 0], [5, 2000]])[0].right).toBe(false); // prettier-ignore
  });
});
