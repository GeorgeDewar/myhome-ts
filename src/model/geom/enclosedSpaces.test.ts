import { describe, expect, it } from "vitest";
import testPlan from "../../testData/McKeefry.json";
import { Plan } from "../Plan";
import type { JsonPlan, JsonWall } from "../json/Document";
import { enclosedSpaces } from "./enclosedSpaces";

const wall = (id: string, start: [number, number], end: [number, number]): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
});

const planWith = (walls: JsonWall[], rooms: { name: string; walls: string[] }[] = []) => {
  const json: JsonPlan = {
    buildings: [
      {
        name: "Test",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls,
            rooms: rooms.map(({ name, walls }) => ({ name, walls: walls.map((ref) => ({ ref })) })),
          },
        ],
      },
    ],
  } as JsonPlan;
  return Plan.fromJson(json).buildings[0].levels[0];
};

// A 4m by 3m box, split by a wall across it at x = 1.5m that ends on its long walls, with a stub into the right half
const box = [
  wall("south", [0, 0], [4000, 0]),
  wall("east", [4000, 0], [4000, 3000]),
  wall("north", [4000, 3000], [0, 3000]),
  wall("west", [0, 3000], [0, 0]),
  wall("split", [1500, 0], [1500, 3000]),
  wall("stub", [4000, 1500], [3000, 1500]),
];

const ids = (walls: { id: string }[]) => walls.map(({ id }) => id);
const sameCycle = (actual: string[], first: string) => {
  const start = actual.indexOf(first);
  return [...actual.slice(start), ...actual.slice(0, start)];
};

describe("enclosedSpaces", () => {
  it("finds each smallest space, with its walls in order and free ends left out", () => {
    const spaces = enclosedSpaces(planWith(box));
    expect(spaces).toHaveLength(2);
    const walls = spaces
      .map((space) => ids(space.walls))
      .sort((a, b) => a.length - b.length || a[0].localeCompare(b[0]));
    expect(sameCycle(walls[0], "split")).toEqual(["split", "north", "west", "south"]);
    expect(sameCycle(walls[1], "split")).toEqual(["split", "south", "east", "north"]);
  });

  it("gives each space's outline, through walls that end on others and walls that cross", () => {
    const crossing = [...box.slice(0, 4), wall("across", [2000, -500], [2000, 3500])];
    const spaces = enclosedSpaces(planWith(crossing));
    expect(spaces).toHaveLength(2);
    const areas = spaces.map(({ polygon }) =>
      Math.abs(
        polygon.reduce(
          (sum, p, i) => sum + p.x * polygon[(i + 1) % polygon.length].y - polygon[(i + 1) % polygon.length].x * p.y,
          0,
        ) / 2,
      ),
    );
    expect(areas[0]).toBeCloseTo(6);
    expect(areas[1]).toBeCloseTo(6);
  });

  it("lists a wall twice where a notch cuts into the space from it", () => {
    const notched = [
      ...box.slice(0, 4),
      wall("notchWest", [1500, 0], [1500, 500]),
      wall("notchNorth", [1500, 500], [2500, 500]),
      wall("notchEast", [2500, 500], [2500, 0]),
    ];
    const spaces = enclosedSpaces(planWith(notched));
    expect(spaces).toHaveLength(2);
    const room = spaces.find((space) => space.walls.length > 4)!;
    expect(sameCycle(ids(room.walls), "east")).toEqual([
      "east",
      "north",
      "west",
      "south",
      "notchWest",
      "notchNorth",
      "notchEast",
      "south",
    ]);
  });

  it("joins wall ends that miss each other by a few millimetres", () => {
    const missing = [...box.slice(0, 3), wall("west", [0, 3000], [5, 4])];
    expect(enclosedSpaces(planWith(missing))).toHaveLength(1);
  });

  it("leaves out spaces a room already covers", () => {
    const level = planWith(box, [{ name: "Left", walls: ["split", "north", "west", "south"] }]);
    const spaces = enclosedSpaces(level);
    expect(spaces).toHaveLength(1);
    expect(spaces[0].walls).toContain(level.walls.find(({ id }) => id === "east"));
  });

  it("finds nothing where walls don't enclose a space", () => {
    expect(enclosedSpaces(planWith(box.slice(0, 3)))).toEqual([]);
  });

  it("offers no space in the test plan's Shed, which has its room", () => {
    const plan = Plan.fromJson(testPlan);
    const shed = plan.buildings.find(({ name }) => name === "Shed")!.levels[0];
    expect(enclosedSpaces(shed)).toEqual([]);
  });
});
