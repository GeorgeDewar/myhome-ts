import { describe, expect, it, vi } from "vitest";
import type { JsonDefaults, JsonRoomDefaults } from "./json/Document";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const betweenFloors: JsonDefaults = {
  ceiling: { height: 2400, lining: { type: "plasterboard" } },
  structureAbove: { type: "joists" },
};
const belowAttic: JsonDefaults = {
  ceiling: { height: 2400, lining: { type: "plasterboard", plasterboard: { thickness: 13 } } },
  structureAbove: { type: "joists", joists: { depth: 140, centreSpacing: 600, decking: { type: "none" } } },
};

const planWith = (level: { defaults?: JsonDefaults; totalHeight?: number }, room?: JsonRoomDefaults) =>
  Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            ...level,
            walls: [
              { id: "a", type: "timberFramed", start: [0, 0], end: [4000, 0] },
              { id: "b", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
              { id: "c", type: "timberFramed", start: [4000, 3000], end: [0, 3000] },
              { id: "d", type: "timberFramed", start: [0, 3000], end: [0, 0] },
            ],
            rooms: [
              {
                name: "Bathroom",
                ...(room ? { defaults: room } : {}),
                walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }, { ref: "d" }],
              },
            ],
          },
          { number: 1, name: "First", defaults: belowAttic },
        ],
      },
    ],
  });

describe("ceilings and the structure above", () => {
  it("resolve joists and decking, with built-in values", () => {
    const [ground, first] = planWith({ defaults: betweenFloors }).buildings[0].levels;
    expect(ground.ceilingLining).toMatchObject({ type: "plasterboard", colour: "grey" });
    expect(ground.ceilingLining?.thickness.toJson()).toBe(10);
    const structure = ground.structureAbove!;
    expect([structure.depth, structure.width, structure.centreSpacing].map((value) => value.toJson())).toEqual([
      240, 45, 400,
    ]);
    expect(structure).toMatchObject({ direction: 0, colour: "pine", decking: { type: "particleboard" } });
    expect(structure.decking?.thickness.toJson()).toBe(20);
    expect(first.structureAbove?.decking).toBeUndefined();
  });

  it("work out a level's height when its total height isn't set", () => {
    const [ground, first] = planWith({ defaults: betweenFloors }).buildings[0].levels;
    expect(ground.height.toJson()).toBe(2400 + 10 + 240 + 20);
    expect(first.height.toJson()).toBe(2400 + 13 + 140);
    // Nothing above the ceiling, as before
    expect(planWith({ defaults: { ceiling: { height: 2400 } } }).buildings[0].levels[0].height.toJson()).toBe(2400);
    // A set total height wins, leaving a cavity
    expect(planWith({ defaults: betweenFloors, totalHeight: 2700 }).buildings[0].levels[0].height.toJson()).toBe(2700);
  });

  it("let a room have a lower ceiling, and warn about one that doesn't fit", () => {
    const lower = planWith({ defaults: betweenFloors }, { ceiling: { height: 2100 } });
    expect(lower.buildings[0].levels[0].rooms[0].ceilingHeight.toJson()).toBe(2100);
    expect(lower.loadWarnings).toEqual([]);

    const higher = planWith({ defaults: betweenFloors }, { ceiling: { height: 2500 } });
    expect(higher.loadWarnings).toEqual([
      "House, Ground, Bathroom: the ceiling height of 2500 mm is more than the 2400 mm that fits below the ceiling lining and the structure above, within the level's height of 2670 mm. The ceiling is drawn as high as fits.",
    ]);
    // Kept, not dropped
    expect(higher.toJson().buildings?.[0].levels[0].rooms?.[0].defaults).toEqual({ ceiling: { height: 2500 } });

    const level = planWith({ defaults: betweenFloors, totalHeight: 2600 }).buildings[0].levels[0];
    expect(level.drawnCeilingHeight.toJson()).toBe(2600 - 10 - 240 - 20);
  });

  it("refuse defaults that would leave a ceiling that doesn't fit", () => {
    const plan = planWith({ defaults: betweenFloors, totalHeight: 2700 });
    const editor = new PlanEditor(plan, vi.fn());
    const [level] = plan.buildings[0].levels;
    const room = level.rooms[0];
    expect(editor.updateDefaults(room, { structureAbove: { joists: { depth: 290 } } })).toMatchObject({ ok: false });
    expect(room.defaults).toBeUndefined();
    expect(editor.updateDefaults(room, { structureAbove: { joists: { depth: 270 } } })).toEqual({ ok: true });
  });
});
