import { describe, expect, it } from "vitest";
import type { JsonPlan, JsonWall } from "../json/Document";
import { Plan } from "../Plan";
import { floatingJoists } from "./joistSupport";

const wall = (id: string, start: [number, number], end: [number, number], virtual = false): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...(virtual ? { virtual: true } : {}),
});

// A box of four walls from x = 0 to `east`, 3m deep, with its walls' ids prefixed
const box = (prefix: string, east: number, virtualEast = false) => [
  wall(`${prefix}S`, [0, 0], [east, 0]),
  wall(`${prefix}E`, [east, 0], [east, 3000], virtualEast),
  wall(`${prefix}N`, [east, 3000], [0, 3000]),
  wall(`${prefix}W`, [0, 3000], [0, 0]),
];

// Joists run along x, so their ends are at the west and east walls
const floating = (ground: JsonWall[], upper: JsonWall[], rooms: string[][]) => {
  const plan = Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          { number: 0, name: "Ground", walls: ground },
          {
            number: 1,
            name: "First",
            defaults: { floor: { structure: { type: "joists" } } },
            walls: upper,
            rooms: rooms.map((walls, index) => ({ name: `Room ${index}`, walls: walls.map((ref) => ({ ref })) })),
          },
        ],
      },
    ],
  } as JsonPlan);
  const [lower, first] = plan.buildings[0].levels;
  return { lower: floatingJoists(lower), first: floatingJoists(first), rooms: first.rooms };
};

describe("floatingJoists", () => {
  it("finds none where walls below carry both ends, nor on the lowest level", () => {
    const result = floating(box("g", 4000), box("u", 4000), [["uS", "uE", "uN", "uW"]]);
    expect(result.first.size).toBe(0);
    expect(result.lower.size).toBe(0);
  });

  it("finds the ends that reach past the last wall below", () => {
    const result = floating(box("g", 3000), box("u", 4000), [["uS", "uE", "uN", "uW"]]);
    const joists = result.first.get(result.rooms[0])!;
    // Every joist along x, and their east ends only
    expect(joists.length).toBeGreaterThan(5);
    expect(joists.every(({ ends }) => ends.length === 1 && ends[0] === "end")).toBe(true);
  });

  it("takes joists in line across rooms as one, so where they meet needs no wall below", () => {
    const upper = [
      wall("uS1", [0, 0], [2000, 0]),
      wall("uS2", [2000, 0], [4000, 0]),
      wall("uE", [4000, 0], [4000, 3000]),
      wall("uN2", [4000, 3000], [2000, 3000]),
      wall("uN1", [2000, 3000], [0, 3000]),
      wall("uW", [0, 3000], [0, 0]),
      wall("uMid", [2000, 0], [2000, 3000]),
    ];
    const result = floating(box("g", 4000), upper, [
      ["uS1", "uMid", "uN1", "uW"],
      ["uS2", "uE", "uN2", "uMid"],
    ]);
    expect(result.first.size).toBe(0);
    // With its east end floating, the whole of each joist floats, in both rooms
    const short = floating(box("g", 3000), upper, [
      ["uS1", "uMid", "uN1", "uW"],
      ["uS2", "uE", "uN2", "uMid"],
    ]);
    expect(short.first.get(short.rooms[0])?.every(({ ends }) => ends.join() === "end")).toBe(true);
    expect(short.first.get(short.rooms[0])?.length).toBe(short.first.get(short.rooms[1])?.length);
  });

  it("doesn't take virtual walls below as carrying joists", () => {
    const result = floating(box("g", 4000, true), box("u", 4000), [["uS", "uE", "uN", "uW"]]);
    expect(result.first.get(result.rooms[0])?.some(({ ends }) => ends.includes("end"))).toBe(true);
  });
});
