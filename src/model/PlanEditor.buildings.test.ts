import { describe, expect, it, vi } from "vitest";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const setup = () => {
  const plan = Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          { number: -1, name: "Basement" },
          { number: 0, name: "Ground" },
        ],
      },
    ],
  });
  const notify = vi.fn();
  return { plan, editor: new PlanEditor(plan, notify), notify };
};

describe("buildings", () => {
  it("adds a building with one level that walls can be added to", () => {
    const { plan, editor, notify } = setup();
    const result = editor.addBuilding("Shed", "Floor");
    if (!result.ok) throw new Error(result.error);
    expect(plan.buildings[1]).toBe(result.item);
    const [level] = result.item.levels;
    expect(level).toMatchObject({ number: 0, name: "Floor", building: result.item });
    expect(level.defaultsScopeNames()).toEqual(["Floor defaults", "Shed defaults", "Plan defaults"]);
    expect(editor.addWall(level, [0, 0], [2000, 0]).ok).toBe(true);
    expect(plan.toJson().buildings?.[1]).toEqual({
      name: "Shed",
      levels: [
        { number: 0, name: "Floor", walls: [{ id: "wall1", type: "timberFramed", start: [0, 0], end: [2000, 0] }] },
      ],
    });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("refuses blank or duplicate building names and blank level names", () => {
    const { plan, editor, notify } = setup();
    expect(editor.addBuilding("House", "Ground")).toMatchObject({ ok: false, field: "name" });
    expect(editor.addBuilding(" ", "Ground")).toMatchObject({ ok: false, field: "name" });
    expect(editor.addBuilding("Shed", "")).toMatchObject({ ok: false, field: "levelName" });
    expect(plan.buildings).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("renames buildings, keeping names unique", () => {
    const { plan, editor } = setup();
    const result = editor.addBuilding("Shed", "Ground");
    if (!result.ok) throw new Error(result.error);
    expect(editor.updateBuilding(result.item, { name: "House" })).toMatchObject({ ok: false, field: "name" });
    expect(editor.updateBuilding(result.item, { name: "Garden shed" })).toEqual({ ok: true });
    expect(plan.toJson().buildings?.map((building) => building.name)).toEqual(["House", "Garden shed"]);
  });

  it("sets a building's height above ground", () => {
    const { plan, editor, notify } = setup();
    const [house] = plan.buildings;
    expect(editor.updateBuilding(house, { heightAboveGround: -1 })).toMatchObject({
      ok: false,
      field: "heightAboveGround",
    });
    expect(editor.updateBuilding(house, { heightAboveGround: 225 })).toEqual({ ok: true });
    expect(plan.toJson().buildings?.[0].heightAboveGround).toBe(225);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(editor.updateBuilding(house, { heightAboveGround: 225 })).toEqual({ ok: true });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(editor.updateBuilding(house, { heightAboveGround: null })).toEqual({ ok: true });
    expect(plan.toJson().buildings?.[0]).not.toHaveProperty("heightAboveGround");
  });

  it("finds a building's level by number, or else its lowest", () => {
    const { plan } = setup();
    const [house] = plan.buildings;
    expect(house.levelNumbered(0)?.name).toBe("Ground");
    expect(house.levelNumbered(2)?.name).toBe("Basement");
  });

  it("ignores buildings with duplicate names when loading", () => {
    const plan = Plan.fromJson({
      buildings: [
        { name: "Shed", levels: [{ number: 0, name: "Ground" }] },
        { name: "Shed", levels: [{ number: 0, name: "Other" }] },
      ],
    });
    expect(plan.buildings).toHaveLength(1);
    expect(plan.loadWarnings).toEqual(["buildings[1]: duplicate building name 'Shed'; ignored."]);
  });

  it("moves a building's walls on every level and its placed room labels, leaving other things alone", () => {
    const plan = Plan.fromJson({
      fences: [{ id: "fence", start: [0, 0], end: [0, 5000] }],
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "a",
                  start: [0, 0],
                  end: [3000, 0],
                  openings: [{ id: "door", width: 900, distanceAlongWall: 1000 }],
                },
                { id: "b", start: [3000, 0], end: [0, 3000] },
                { id: "c", start: [0, 3000], end: [0, 0] },
              ],
              rooms: [
                {
                  name: "Placed",
                  walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }],
                  label: { position: [1000, 1000] },
                },
                { name: "Centred", walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }] },
              ],
            },
            { number: 1, name: "Upper", walls: [{ id: "d", start: [0, 0], end: [1000, 0] }] },
          ],
        },
        { name: "Shed", levels: [{ number: 0, name: "Ground", walls: [{ id: "e", start: [0, 0], end: [1000, 0] }] }] },
      ],
    });
    const notify = vi.fn();
    const editor = new PlanEditor(plan, notify);
    expect(editor.moveBuilding(plan.buildings[0], [200, -15])).toEqual({ ok: true });
    const json = plan.toJson();
    const [ground, upper] = json.buildings![0].levels;
    expect(ground.walls?.map((wall) => [wall.start, wall.end])).toEqual([
      [
        [200, -15],
        [3200, -15],
      ],
      [
        [3200, -15],
        [200, 2985],
      ],
      [
        [200, 2985],
        [200, -15],
      ],
    ]);
    expect(ground.walls?.[0].openings?.[0].distanceAlongWall).toBe(1000);
    expect(ground.rooms?.map((room) => room.label)).toEqual([{ position: [1200, 985] }, undefined]);
    expect(upper.walls?.[0].start).toEqual([200, -15]);
    expect(json.buildings![1].levels[0].walls?.[0].start).toEqual([0, 0]);
    expect(json.fences?.[0].start).toEqual([0, 0]);
    expect(editor.moveBuilding(plan.buildings[0], [0.5, 0]).ok).toBe(false);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("moves one level of a building, leaving the others", () => {
    const wall = { id: "a", start: [0, 0], end: [1000, 0] } as const;
    const levels = [0, 1, 2].map((number) => ({ number, name: `Floor ${number}`, walls: [wall] }));
    const plan = Plan.fromJson({ buildings: [{ name: "House", levels }] });
    const notify = vi.fn();
    const editor = new PlanEditor(plan, notify);
    expect(editor.moveLevel(plan.buildings[0].levels[1], [200, -15])).toEqual({ ok: true });
    expect(plan.toJson().buildings![0].levels.map((level) => level.walls?.[0].start)).toEqual([
      [0, 0],
      [200, -15],
      [0, 0],
    ]);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ summary: "Move Floor 1" }));
  });
});
