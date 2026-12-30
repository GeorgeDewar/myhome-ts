import { describe, expect, it } from "vitest";
import type { JsonFloorCoveringBoundary, JsonPlan, JsonRoom, JsonRoomDefaults } from "../json/Document";
import { Plan } from "../Plan";
import { carpetEdgings, edgingOutline } from "./carpetEdging";
import { floorCoveringPieces } from "./floorCoverings";

type Side = { covering?: "none" | "carpet" | "vinyl"; offset?: number } & Partial<JsonRoom>;

// Two rooms 4m wide and 3m deep, side by side inside walls 90mm wide, with a doorway 900mm wide in the wall between them
// (x = 4), or no wall there but a virtual one, and a doorway to outside in the west room's west wall
const edgings = (west: Side, east: Side, virtual = false, floorCoveringBoundary?: JsonFloorCoveringBoundary) => {
  const wall = (id: string, start: [number, number], end: [number, number], rest: object = {}) => ({
    id,
    type: "timberFramed",
    start,
    end,
    ...rest,
  });
  const room = (id: string, walls: string[], { covering = "carpet", offset, ...rest }: Side) => ({
    id,
    name: id,
    defaults: { floor: { covering: { type: covering }, ...(offset ? { offset } : {}) } } as JsonRoomDefaults,
    walls: walls.map((ref) => ({ ref })),
    ...rest,
  });
  const plan = Plan.fromJson({
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            walls: [
              wall("northWest", [0, 0], [4000, 0]),
              wall("northEast", [4000, 0], [8000, 0]),
              wall("east", [8000, 0], [8000, 3000]),
              wall("southEast", [8000, 3000], [4000, 3000]),
              wall("southWest", [4000, 3000], [0, 3000]),
              wall("west", [0, 3000], [0, 0], { openings: [{ id: "outside", width: 900, distanceAlongWall: 1500 }] }),
              wall(
                "between",
                [4000, 0],
                [4000, 3000],
                virtual
                  ? { virtual }
                  : { openings: [{ id: "door", width: 900, distanceAlongWall: 1500, floorCoveringBoundary }] },
              ),
            ],
            rooms: [
              room("West", ["northWest", "between", "southWest", "west"], west),
              room("East", ["northEast", "east", "southEast", "between"], east),
            ],
          },
        ],
      },
    ],
  } as unknown as JsonPlan);
  return carpetEdgings(floorCoveringPieces(plan.buildings[0].levels[0]));
};

/** The outline's least and greatest x and y, in millimetres. */
const extent = (edging: ReturnType<typeof edgings>[number]) => {
  const [ring] = edgingOutline(edging);
  const [xs, ys] = [0, 1].map((axis) => ring.map((point) => point[axis] * 1000));
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(Math.round);
};

describe("carpetEdgings", () => {
  it("edges a carpet across a doorway to another covering, reaching further over that than over the carpet", () => {
    const found = edgings({}, { covering: "vinyl" });
    expect(found).toHaveLength(1);
    expect(extent(found[0])).toEqual([3988, 4026, 1050, 1950]);
    expect(found[0]).toMatchObject({ carpetTop: 0.018, floorTop: 0.003, room: { name: "West" } });
  });

  it("edges a carpet against a bare floor, whichever side the carpet is on", () => {
    const [edging, ...others] = edgings({ covering: "none" }, {});
    expect(others).toEqual([]);
    expect(extent(edging)).toEqual([3974, 4012, 1050, 1950]);
    expect(edging).toMatchObject({ carpetTop: 0.018, floorTop: 0, room: { name: "East" } });
  });

  it("runs between the walls where rooms are open to each other", () => {
    const [edging] = edgings({}, { covering: "vinyl" }, true);
    expect(extent(edging)).toEqual([3988, 4026, 45, 2955]);
  });

  it("follows the covering to where it ends in the doorway", () => {
    const at = (west: Side, east: Side, boundary: JsonFloorCoveringBoundary) =>
      edgings(west, east, false, boundary).map(extent);
    const vinyl: Side = { covering: "vinyl" };
    expect(at({}, vinyl, { position: "faceB" })).toEqual([[4033, 4071, 1050, 1950]]);
    expect(at({}, vinyl, { position: "faceA", setback: 10 })).toEqual([[3953, 3991, 1050, 1950]]);
    expect(at(vinyl, {}, { position: "faceA" })).toEqual([[3929, 3967, 1050, 1950]]);
    // At the far face of a doorway to a lower room, it would hang over the step
    expect(at({}, { ...vinyl, offset: 100 }, { position: "faceB" })).toEqual([]);
    expect(at({}, { ...vinyl, offset: 100 }, { position: "faceA" })).toEqual([[3943, 3981, 1050, 1950]]);
  });

  it("has none between two carpets, without a carpet, or towards outside", () => {
    expect(edgings({}, {})).toEqual([]);
    expect(edgings({ covering: "vinyl" }, { covering: "none" })).toEqual([]);
    expect(edgings({}, { outdoor: true })).toEqual([]);
    expect(edgings({}, { attic: true })).toEqual([]);
  });

  it("lies on the carpet's own floor in a doorway to a lower room, but not at an open step", () => {
    const lower: Side = { covering: "vinyl", offset: 100 };
    expect(edgings({}, lower)).toMatchObject([{ carpetTop: 0.018, floorTop: 0 }]);
    expect(edgings({}, lower, true)).toEqual([]);
  });
});
