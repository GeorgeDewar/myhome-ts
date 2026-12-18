import { describe, expect, it } from "vitest";
import type { JsonPlan, JsonWall } from "../json/Document";
import { Plan } from "../Plan";
import { floorStructurePieces } from "./floorStructures";
import { joistEnds } from "./joistBearing";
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
const floating = (ground: JsonWall[], upper: JsonWall[], rooms: string[][], roomDefaults: object[] = []) => {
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
            rooms: rooms.map((walls, index) => ({
              name: `Room ${index}`,
              walls: walls.map((ref) => ({ ref })),
              ...(roomDefaults[index] ? { defaults: roomDefaults[index] } : {}),
            })),
          },
        ],
      },
    ],
  } as JsonPlan);
  const [lower, first] = plan.buildings[0].levels;
  return {
    lower: floatingJoists(lower),
    first: floatingJoists(first),
    rooms: first.rooms,
    pieces: floorStructurePieces(first),
  };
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

  // Joists along x: the east end of each joist, and how far east any of a room's joists reach
  const eastEnd = (polygons: readonly [number, number][][][]) =>
    Math.max(...polygons.flatMap((polygon) => polygon[0].map(([x]) => x)));

  it("extends a joist end past its room to the far side of the next wall below", () => {
    const ground = box("g", 4400);
    const result = floating(ground, box("u", 4000), [["uS", "uE", "uN", "uW"]]);
    expect(result.first.size).toBe(0);
    // To the far face of the 90mm wall at 4.4m
    expect(eastEnd(result.pieces[0].joists!.polygons)).toBeCloseTo(4.445);
    // However far away that wall is
    const far = floating(box("g", 7500), box("u", 4000), [["uS", "uE", "uN", "uW"]]);
    expect(eastEnd(far.pieces[0].joists!.polygons)).toBeCloseTo(7.545);
    expect(far.first.size).toBe(0);
  });

  it("cuts back a neighbouring room's shallower joists where extended joists run, and doesn't extend into deeper ones", () => {
    // A room to 4m with the built-in 240mm joists, and an attic beside it to 5m with 90mm ones, over a wall at 4.4m
    const upper = [
      wall("uS1", [0, 0], [4000, 0]),
      wall("uS2", [4000, 0], [5000, 0]),
      wall("uE", [5000, 0], [5000, 3000]),
      wall("uN2", [5000, 3000], [4000, 3000]),
      wall("uN1", [4000, 3000], [0, 3000]),
      wall("uW", [0, 3000], [0, 0]),
      wall("uMid", [4000, 0], [4000, 3000]),
    ];
    const ground = [...box("g", 4400), wall("gFar", [5000, 0], [5000, 3000])];
    const rooms = [
      ["uS1", "uMid", "uN1", "uW"],
      ["uS2", "uE", "uN2", "uMid"],
    ];
    const attic = { floor: { structure: { joists: { depth: 90 } } } };
    const result = floating(ground, upper, rooms, [{}, attic]);
    const [room, atticPiece] = result.pieces;
    expect(eastEnd(room.joists!.polygons)).toBeCloseTo(4.445);
    // The attic's joists start where the room's stop, but for those lying on the walls below all along, which the
    // room's don't extend beside
    const between = atticPiece.joists!.polygons.filter((polygon) => polygon[0].every(([, y]) => y > 0.1 && y < 2.9));
    expect(between.length).toBeGreaterThan(3);
    expect(Math.min(...between.flatMap((polygon) => polygon[0].map(([x]) => x)))).toBeCloseTo(4.445);
    expect(result.first.size).toBe(0);
    // With the deeper joists in the attic, they extend into the room, to a wall below at 2m, and cut back its joists
    const deeper = floating([...ground, wall("gMid", [2000, 0], [2000, 3000])], upper, rooms, [
      attic,
      { floor: { structure: { joists: { depth: 240 } } } },
    ]);
    const middle = (polygons: [number, number][][][]) =>
      polygons.filter((polygon) => polygon[0].every(([, y]) => y > 0.1 && y < 2.9));
    expect(eastEnd(middle(deeper.pieces[0].joists!.polygons))).toBeCloseTo(1.955);
    const deepWest = middle(deeper.pieces[1].joists!.polygons).flatMap((polygon) => polygon[0].map(([x]) => x));
    expect(Math.min(...deepWest)).toBeCloseTo(1.955);
    expect(deeper.first.size).toBe(0);
  });

  it("gives the ends of whole joists, not where they pass from one room into the next", () => {
    const upper = [
      wall("uS1", [0, 0], [2000, 0]),
      wall("uS2", [2000, 0], [4000, 0]),
      wall("uE", [4000, 0], [4000, 3000]),
      wall("uN2", [4000, 3000], [2000, 3000]),
      wall("uN1", [2000, 3000], [0, 3000]),
      wall("uW", [0, 3000], [0, 0]),
      wall("uMid", [2000, 0], [2000, 3000], true),
    ];
    const result = floating(box("g", 4000), upper, [
      ["uS1", "uMid", "uN1", "uW"],
      ["uS2", "uE", "uN2", "uMid"],
    ]);
    const ends = joistEnds(result.pieces);
    const runs = result.pieces[0].joists!.polygons.length;
    expect(ends).toHaveLength(runs * 2);
    // Each across a joist's end, its width apart, at the outer walls rather than the virtual wall between the rooms
    for (const [from, to] of ends) {
      expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeCloseTo(0.045);
      expect(Math.abs(from.x - 2)).toBeGreaterThan(1);
    }
  });

  it("takes a joist split lengthwise between two rooms, along the wall between them, as one", () => {
    // The wall between the rooms is on the line of the joists at 1.2m
    const upper = [
      wall("uS", [0, 0], [4000, 0]),
      wall("uE1", [4000, 0], [4000, 1200]),
      wall("uE2", [4000, 1200], [4000, 3000]),
      wall("uN", [4000, 3000], [0, 3000]),
      wall("uW2", [0, 3000], [0, 1200]),
      wall("uW1", [0, 1200], [0, 0]),
      wall("uMid", [4000, 1200], [0, 1200]),
    ];
    const result = floating(box("g", 4000), upper, [
      ["uS", "uE1", "uMid", "uW1"],
      ["uMid", "uE2", "uN", "uW2"],
    ]);
    const onWall = result.pieces.flatMap((piece) =>
      piece.joists!.polygons.filter((polygon) => polygon[0].every(([, y]) => Math.abs(y - 1.2) < 0.03)),
    );
    expect(onWall).toHaveLength(2);
    const ends = joistEnds(result.pieces).filter(([from, to]) => Math.abs((from.y + to.y) / 2 - 1.2) < 0.03);
    expect(ends).toHaveLength(2);
    for (const [from, to] of ends) expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeCloseTo(0.045);
  });
});
