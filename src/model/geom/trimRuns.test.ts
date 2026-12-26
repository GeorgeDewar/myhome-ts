import { describe, expect, it } from "vitest";
import type { JsonPlan } from "../json/Document";
import { Plan } from "../Plan";
import { resolveCornice, resolveSkirting, trimProfile } from "../interiorTrim";
import { eavesSoffitHeight, indoorSoffits } from "./roofFinishes";
import { roofGeometry } from "./roofGeometry";
import { cleanRing, cutRun, trimRuns } from "./trimRuns";

// A room 4m by 3m inside walls 90mm wide, lined with 10mm plasterboard, with a doorway 900mm wide in the south wall
// and, unless `virtualWest`, a framed west wall
const plan = ({ virtualWest = false, defaults = {} } = {}) => {
  const wall = (id: string, start: [number, number], end: [number, number], extra: object = {}) => ({
    id,
    type: "timberFramed",
    start,
    end,
    ...extra,
  });
  return Plan.fromJson({
    defaults: {
      interiorWall: { lining: { type: "plasterboard" } },
      ceiling: { height: 2400, lining: { type: "plasterboard" } },
      interiorTrim: {
        colour: "white",
        skirting: { type: "bevelled", height: 60, thickness: 10 },
        cornice: { type: "bevelled", height: 55, depth: 55 },
      },
      ...defaults,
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
              wall("north", [0, 0], [4000, 0]),
              wall("east", [4000, 0], [4000, 3000]),
              wall("south", [4000, 3000], [0, 3000], {
                openings: [{ id: "door", width: 900, height: 2000, distanceAlongWall: 2000 }],
              }),
              wall("west", [0, 3000], [0, 0], virtualWest ? { virtual: true } : {}),
            ],
            rooms: [{ id: "room", name: "Room", walls: ["north", "east", "south", "west"].map((ref) => ({ ref })) }],
          },
        ],
      },
    ],
  } as JsonPlan);
};

const extent = (points: [number, number][]) => {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((value) => +value.toFixed(4));
};

describe("skirting and cornice settings", () => {
  it("take an element's colour before the interior trim colour in each scope, before the next scope up", () => {
    const scopes = [
      { interiorTrim: { colour: "green" } },
      {
        interiorWall: { lining: { type: "plasterboard" as const } },
        interiorTrim: { colour: "white", skirting: { type: "bevelled" as const, colour: "brown" } },
      },
    ];
    expect(resolveSkirting(scopes)?.colour).toBe("green");
    expect(resolveSkirting([scopes[1]])?.colour).toBe("brown");
    expect(resolveSkirting([{ interiorTrim: { colour: "white" } }])).toBeUndefined();
  });

  it("need a wall lining, and for a cornice, a ceiling lining too", () => {
    const trim = { skirting: { type: "bevelled" as const }, cornice: { type: "bevelled" as const } };
    const walls = { lining: { type: "plasterboard" as const } };
    const ceiling = { lining: { type: "plasterboard" as const } };
    expect(resolveSkirting([{ interiorTrim: trim, ceiling }])).toBeUndefined();
    expect(resolveCornice([{ interiorTrim: trim, ceiling }])).toBeUndefined();
    expect(resolveSkirting([{ interiorTrim: trim, interiorWall: walls }])).toBeDefined();
    expect(resolveCornice([{ interiorTrim: trim, interiorWall: walls }])).toBeUndefined();
    // A nearer scope can take away a lining that a further one gives
    const unlined = [
      { interiorWall: { lining: { type: "none" as const } } },
      { interiorTrim: trim, interiorWall: walls, ceiling },
    ];
    expect(resolveSkirting(unlined)).toBeUndefined();
    expect(resolveCornice(unlined)).toBeUndefined();
    expect(resolveCornice(unlined.slice(1))).toBeDefined();
  });

  it("cut the bevel along the exposed edge, scaled down to fit", () => {
    const skirting = { type: "bevelled" as const, height: 0.06, out: 0.01, colour: "white" };
    expect(trimProfile("skirting", { ...skirting, bevel: { width: 0, depth: 0 } })).toEqual([
      [0, 0],
      [0.01, 0],
      [0.01, 0.06],
      [0, 0.06],
    ]);
    const round = (points: [number, number][]) => points.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]);
    expect(round(trimProfile("skirting", { ...skirting, bevel: { width: 0.02, depth: 0.005 } }))).toEqual([
      [0, 0],
      [0.01, 0],
      [0.01, 0.04],
      [0.005, 0.06],
      [0, 0.06],
    ]);
    // A cornice bevelled right across is a triangle under the ceiling; a bigger bevel is scaled down to that
    const cornice = { type: "bevelled" as const, height: 0.055, out: 0.055, colour: "white" };
    expect(trimProfile("cornice", { ...cornice, bevel: { width: 0.11, depth: 0.11 } })).toEqual([
      [0, -0.055],
      [0.055, 0],
      [0, 0],
    ]);
  });
});

describe("skirting and cornice runs", () => {
  it("follow the finished wall faces, stopping at a doorway for skirting but not for the cornice above it", () => {
    const runs = trimRuns(plan().buildings[0].levels[0]);
    const skirting = runs.filter((run) => run.element === "skirting");
    const [cornice] = runs.filter((run) => run.element === "cornice");
    // The faces are inside half the framing and the lining
    expect(cornice.closed).toBe(true);
    expect(extent(cornice.points)).toEqual([0.055, 3.945, 0.055, 2.945]);
    expect(cornice.base).toBeCloseTo(2.4);
    // The skirting goes from one side of the doorway round to the other, stopping at the outside of its 19mm lining
    expect(skirting).toHaveLength(1);
    const [run] = skirting;
    expect(run.closed).toBe(false);
    const ends = [run.points[0], run.points.at(-1)!].map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
    expect(ends).toEqual([
      [1.531, 2.945],
      [2.469, 2.945],
    ]);
    expect(run.base).toBe(0);
  });

  it("leave out edges along virtual walls", () => {
    const runs = trimRuns(plan({ virtualWest: true }).buildings[0].levels[0]);
    const cornice = runs.find((run) => run.element === "cornice")!;
    expect(cornice.closed).toBe(false);
    // From the west end of the south face, round to the west end of the north face
    expect(extent(cornice.points)).toEqual([0, 3.945, 0.055, 2.945]);
  });

  it("leave skirting off a glazed wall, whose frame comes down to the floor", () => {
    const level = plan().buildings[0].levels[0];
    const east = level.walls.find((wall) => wall.id === "east")!;
    east.type = "glazed";
    const skirting = trimRuns(level).filter((run) => run.element === "skirting");
    // Nothing runs along the east face, which is 50mm from the wall's line, as glazed walls are 100mm deep and unlined
    const alongEast = skirting.some((run) =>
      run.points.some((point, index) => index > 0 && point[0] > 3.9 && run.points[index - 1][0] > 3.9),
    );
    expect(alongEast).toBe(false);
    expect(skirting.length).toBeGreaterThan(0);
  });

  it("are left out when the type is none, as by default", () => {
    const runs = trimRuns(plan({ defaults: { interiorTrim: {} } }).buildings[0].levels[0]);
    expect(runs).toEqual([]);
  });
});

describe("cornice runs under an eaves soffit", () => {
  // A house 10m by 4m with no ceiling, and a sunroom 3m deep on its south side, with no ceiling, built under the
  // eave: the eaves line is on a virtual wall that crosses the sunroom a metre out, with a 500mm overhang
  const building = () => {
    const wall = (id: string, start: [number, number], end: [number, number]) => ({
      id,
      type: "timberFramed",
      start,
      end,
    });
    return Plan.fromJson({
      defaults: {
        roof: { eavesOverhang: 500 },
        interiorWall: { lining: { type: "plasterboard" } },
        ceiling: { lining: { type: "none" } },
        interiorTrim: { cornice: { type: "bevelled", height: 55, depth: 55 } },
      },
      buildings: [
        {
          id: "test",
          name: "Test",
          levels: [
            {
              id: "ground",
              number: 0,
              name: "Ground",
              totalHeight: 2400,
              walls: [
                wall("south", [0, 0], [10000, 0]),
                wall("east", [10000, 0], [10000, 4000]),
                wall("north", [10000, 4000], [0, 4000]),
                wall("west", [0, 4000], [0, 0]),
                wall("sEast", [10000, 0], [10000, -3000]),
                wall("sSouth", [10000, -3000], [0, -3000]),
                wall("sWest", [0, -3000], [0, 0]),
                { ...wall("eaves", [0, -1000], [10000, -1000]), virtual: true },
              ],
              rooms: [
                { id: "house", name: "House", walls: ["south", "east", "north", "west"].map((ref) => ({ ref })) },
                {
                  id: "sunroom",
                  name: "Sunroom",
                  walls: ["south", "sEast", "sSouth", "sWest"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
          roofs: [
            {
              id: "r",
              name: "Roof",
              level: "ground",
              pitch: 20,
              edges: ["eaves", "sEast", "north", "sWest"].map((ref) => ({ ref })),
            },
          ],
        },
      ],
    } as JsonPlan).buildings[0];
  };

  it("run along the walls only where the soffit is, up against it", () => {
    const house = building();
    const geometry = roofGeometry(house.roofs[0])!;
    const level = house.levels[0];
    const runs = trimRuns(level, undefined, indoorSoffits([geometry])).filter((run) => run.element === "cornice");
    // Only in the sunroom: the house has no ceiling, and no soffit is carried across it
    expect(runs).toHaveLength(1);
    const [run] = runs;
    expect(run.room).toBe(level.rooms[1]);
    expect(run.closed).toBe(false);
    expect(run.base).toBeCloseTo(eavesSoffitHeight(geometry)!);
    // The whole face of the house's wall, and out along each side wall to the back of the fascia, 500mm past the
    // eaves line's face, less the fascia's thickness: 1.52m out
    const [minX, maxX, minY, maxY] = extent(run.points);
    expect([minX, maxX, maxY]).toEqual([0.055, 9.945, -0.055]);
    expect(minY).toBeCloseTo(-1.52, 2);
  });

  it("are left out without the soffit, where the room has no ceiling", () => {
    const level = building().levels[0];
    expect(trimRuns(level).filter((run) => run.element === "cornice")).toEqual([]);
  });
});

describe("cutting runs", () => {
  it("splits a closed run where cuts cross it, joining the pieces either side of its start", () => {
    const square: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ];
    const cut = (from: number, to: number): [number, number][] => [
      [from, -1],
      [to, -1],
      [to, 1],
      [from, 1],
      [from, -1],
    ];
    expect(cutRun(square, true, [])).toEqual([{ points: square, closed: true }]);
    expect(cutRun(square, true, [cut(1, 2)])).toEqual([
      {
        points: [
          [2, 0],
          [4, 0],
          [4, 3],
          [0, 3],
          [0, 0],
          [1, 0],
        ],
        closed: false,
      },
    ]);
  });
});

describe("cleaning outlines", () => {
  it("removes spikes that double back, and corners where the outline runs straight on", () => {
    const ring: [number, number][] = [
      [0, 0],
      [2, 0],
      [4, 0],
      [4, 1],
      // A spike out and back along the same line, as clipping can leave
      [4, 1.5],
      [4, 1.2],
      [4, 3],
      [0, 3],
      [0, 0],
    ];
    expect(cleanRing(ring)).toEqual([
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ]);
  });
});

describe("skirting in a room with a lower floor", () => {
  // A lounge and a garage 100mm lower to its east, sharing the north and south walls, with a wall between at x = 4m,
  // a workshop 200mm lower beyond the garage's east wall, and a garage door down to the garage's floor in the south wall
  const lowered = () => {
    const wall = (id: string, start: [number, number], end: [number, number], openings?: object[]) => ({
      id,
      type: "timberFramed",
      start,
      end,
      ...(openings ? { openings } : {}),
    });
    return Plan.fromJson({
      defaults: {
        interiorWall: { lining: { type: "plasterboard" } },
        interiorTrim: { skirting: { type: "bevelled", height: 60, thickness: 10 } },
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
                wall("north", [0, 0], [7000, 0]),
                wall("between", [4000, 0], [4000, 3000]),
                wall("east", [7000, 0], [7000, 3000]),
                wall(
                  "south",
                  [7000, 3000],
                  [0, 3000],
                  [{ id: "garageDoor", width: 2000, height: 2100, distanceAlongWall: 1500, distanceFromFloor: -100 }],
                ),
                wall("west", [0, 3000], [0, 0]),
                wall("workshopNorth", [7000, 0], [9000, 0]),
                wall("workshopEast", [9000, 0], [9000, 3000]),
                wall("workshopSouth", [9000, 3000], [7000, 3000]),
              ],
              rooms: [
                { id: "lounge", name: "Lounge", walls: ["north", "between", "south", "west"].map((ref) => ({ ref })) },
                {
                  id: "garage",
                  name: "Garage",
                  defaults: { floor: { offset: 100 } },
                  walls: ["north", "east", "south", "between"].map((ref) => ({ ref })),
                },
                {
                  id: "workshop",
                  name: "Workshop",
                  defaults: { floor: { offset: 200 } },
                  walls: ["workshopNorth", "workshopEast", "workshopSouth", "east"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
        },
      ],
    } as JsonPlan);
  };

  it("sits on the step or the strip along walls that stand on the level's floor, and on the garage floor along the wall to the lower room", () => {
    const runs = trimRuns(lowered().buildings[0].levels[0]).filter(
      (run) => run.room.name === "Garage" && run.element === "skirting",
    );
    const onStep = runs.filter((run) => run.base === 0);
    const onFloor = runs.filter((run) => run.base === -0.1);
    expect(onStep.length + onFloor.length).toBe(runs.length);
    // Along the east wall, to the workshop, at x = 6.945 inside the framing and lining
    expect(onFloor.map((run) => extent(run.points))).toEqual([[6.945, 6.945, 0.055, 2.945]]);
    // Around the rest, along the wall between and the outside walls
    expect(onStep.flatMap((run) => run.points).every(([x]) => x < 6.95)).toBe(true);
    expect(extent(onStep.flatMap((run) => run.points))).toEqual([4.055, 6.945, 0.055, 2.945]);
  });

  it("sits on the strip beside a door down to the garage floor", () => {
    const runs = trimRuns(lowered().buildings[0].levels[0]).filter(
      (run) => run.room.name === "Garage" && run.element === "skirting",
    );
    // Along the south wall, at y = 2.945 inside the framing and lining, either side of the door and its lining, the one
    // at the west end running on along the wall between
    const onSouth = ([, y]: [number, number]) => Math.abs(y - 2.945) < 1e-6;
    const south = runs.filter((run) =>
      run.points.some((point, index) => index > 0 && onSouth(point) && onSouth(run.points[index - 1])),
    );
    expect(south.map((run) => run.base)).toEqual([0, 0]);
    const ends = south.flatMap((run) => run.points).filter(onSouth);
    expect(ends.map(([x]) => +x.toFixed(4)).sort((first, second) => first - second)).toEqual([
      4.055, 4.481, 6.519, 6.945,
    ]);
  });
});
