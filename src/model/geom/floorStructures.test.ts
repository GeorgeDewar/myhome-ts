import { describe, expect, it } from "vitest";
import type { Polygon } from "polygon-clipping";
import { Distance } from "./Distance";
import type { Joists } from "../levelStructure";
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

const joists = (direction: number): Joists => ({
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
    expect(bounds(middle(bedroom.joists!.polygons)).slice(0, 2)).toEqual([-0.045, 4]);
    // The attic has no decking, so its joists rise to 0, and are cut back from the bedroom's decking under the wall
    expect(attic.joists!.top).toBe(0);
    expect(bounds(middle(attic.joists!.polygons)).slice(0, 2)).toEqual([4.045, 6.045]);
  });
});

describe("slabs", () => {
  // A house 4m by 3m on a slab with a footing, and a garage 3m wide to its east, 100mm lower, against the wall between,
  // with a garage door down to its floor in the east wall
  const plan = () => {
    const wall = (id: string, start: [number, number], end: [number, number], openings?: object[]) => ({
      id,
      type: "timberFramed",
      start,
      end,
      ...(openings ? { openings } : {}),
    });
    return Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              defaults: { floor: { structure: { type: "slab", slab: { footing: { width: 300, depth: 400 } } } } },
              walls: [
                wall("north", [0, 0], [7000, 0]),
                wall("between", [4000, 0], [4000, 3000]),
                wall(
                  "east",
                  [7000, 0],
                  [7000, 3000],
                  [{ id: "garageDoor", width: 2000, height: 2100, distanceAlongWall: 1500, distanceFromFloor: -100 }],
                ),
                wall("south", [7000, 3000], [0, 3000]),
                wall("west", [0, 3000], [0, 0]),
              ],
              rooms: [
                { name: "Lounge", walls: ["north", "between", "south", "west"].map((ref) => ({ ref })) },
                {
                  name: "Garage",
                  defaults: { floor: { offset: 100 } },
                  walls: ["north", "east", "south", "between"].map((ref) => ({ ref })),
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
  // Whether a point is in the polygons, outside their holes
  const covers = (polygons: Polygon[], [x, y]: [number, number]) => {
    const inRing = (ring: [number, number][]) =>
      ring.reduce((inside, [ax, ay], index) => {
        const [bx, by] = ring[(index + 1) % ring.length];
        return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
      }, false);
    return polygons.some(([outer, ...holes]) => inRing(outer) && !holes.some(inRing));
  };

  it("hang from each room's floor, the higher one reaching under the wall to the lower", () => {
    const [lounge, garage] = floorStructurePieces(plan().buildings[0].levels[0]);
    expect(lounge.slab).toMatchObject({ top: 0, bottom: -0.1, colour: "concrete" });
    expect(lounge.joists).toBeUndefined();
    expect(bounds(lounge.slab!.outline)).toEqual([-0.045, 4.045, -0.045, 3.045]);
    expect(garage.slab).toMatchObject({ top: -0.1, bottom: expect.closeTo(-0.2) });
    // The garage's slab meets the wall between at its middle, under the lounge's
    expect(bounds(garage.slab!.outline)).toEqual([4, 7.045, -0.045, 3.045]);
  });

  it("have footings along the edges where they reach under walls", () => {
    const [lounge, garage] = floorStructurePieces(plan().buildings[0].levels[0]);
    expect(lounge.footing).toMatchObject({ top: -0.1, bottom: -0.4 });
    expect(garage.footing).toMatchObject({ top: expect.closeTo(-0.2), bottom: -0.5 });
    // 300mm in from the outer face of the west wall, and from the garage's face of the wall between, where the lounge
    // steps down to the garage
    expect(covers(lounge.footing!.polygons, [0.2, 1.5])).toBe(true);
    expect(covers(lounge.footing!.polygons, [0.3, 1.5])).toBe(false);
    expect(covers(lounge.footing!.polygons, [2, 1.5])).toBe(false);
    expect(covers(lounge.footing!.polygons, [3.8, 1.5])).toBe(true);
    // None along the garage's side of the wall between, which the lounge's slab is under
    expect(covers(garage.footing!.polygons, [4.1, 1.5])).toBe(false);
    expect(covers(garage.footing!.polygons, [6.9, 1.5])).toBe(true);
    expect(covers(garage.footing!.polygons, [5.5, 0.1])).toBe(true);
  });

  it("rise to the level's floor under the outside walls of a lower room, but not under a door down to its floor", () => {
    const [lounge, garage] = floorStructurePieces(plan().buildings[0].levels[0]);
    expect(lounge.raised).toBeUndefined();
    expect(garage.raised).toMatchObject({ top: 0, bottom: -0.1, colour: "concrete" });
    const raised = garage.raised!.polygons;
    // Under the north and east walls, and the corner between them
    expect(covers(raised, [5.5, -0.02])).toBe(true);
    expect(covers(raised, [6.98, 0.2])).toBe(true);
    expect(covers(raised, [7.03, -0.03])).toBe(true);
    // Not under the garage door, the wall between, which the lounge's slab is under, or the garage's floor
    expect(covers(raised, [6.98, 1.5])).toBe(false);
    expect(covers(raised, [4.02, 1.5])).toBe(false);
    expect(covers(raised, [5.5, 1.5])).toBe(false);
  });

  it("have no footing unless it has a width and is deeper than the slab", () => {
    const shallow = plan();
    const level = shallow.buildings[0].levels[0];
    level.defaults = { floor: { structure: { type: "slab", slab: { thickness: 150, footing: { depth: 400 } } } } };
    expect(floorStructurePieces(level).map((piece) => piece.footing)).toEqual([undefined, undefined]);
    level.defaults = {
      floor: { structure: { type: "slab", slab: { thickness: 150, footing: { width: 300, depth: 150 } } } },
    };
    expect(floorStructurePieces(level).map((piece) => piece.footing)).toEqual([undefined, undefined]);
  });
});

describe("a room with a wall running into it and back", () => {
  it("still has its floor reach under its walls", () => {
    const wall = (id: string, start: [number, number], end: [number, number]) => ({
      id,
      type: "timberFramed",
      start,
      end,
    });
    // A partition in two pieces from the middle of the east wall into the room, which the outline goes out along and
    // back, meeting its tip twice
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              defaults: { floor: { structure: { type: "slab" } } },
              walls: [
                wall("north", [0, 0], [4000, 0]),
                wall("east", [4000, 0], [4000, 3000]),
                wall("stubA", [4000, 1500], [3500, 1500]),
                wall("stubB", [3500, 1500], [3000, 1500]),
                wall("south", [4000, 3000], [0, 3000]),
                wall("west", [0, 3000], [0, 0]),
              ],
              rooms: [
                {
                  name: "Hallway",
                  walls: ["north", "east", "stubA", "stubB", "stubB", "stubA", "east", "south", "west"].map((ref) => ({
                    ref,
                  })),
                },
              ],
            },
          ],
        },
      ],
    });
    const [hallway] = floorStructurePieces(plan.buildings[0].levels[0]);
    const points = hallway.slab!.outline.flatMap((polygon) => polygon[0]);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v) => +v.toFixed(4))).toEqual([
      -0.045, 4.045, -0.045, 3.045,
    ]);
  });
});
