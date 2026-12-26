import { describe, expect, it, vi } from "vitest";
import type { JsonDefaults, JsonLevel, JsonRoof, JsonRoomDefaults, JsonWall } from "./json/Document";
import type { Joists, Slab } from "./levelStructure";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const ceilings: JsonDefaults = { ceiling: { height: 2400, lining: { type: "plasterboard" } } };
const firstFloor: JsonDefaults = { ...ceilings, floor: { structure: { type: "joists" } } };
const atticFloor: JsonDefaults = {
  floor: { structure: { type: "joists", joists: { depth: 140, centreSpacing: 600, decking: { type: "none" } } } },
};

// A rectangular room from `x` to `x + width` (in millimetres), 3m deep, with its own walls
const room = (name: string, x: number, width: number, defaults?: JsonRoomDefaults) => {
  const corners: [number, number][] = [
    [x, 0],
    [x + width, 0],
    [x + width, 3000],
    [x, 3000],
  ];
  const walls: JsonWall[] = corners.map((start, index) => ({
    id: `${name}-${index}`,
    type: "timberFramed",
    start,
    end: corners[(index + 1) % 4],
  }));
  return {
    walls,
    room: {
      id: name.toLowerCase(),
      name,
      ...(defaults ? { defaults } : {}),
      walls: walls.map(({ id }) => ({ ref: id })),
    },
  };
};

const level = (
  number: number,
  name: string,
  rooms: ReturnType<typeof room>[],
  rest: Partial<JsonLevel> = {},
): JsonLevel => ({
  id: name.toLowerCase(),
  number,
  name,
  ...rest,
  walls: rooms.flatMap((entry) => entry.walls),
  rooms: rooms.map((entry) => entry.room),
});

/** A ground floor with a bathroom, a first floor over it, and an attic over that which also reaches over the eaves. */
const house = ({
  bathroom,
  above,
  totalHeight,
}: { bathroom?: JsonRoomDefaults; above?: JsonRoomDefaults; totalHeight?: number } = {}) =>
  Plan.fromJson({
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          level(0, "Ground", [room("Bathroom", 0, 4000, bathroom)], {
            defaults: ceilings,
            ...(totalHeight ? { totalHeight } : {}),
          }),
          level(1, "First", [room("Bedroom", 0, 2000, above), room("Study", 2000, 2000)], { defaults: firstFloor }),
          level(
            2,
            "Attic",
            [
              room("Attic", -1000, 5000),
              room("Eaves", 4000, 1000, { floor: { structure: { joists: { depth: 90 } } } }),
            ],
            { defaults: atticFloor },
          ),
        ],
      },
    ],
  });

describe("ceilings and floor structures", () => {
  it("resolve joists and decking, with built-in values", () => {
    const [ground, first, attic] = house().buildings[0].levels;
    expect(ground.ceilingLining).toMatchObject({ type: "plasterboard", colour: "grey" });
    expect(ground.ceilingLining?.thickness.toJson()).toBe(10);
    expect(ground.floorStructure).toBeUndefined();
    const structure = first.floorStructure as Joists;
    expect([structure.depth, structure.width, structure.centreSpacing].map((value) => value.toJson())).toEqual([
      240, 45, 400,
    ]);
    expect(structure).toMatchObject({ direction: 0, colour: "pine", decking: { type: "particleboard" } });
    expect(structure.decking?.thickness.toJson()).toBe(20);
    // A room over the eaves, with no room below it, has its own floor structure
    const eaves = attic.rooms.find((candidate) => candidate.name === "Eaves")!;
    const eavesStructure = eaves.floorStructure as Joists;
    expect(eavesStructure.type).toBe("joists");
    expect(eavesStructure.decking).toBeUndefined();
    expect(eavesStructure.depth.toJson()).toBe(90);
  });

  it("work out a level's height from the floor structure of the level above", () => {
    const [ground, first, attic] = house().buildings[0].levels;
    expect(ground.height.toJson()).toBe(2400 + 10 + 240 + 20);
    expect(first.height.toJson()).toBe(2400 + 10 + 140);
    // Nothing above the top level
    expect(attic.height.toJson()).toBe(2400);
    // A set total height wins, leaving a cavity
    expect(house({ totalHeight: 2700 }).buildings[0].levels[0].height.toJson()).toBe(2700);
  });

  it("let a room have a lower ceiling, and warn about one that doesn't fit", () => {
    const lower = house({ bathroom: { ceiling: { height: 2100 } } });
    expect(lower.buildings[0].levels[0].rooms[0].ceilingHeight.toJson()).toBe(2100);
    expect(lower.loadWarnings).toEqual([]);

    const higher = house({ bathroom: { ceiling: { height: 2500 } } });
    expect(higher.loadWarnings).toEqual([
      "House, Ground, Bathroom: the ceiling height of 2500 mm is more than the 2400 mm that fits below the ceiling lining and the floor structure above, within the level's height of 2670 mm. The ceiling is drawn as high as fits.",
    ]);
    // Kept, not dropped
    expect(higher.toJson().buildings?.[0].levels[0].rooms?.[0].defaults).toEqual({ ceiling: { height: 2500 } });

    const level = house({ totalHeight: 2600 }).buildings[0].levels[0];
    expect(level.drawnCeilingHeight.toJson()).toBe(2600 - 10 - 240 - 20);
  });

  it("check a ceiling against the deepest floor structure of the rooms above it", () => {
    const deeper = { floor: { structure: { joists: { depth: 290 } } } };
    const plan = house({ above: deeper, totalHeight: 2700 });
    expect(plan.loadWarnings).toEqual([
      "House, Ground, Bathroom: the ceiling height of 2400 mm is more than the 2380 mm that fits below the ceiling lining and the floor structure above, within the level's height of 2700 mm. The ceiling is drawn as high as fits.",
    ]);
  });

  it("refuse defaults that would leave a ceiling that doesn't fit", () => {
    const plan = house({ totalHeight: 2700 });
    const editor = new PlanEditor(plan, vi.fn());
    const bedroom = plan.buildings[0].levels[1].rooms[0];
    expect(editor.updateDefaults(bedroom, { floor: { structure: { joists: { depth: 290 } } } })).toMatchObject({
      ok: false,
    });
    expect(bedroom.defaults).toBeUndefined();
    expect(editor.updateDefaults(bedroom, { floor: { structure: { joists: { depth: 270 } } } })).toEqual({ ok: true });
  });

  it("check a ceiling against the trusses or the planes of a roof over the room", () => {
    // A lean-to beside a storey whose floor is 260mm deep, with nothing but its roof over it
    const plan = (roof: Partial<JsonRoof>, height: number) => {
      const leanTo = room("Lean-to", 0, 4000, { ceiling: { height } });
      return Plan.fromJson({
        buildings: [
          {
            id: "house",
            name: "House",
            levels: [
              level(0, "Ground", [leanTo], { defaults: ceilings }),
              level(1, "First", [room("Loft", 0, 4000, { floor: { structure: { type: "none" } } })], {
                defaults: firstFloor,
              }),
            ],
            roofs: [
              {
                id: "r",
                name: "Roof",
                level: "ground",
                pitch: 45,
                overhang: 100,
                edges: leanTo.walls.map(({ id }) => ({ ref: id })),
                ...roof,
              },
            ],
          },
        ],
      });
    };
    const trusses = {
      defaults: { roof: { framing: { type: "trusses" as const }, soffit: { type: "none" as const } } },
    };
    // The chords are on the plates, at 2410mm
    expect(plan(trusses, 2400).loadWarnings).toEqual([]);
    const high = plan(trusses, 2500);
    expect(high.loadWarnings).toEqual([
      "House, Ground, Lean-to: the ceiling height of 2500 mm is more than the 2400 mm that fits below the ceiling lining and the roof. The ceiling is drawn as high as fits.",
    ]);
    const [ground] = high.buildings[0].levels;
    expect(ground.drawnRoomCeilingHeight(ground.rooms[0]).toJson()).toBe(2400);
    // Without them it can go up to the planes, 145mm above the eaves over the middles of the walls
    expect(plan({}, 2500).loadWarnings).toEqual([]);
    expect(plan({ eavesHeight: 2200 }, 2400).loadWarnings[0]).toContain("more than the 2335 mm that fits");
  });
});

describe("slabs and lower floors", () => {
  const wall = (
    id: string,
    start: [number, number],
    end: [number, number],
    openings?: JsonWall["openings"],
  ): JsonWall => ({ id, type: "timberFramed", start, end, ...(openings ? { openings } : {}) });
  // A lounge and a garage 100mm lower share the north and south walls, with the wall between them at x = 4m, and a
  // garage door down to the garage's floor
  const plan = (defaults: JsonDefaults = { floor: { structure: { type: "slab" } } }) =>
    Plan.fromJson({
      buildings: [
        {
          id: "house",
          name: "House",
          levels: [
            {
              id: "ground",
              number: 0,
              name: "Ground",
              defaults,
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
                { id: "lounge", name: "Lounge", walls: ["north", "between", "south", "west"].map((ref) => ({ ref })) },
                {
                  id: "garage",
                  name: "Garage",
                  defaults: { floor: { offset: 100 } },
                  walls: ["north", "east", "south", "between"].map((ref) => ({ ref })),
                },
              ],
            },
            { id: "first", number: 1, name: "First", defaults: { floor: { structure: { type: "slab" } } } },
          ],
        },
      ],
    });

  it("resolve a slab with built-in values, with a footing only when it is set", () => {
    const [ground] = plan().buildings[0].levels;
    expect(ground.floorStructure).toMatchObject({ type: "slab", colour: "concrete" });
    expect((ground.floorStructure as Slab).thickness.toJson()).toBe(100);
    expect((ground.floorStructure as Slab).footing).toBeUndefined();
    const footed = plan({ floor: { structure: { type: "slab", slab: { footing: { width: 300, depth: 400 } } } } });
    const footing = (footed.buildings[0].levels[0].floorStructure as Slab).footing!;
    expect([footing.width.toJson(), footing.depth.toJson()]).toEqual([300, 400]);
    // A slab above counts its thickness in the height of the level below
    expect(ground.height.toJson()).toBe(2400 + 100);
  });

  it("lower a room's floor, and the walls only where the rooms on both sides are lower, or under a low opening", () => {
    const [ground] = plan().buildings[0].levels;
    const [lounge, garage] = ground.rooms;
    expect(lounge.floorOffset.toJson()).toBe(0);
    expect(garage.floorOffset.toJson()).toBe(100);
    const drops = (id: string) =>
      ground
        .wallDrops(ground.walls.find((candidate) => candidate.id === id)!)
        .map(({ from, to, drop }) => [+from.toFixed(4), +to.toFixed(4), +drop.toFixed(4)]);
    // Outside counts as the level's floor, but the garage door comes down to the garage's floor, with its 19mm lining
    expect(drops("east")).toEqual([
      [0, 0.481, 0],
      [0.481, 2.519, 0.1],
      [2.519, 3, 0],
    ]);
    expect(drops("west")).toEqual([[0, 3, 0]]);
    // The lounge is higher, so the wall between stands on its floor
    expect(drops("between")).toEqual([[0, 3, 0]]);
    // With nothing beyond them, they stand on the level's floor along the garage too
    expect(drops("north")).toEqual([[0, 7, 0]]);
    expect(drops("south")).toEqual([[0, 7, 0]]);
  });
});
