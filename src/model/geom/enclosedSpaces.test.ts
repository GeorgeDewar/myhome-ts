import { describe, expect, it } from "vitest";
import testPlan from "../../testData/McKeefry.json";
import { Plan } from "../Plan";
import type { JsonPlan, JsonWall } from "../json/Document";
import { areasWithoutRooms, wallAreas } from "./enclosedSpaces";
import type { Level } from "../Level";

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

// The spaces a room can be added in, picking one area each
const freeSpaces = (level: Level) => {
  const { areas, outline } = wallAreas(level);
  return areasWithoutRooms(level, areas).map(({ id }) => outline(new Set([id]))!);
};

const ids = (walls: { id: string }[]) => walls.map(({ id }) => id);
const sameCycle = (actual: string[], first: string) => {
  const start = actual.indexOf(first);
  return [...actual.slice(start), ...actual.slice(0, start)];
};

describe("areasWithoutRooms", () => {
  it("finds each smallest space, with its walls in order and free ends left out", () => {
    const spaces = freeSpaces(planWith(box));
    expect(spaces).toHaveLength(2);
    const walls = spaces
      .map((space) => ids(space.walls))
      .sort((a, b) => a.length - b.length || a[0].localeCompare(b[0]));
    expect(sameCycle(walls[0], "split")).toEqual(["split", "north", "west", "south"]);
    expect(sameCycle(walls[1], "split")).toEqual(["split", "south", "east", "north"]);
  });

  it("gives each space's outline, through walls that end on others and walls that cross", () => {
    const crossing = [...box.slice(0, 4), wall("across", [2000, -500], [2000, 3500])];
    const spaces = freeSpaces(planWith(crossing));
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
    const spaces = freeSpaces(planWith(notched));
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
    expect(freeSpaces(planWith(missing))).toHaveLength(1);
  });

  it("leaves out spaces a room already covers", () => {
    const level = planWith(box, [{ name: "Left", walls: ["split", "north", "west", "south"] }]);
    const spaces = freeSpaces(level);
    expect(spaces).toHaveLength(1);
    expect(spaces[0].walls).toContain(level.walls.find(({ id }) => id === "east"));
  });

  it("finds nothing where walls don't enclose a space", () => {
    expect(freeSpaces(planWith(box.slice(0, 3)))).toEqual([]);
  });

  it("offers no space in the test plan's Shed, which has its room", () => {
    const plan = Plan.fromJson(testPlan);
    const shed = plan.buildings.find(({ name }) => name === "Shed")!.levels[0];
    expect(freeSpaces(shed)).toEqual([]);
  });
});

describe("wallAreas", () => {
  // The box, a second box apart from it, and a box with a smaller one inside it, joined by nothing
  const apart = [
    wall("farSouth", [6000, 0], [8000, 0]),
    wall("farEast", [8000, 0], [8000, 2000]),
    wall("farNorth", [8000, 2000], [6000, 2000]),
    wall("farWest", [6000, 2000], [6000, 0]),
  ];

  it("finds every smallest area, rooms or not, in groups of joined walls", () => {
    const { areas } = wallAreas(
      planWith([...box, ...apart], [{ name: "Left", walls: ["south", "split", "north", "west"] }]),
    );
    expect(areas).toHaveLength(3);
    expect(new Set(areas.map((area) => area.group)).size).toBe(2);
  });

  it("gives the walls round the areas picked", () => {
    const { areas, outline } = wallAreas(planWith(box));
    const left = areas.find((area) => Math.min(...area.polygon.map((point) => point.x)) === 0)!;
    const both = outline(new Set(areas.map((area) => area.id)));
    expect(sameCycle(ids(both!.walls), "south")).toEqual(["south", "east", "north", "west"]);
    expect(sameCycle(ids(outline(new Set([left.id]))!.walls), "south")).toEqual(["south", "split", "north", "west"]);
  });

  it("gives no outline for areas apart, or round a hole", () => {
    const { areas, outline } = wallAreas(planWith([...box, ...apart]));
    expect(outline(new Set(areas.map((area) => area.id)))).toBeUndefined();
    // A 3m square ring of eight 1m squares round a middle one
    const grid = [0, 1000, 2000, 3000].flatMap((at) => [
      wall(`h${at}`, [0, at], [3000, at]),
      wall(`v${at}`, [at, 0], [at, 3000]),
    ]);
    const ring = wallAreas(planWith(grid));
    expect(ring.areas).toHaveLength(9);
    const middle = ring.areas.find((area) => area.polygon.every(({ x, y }) => x >= 1 && x <= 2 && y >= 1 && y <= 2))!;
    expect(ring.outline(new Set(ring.areas.filter((area) => area !== middle).map((area) => area.id)))).toBeUndefined();
    expect(ring.outline(new Set(ring.areas.map((area) => area.id)))?.walls).toHaveLength(4);
  });
});
