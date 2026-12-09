import { describe, expect, it } from "vitest";
import type { Polygon } from "polygon-clipping";
import { Distance } from "./Distance";
import type { FloorStructure } from "../levelStructure";
import { Plan } from "../Plan";
import { floorStructurePieces, joistPolygons } from "./floorStructures";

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

describe("floor outlines", () => {
  // A bedroom 4m by 3m, and an attic space 2m wide to its east, between the bedroom's east wall and the outside
  const plan = () => {
    const wall = (id: string, start: [number, number], end: [number, number]) => ({
      id,
      type: "timberFramed",
      start,
      end,
    });
    return Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 1,
              name: "First",
              defaults: { floor: { structure: { type: "joists" } } },
              walls: [
                wall("north", [0, 0], [6000, 0]),
                wall("knee", [4000, 0], [4000, 3000]),
                wall("east", [6000, 0], [6000, 3000]),
                wall("south", [6000, 3000], [0, 3000]),
                wall("west", [0, 3000], [0, 0]),
              ],
              rooms: [
                { name: "Bedroom", walls: ["north", "knee", "south", "west"].map((ref) => ({ ref })) },
                {
                  name: "Attic",
                  attic: true,
                  defaults: { floor: { structure: { joists: { decking: { type: "none" } } } } },
                  walls: ["north", "east", "south", "knee"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
        },
      ],
    });
  };
  const bounds = (polygons: Polygon[]) => {
    const points = polygons.flatMap((polygon) => polygon[0]);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((value) => +value.toFixed(4));
  };

  it("runs decking under the whole of a wall with no decking on its far side, outside corners included", () => {
    const [bedroom, attic] = floorStructurePieces(plan().buildings[0].levels[0]);
    // Under the outside walls to their outer faces, and under the wall to the attic to its far face
    expect(bounds(bedroom.decking!.outline)).toEqual([-0.045, 4.045, -0.045, 3.045]);
    const [outline] = bedroom.decking!.outline;
    expect(outline[0]).toHaveLength(5);
    expect(attic.decking).toBeUndefined();
  });

  it("runs joists to the outer faces of outside walls, meeting at the middle of walls between rooms", () => {
    const [bedroom, attic] = floorStructurePieces(plan().buildings[0].levels[0]);
    // Joists run along x, so they reach from the outer face of the west wall to the middle of the wall to the attic,
    // away from the outside walls at either end
    const middle = (polygons: Polygon[]) =>
      polygons.filter((polygon) => extent(polygon)[2] > 0.1 && extent(polygon)[3] < 2.9);
    expect(bounds(middle(bedroom.joists.polygons)).slice(0, 2)).toEqual([-0.045, 4]);
    // The attic has no decking, so its joists rise to 0, and are cut back from the bedroom's decking under the wall
    expect(attic.joists.top).toBe(0);
    expect(bounds(middle(attic.joists.polygons)).slice(0, 2)).toEqual([4.045, 6.045]);
  });
});
