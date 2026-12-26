import { describe, expect, it, vi } from "vitest";
import { CeilingLight, WallLight } from "./Light";
import { Plan, PLAN_FORMAT_VERSION } from "./Plan";
import { PlanEditor } from "./PlanEditor";
import type { JsonPlan } from "./json/Document";

// Two rooms side by side, 4m by 3m each, divided by wall w2
const json = (): JsonPlan => ({
  formatVersion: PLAN_FORMAT_VERSION,
  defaults: { light: { lumens: 900 } },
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
            { id: "w1", type: "timberFramed", start: [0, 0], end: [8000, 0] },
            { id: "w2", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
            { id: "w3", type: "timberFramed", start: [8000, 3000], end: [0, 3000] },
            { id: "w4", type: "timberFramed", start: [0, 3000], end: [0, 0] },
            { id: "w5", type: "timberFramed", start: [8000, 0], end: [8000, 3000] },
          ],
          rooms: [
            { id: "west", name: "West", walls: [{ ref: "w1" }, { ref: "w2" }, { ref: "w3" }, { ref: "w4" }] },
            {
              id: "east",
              name: "East",
              walls: [{ ref: "w1" }, { ref: "w5" }, { ref: "w3" }, { ref: "w2" }],
              defaults: { light: { colourTemperature: 4000 }, defaultLighting: false },
            },
          ],
          ceilingLights: [{ id: "light1", position: [6000, 1500], mount: "pendant", drop: 600 }],
        },
      ],
    },
  ],
});

const setup = () => {
  const plan = Plan.fromJson(json());
  const notify = vi.fn();
  const level = plan.buildings[0].levels[0];
  return { plan, level, notify, editor: new PlanEditor(plan, notify) };
};

describe("lights", () => {
  it("round-trip, in the room their position or wall face is in, taking its defaults", () => {
    const { plan, level } = setup();
    expect(plan.loadWarnings).toEqual([]);
    const [west, east] = level.rooms;
    const pendant = level.ceilingLights[0];
    expect(pendant.room).toBe(east);
    expect(pendant.drop.metres).toBe(0.6);
    expect(pendant.lumens).toBe(900);
    expect(pendant.colourTemperature).toBe(4000);
    expect(west.defaultLighting).toBe(true);
    expect(east.defaultLighting).toBe(false);
    expect(east.lights).toEqual([pendant]);
    expect(west.lights).toEqual([]);
    expect(plan.toJson()).toEqual(json());
  });

  it("are added, edited and deleted", () => {
    const { plan, level, editor, notify } = setup();
    const wall = level.walls[1];
    const added = editor.addWallLight(wall, "A", 1500);
    if (!added.ok) throw new Error(added.error);
    // Face A of w2, going down the screen, is towards the west room
    expect(added.item.room).toBe(level.rooms[0]);
    expect(added.item.colourTemperature).toBe(3000);
    expect(level.rooms[0].lights).toEqual([added.item]);
    expect(editor.updateLight(added.item, { lumens: 450, distanceFromFloor: 1700 }).ok).toBe(true);
    expect(editor.updateLight(added.item, { colourTemperature: 500 })).toMatchObject({
      ok: false,
      field: "colourTemperature",
    });
    const ceiling = editor.addCeilingLight(level, [2000, 1500], "recessed");
    if (!ceiling.ok) throw new Error(ceiling.error);
    expect(ceiling.item.id).toMatch(/^light-\w{6}$/);
    expect(ceiling.item.drop.metres).toBe(0);
    expect(editor.updateLight(ceiling.item, { id: "light1" })).toMatchObject({ ok: false, field: "id" });
    expect(editor.moveLevel(level, [100, 0]).ok).toBe(true);
    expect(ceiling.item.position.toJson()).toEqual([2100, 1500]);
    const saved = plan.toJson().buildings![0].levels[0];
    expect(saved.walls![1].lights).toEqual([
      { id: added.item.id, face: "A", distanceAlongWall: 1500, distanceFromFloor: 1700, lumens: 450 },
    ]);
    expect(saved.ceilingLights![1]).toEqual({ id: ceiling.item.id, position: [2100, 1500], mount: "recessed" });
    expect(editor.deleteLight(added.item).ok).toBe(true);
    expect(editor.contains(added.item)).toBe(false);
    expect(notify).toHaveBeenCalledTimes(5);
  });

  it("that are invalid are dropped on loading, keeping the rest of the level", () => {
    const input = json();
    const level = input.buildings![0].levels[0];
    level.ceilingLights!.push({ id: "bad", position: [0, 0], colourTemperature: 20000 });
    level.walls![0].lights = [{ id: "w", face: "C" as "A", distanceAlongWall: 100 }];
    const plan = Plan.fromJson(input);
    expect(plan.loadWarnings).toHaveLength(2);
    const loaded = plan.buildings[0].levels[0];
    expect(loaded.ceilingLights.map((light) => light.id)).toEqual(["light1"]);
    expect(loaded.ceilingLights[0]).toBeInstanceOf(CeilingLight);
    expect(loaded.walls[0].lights).toEqual([]);
    expect(new WallLight("x", "A", loaded.walls[0].width).room).toBeUndefined();
  });
});
