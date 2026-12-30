import { describe, expect, it } from "vitest";
import type { JsonOpening, JsonPlan, JsonRoom, JsonRoomDefaults } from "../json/Document";
import { Plan } from "../Plan";
import { floorCoveringPieces } from "./floorCoverings";

// Two rooms 4m wide and 3m deep, side by side inside walls 90mm wide lined with 10mm plasterboard, with a doorway 900mm
// wide in the wall between them (x = 4) and a window in the west room's north wall
const level = ({
  west = {},
  east = {},
  eastRoom = {},
  door = {},
}: {
  west?: JsonRoomDefaults;
  east?: JsonRoomDefaults;
  eastRoom?: Partial<JsonRoom>;
  door?: Partial<JsonOpening>;
} = {}) => {
  const wall = (id: string, start: [number, number], end: [number, number], openings: object[] = []) => ({
    id,
    type: "timberFramed",
    start,
    end,
    ...(openings.length > 0 ? { openings } : {}),
  });
  const room = (id: string, walls: string[], defaults: JsonRoomDefaults, rest: Partial<JsonRoom> = {}) => ({
    id,
    name: id,
    defaults,
    walls: walls.map((ref) => ({ ref })),
    ...rest,
  });
  const plan = Plan.fromJson({
    defaults: {
      interiorWall: { lining: { type: "plasterboard" } },
      floor: { covering: { type: "carpet", vinyl: { colour: "white" } } },
    },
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
              wall(
                "northWest",
                [0, 0],
                [4000, 0],
                [{ id: "window", width: 1000, height: 1000, distanceAlongWall: 2000, distanceFromFloor: 900 }],
              ),
              wall("northEast", [4000, 0], [8000, 0]),
              wall("east", [8000, 0], [8000, 3000]),
              wall("southEast", [8000, 3000], [4000, 3000]),
              wall("southWest", [4000, 3000], [0, 3000]),
              wall("west", [0, 3000], [0, 0]),
              wall("between", [4000, 0], [4000, 3000], [{ id: "door", width: 900, distanceAlongWall: 1500, ...door }]),
            ],
            rooms: [
              room("West", ["northWest", "between", "southWest", "west"], west),
              room("East", ["northEast", "east", "southEast", "between"], east, eastRoom),
            ],
          },
        ],
      },
    ],
  } as unknown as JsonPlan);
  return plan.buildings[0].levels[0];
};

const extent = (polygons: [number, number][][][]) => {
  const points = polygons.flat(2);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((value) => +value.toFixed(4));
};

describe("floorCoveringPieces", () => {
  it("covers each room inside its linings, and meets the next room's covering on the wall's line in a doorway", () => {
    const [west, east] = floorCoveringPieces(level({ east: { floor: { covering: { type: "vinyl" } } } }));
    // The window doesn't reach the floor, so the north edge is straight
    expect(extent(west.polygons)).toEqual([0.055, 4, 0.055, 2.945]);
    expect(extent(east.polygons)).toEqual([4, 7.945, 0.055, 2.945]);
    expect(west.polygons).toHaveLength(1);
    const doorway = west.polygons[0][0].filter(([x]) => x > 3.99).map(([, y]) => +y.toFixed(4));
    expect([Math.min(...doorway), Math.max(...doorway)]).toEqual([1.05, 1.95]);
    expect(west).toMatchObject({ bottom: 0, top: 0.018, covering: { type: "carpet", colour: "grey" } });
    expect(east).toMatchObject({ bottom: 0, top: 0.003, covering: { type: "vinyl", colour: "white" } });
  });

  it("leaves out rooms set to none, outdoor rooms and attic spaces", () => {
    const names = (options: Parameters<typeof level>[0]) =>
      floorCoveringPieces(level(options)).map((piece) => piece.room.name);
    expect(names({ east: { floor: { covering: { type: "none" } } } })).toEqual(["West"]);
    expect(names({ eastRoom: { outdoor: true } })).toEqual(["West"]);
    expect(names({ eastRoom: { attic: true } })).toEqual(["West"]);
  });

  // Face A of the wall between is the west room's side, and its finished faces are 55mm from its line
  const hinged = (swingDirection: "in" | "out") => ({
    id: swingDirection,
    type: "StandardDoor" as const,
    hingeSide: "left" as const,
    swingDirection,
  });
  it.each<[string, Partial<JsonOpening>, number]>([
    ["at the face its door closes flush with", { contents: [hinged("in")] }, 3.945],
    ["at the other face, for a door the other way", { contents: [hinged("out")] }, 4.055],
    ["on the wall's line if its doors differ", { contents: [hinged("out"), hinged("in")] }, 4],
    ["at a chosen face", { floorCoveringBoundary: { position: "faceA" }, contents: [hinged("out")] }, 3.945],
    ["set back from a chosen face", { floorCoveringBoundary: { position: "faceA", setback: 10 } }, 3.955],
    ["set back past the wall's line", { floorCoveringBoundary: { position: "faceB", setback: 80 } }, 3.975],
    ["set back from the door's face", { floorCoveringBoundary: { setback: 10 }, contents: [hinged("out")] }, 4.045],
    ["no further than the other face", { floorCoveringBoundary: { position: "faceB", setback: 500 } }, 3.945],
    ["in the middle, whatever the setback", { floorCoveringBoundary: { position: "middle", setback: 10 } }, 4],
  ])("changes in a doorway %s", (_, door, x) => {
    const [west, east] = floorCoveringPieces(level({ door }));
    expect([extent(west.polygons)[1], extent(east.polygons)[0]]).toEqual([x, x]);
    expect([west.polygons.length, east.polygons.length]).toEqual([1, 1]);
  });

  it("lies on a lowered floor, stopping at the step up to a doorway", () => {
    const [, east] = floorCoveringPieces(level({ east: { floor: { offset: 100 } } }));
    expect([east.bottom, +east.top.toFixed(4)]).toEqual([-0.1, -0.082]);
    expect(extent(east.polygons)).toEqual([4.055, 7.945, 0.055, 2.945]);
  });
});
