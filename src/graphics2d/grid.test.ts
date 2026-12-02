import { describe, expect, it } from "vitest";
import { gridLineSpacings } from "./planView2DHelpers";

describe("2D grid", () => {
  it("draws metre lines, adding 100mm lines when chosen or, in auto, when zoomed in closely", () => {
    // Scales are in pixels per metre
    expect(gridLineSpacings("auto", 30)).toEqual([1]);
    expect(gridLineSpacings("auto", 150)).toEqual([0.1, 1]);
    expect(gridLineSpacings(1000, 500)).toEqual([1]);
    expect(gridLineSpacings(100, 50)).toEqual([0.1, 1]);
  });

  it("leaves out lines too close together to see apart", () => {
    expect(gridLineSpacings(100, 30)).toEqual([1]);
    expect(gridLineSpacings(1000, 3)).toEqual([]);
  });
});
