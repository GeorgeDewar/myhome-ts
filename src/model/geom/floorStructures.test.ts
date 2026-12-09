import { describe, expect, it } from "vitest";
import type { Polygon } from "polygon-clipping";
import { Distance } from "./Distance";
import type { FloorStructure } from "../levelStructure";
import { joistPolygons } from "./floorStructures";

// A room 4m along x and 3m along y, in plan metres
const room: Polygon = [
  [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
    [0, 0],
  ],
];

const joists = (direction: number): FloorStructure => ({
  type: "joists",
  depth: Distance.fromJson(240),
  width: Distance.fromJson(45),
  centreSpacing: Distance.fromJson(400),
  direction,
  colour: "pine",
});

const extent = (polygon: Polygon) => {
  const xs = polygon[0].map(([x]) => x);
  const ys = polygon[0].map(([, y]) => y);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
};

describe("joist layout", () => {
  it("spaces joists from the plan's origin and cuts them to the outline", () => {
    // Along x, with centres at y = 0, 0.4, ... 2.8; the first is cut in half by the room's edge
    const along = joistPolygons(room, joists(0)).map(extent);
    expect(along).toHaveLength(8);
    expect(along[0]).toEqual([0, 4, 0, expect.closeTo(0.0225)]);
    expect(along[1]).toEqual([0, 4, expect.closeTo(0.3775), expect.closeTo(0.4225)]);
    expect(along.at(-1)).toEqual([0, 4, expect.closeTo(2.7775), expect.closeTo(2.8225)]);
  });

  it("run in the direction given, anticlockwise from the x axis", () => {
    // At 90 degrees they run along y, with centres at x = 0, 0.4, ... 4
    const across = joistPolygons(room, joists(90)).map(extent);
    expect(across).toHaveLength(11);
    expect(across[1]).toEqual([expect.closeTo(0.3775), expect.closeTo(0.4225), 0, 3]);
    // At 45 degrees, each is a slanted strip within the room
    for (const polygon of joistPolygons(room, joists(45))) {
      const [minX, maxX, minY, maxY] = extent(polygon);
      expect(minX).toBeGreaterThanOrEqual(-1e-9);
      expect(maxX).toBeLessThanOrEqual(4 + 1e-9);
      expect(minY).toBeGreaterThanOrEqual(-1e-9);
      expect(maxY).toBeLessThanOrEqual(3 + 1e-9);
    }
  });
});
