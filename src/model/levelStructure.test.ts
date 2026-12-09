import { describe, expect, it, vi } from "vitest";
import type { JsonDefaults, JsonLevel, JsonRoomDefaults, JsonWall } from "./json/Document";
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
  return { walls, room: { name, ...(defaults ? { defaults } : {}), walls: walls.map(({ id }) => ({ ref: id })) } };
};

const level = (
  number: number,
  name: string,
  rooms: ReturnType<typeof room>[],
  rest: Partial<JsonLevel> = {},
): JsonLevel => ({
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
    const structure = first.floorStructure!;
    expect([structure.depth, structure.width, structure.centreSpacing].map((value) => value.toJson())).toEqual([
      240, 45, 400,
    ]);
    expect(structure).toMatchObject({ direction: 0, colour: "pine", decking: { type: "particleboard" } });
    expect(structure.decking?.thickness.toJson()).toBe(20);
    // A room over the eaves, with no room below it, has its own floor structure
    const eaves = attic.rooms.find((candidate) => candidate.name === "Eaves")!;
    expect(eaves.floorStructure?.type).toBe("joists");
    expect(eaves.floorStructure?.decking).toBeUndefined();
    expect(eaves.floorStructure?.depth.toJson()).toBe(90);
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
});
