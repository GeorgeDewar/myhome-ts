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
      levels: [{ number: 0, name: "Floor", walls: [{ id: "wall1", start: [0, 0], end: [2000, 0] }] }],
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
});
