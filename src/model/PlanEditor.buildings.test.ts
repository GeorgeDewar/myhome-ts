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

describe("levels", () => {
  it("adds an empty level above the top level, which stacks on it", () => {
    const { plan, editor, notify } = setup();
    const [house] = plan.buildings;
    const result = editor.addLevel(house, "Upstairs");
    if (!result.ok) throw new Error(result.error);
    expect(result.item).toMatchObject({ number: 1, name: "Upstairs", building: house });
    expect(house.levelNumbered(0)?.levelAbove).toBe(result.item);
    expect(editor.addWall(result.item, [0, 0], [2000, 0]).ok).toBe(true);
    expect(plan.toJson().buildings?.[0].levels.map(({ number, name }) => [number, name])).toEqual([
      [-1, "Basement"],
      [0, "Ground"],
      [1, "Upstairs"],
    ]);
    expect(notify.mock.calls[0][0]).toMatchObject({ summary: "Add Upstairs" });
  });

  it("refuses blank level names, or names another level of the building has", () => {
    const { plan, editor, notify } = setup();
    const [house] = plan.buildings;
    expect(editor.addLevel(house, "Ground")).toMatchObject({ ok: false, field: "name" });
    expect(editor.addLevel(house, " ")).toMatchObject({ ok: false, field: "name" });
    expect(editor.updateLevel(house.levels[0], { name: "Ground" })).toMatchObject({ ok: false, field: "name" });
    expect(editor.updateLevel(house.levels[0], { name: "" })).toMatchObject({ ok: false, field: "name" });
    expect(house.levels).toHaveLength(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it("renames a level, which another building's level may share", () => {
    const { plan, editor, notify } = setup();
    expect(editor.addBuilding("Shed", "Floor 0").ok).toBe(true);
    const ground = plan.buildings[0].levelNumbered(0)!;
    expect(editor.updateLevel(ground, { name: "Floor 0" })).toEqual({ ok: true });
    expect(ground.name).toBe("Floor 0");
    expect(notify.mock.calls[1][0]).toMatchObject({ summary: "Rename Ground of House to Floor 0" });
    expect(editor.updateLevel(ground, { name: "Floor 0" })).toEqual({ ok: true });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("deletes only a building's top level, and only when nothing is on it", () => {
    const { plan, editor } = setup();
    const [house] = plan.buildings;
    const added = editor.addLevel(house, "Upstairs");
    if (!added.ok) throw new Error(added.error);
    const upstairs = added.item;
    const ground = house.levelNumbered(0)!;
    expect(editor.levelDeleteError(ground)).toBe("Only the top level can be deleted.");

    const wall = editor.addWall(upstairs, [0, 0], [2000, 0]);
    if (!wall.ok) throw new Error(wall.error);
    expect(editor.deleteLevel(upstairs)).toMatchObject({ ok: false, error: expect.stringContaining("empty") });
    expect(editor.deleteWall(wall.item).ok).toBe(true);

    expect(editor.deleteLevel(upstairs)).toEqual({ ok: true });
    expect(house.levels.map((level) => level.name)).toEqual(["Basement", "Ground"]);
    expect(editor.contains(upstairs)).toBe(false);
    expect(editor.deleteLevel(ground)).toEqual({ ok: true });
    expect(editor.levelDeleteError(house.levels[0])).toBe("A building needs at least one level.");
  });
});
