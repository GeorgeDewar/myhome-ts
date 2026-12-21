import { resolveGutter, resolveRoofing } from "./Roof";
import { colourUses, renameColourReferences } from "./colourReferences";
import { describe, expect, it, vi } from "vitest";
import { areasWithin, wallAreas } from "./geom/enclosedSpaces";
import { wallsPolygon } from "./geom/roomPolygon";
import { validatePlanJson } from "./json/validatePlan";
import type { JsonPlan, JsonWall } from "./json/Document";
import type { Level } from "./Level";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const wall = (id: string, start: [number, number], end: [number, number]): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
});

const box = [
  wall("south", [0, 0], [10000, 0]),
  wall("east", [10000, 0], [10000, 4000]),
  wall("north", [10000, 4000], [0, 4000]),
  wall("west", [0, 4000], [0, 0]),
  wall("split", [6000, 0], [6000, 4000]),
];

const json = (roofs: unknown[]): JsonPlan =>
  ({ buildings: [{ name: "Test", levels: [{ number: 0, name: "Ground", walls: box }], roofs }] }) as JsonPlan;

const roof = {
  id: "main",
  name: "Main roof",
  level: 0,
  pitch: 30,
  edges: [{ ref: "south" }, { ref: "east", type: "gable", overhang: 200 }, { ref: "north" }, { ref: "west" }],
};

describe("roofs in plans", () => {
  it("load and save as they were", () => {
    const { document, warnings } = validatePlanJson(json([roof]));
    expect(warnings).toEqual([]);
    const plan = Plan.fromJson(document);
    const loaded = plan.buildings[0].roofs[0];
    expect(loaded.edges.map((edge) => edge.wall.id)).toEqual(["south", "east", "north", "west"]);
    expect(loaded.pitch(loaded.edges[0])).toBe(30);
    expect(loaded.overhang(loaded.edges[1]).metres).toBe(0.2);
    expect(plan.toJson().buildings?.[0].roofs).toEqual([roof]);
  });

  it("are left out, with a warning, when they refer to a level or wall that isn't there", () => {
    const { document, warnings } = validatePlanJson(
      json([
        { ...roof, level: 3 },
        { ...roof, id: "other", edges: [...roof.edges, { ref: "missing" }] },
      ]),
    );
    expect(warnings).toHaveLength(2);
    expect(Plan.fromJson(document).buildings[0].roofs).toEqual([]);
  });
});

// The box's outside walls, round both halves
const outer = (level: Level) => level.walls.filter((item) => item.id !== "split");

describe("editing roofs", () => {
  const setUp = () => {
    const plan = Plan.fromJson(json([]));
    const notify = vi.fn();
    return { plan, level: plan.buildings[0].levels[0], notify, editor: new PlanEditor(plan, notify) };
  };

  it("adds a roof with every edge sloped, numbered after the others", () => {
    const { plan, level, notify, editor } = setUp();
    const first = editor.addRoof(level, outer(level));
    const second = editor.addRoof(level, outer(level));
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect([first.item.id, first.item.name, second.item.name]).toEqual(["roof1", "Roof 1", "Roof 2"]);
    expect(first.item.edges.every((edge) => edge.type === "sloped")).toBe(true);
    expect(plan.buildings[0].roofs).toHaveLength(2);
    expect(notify).toHaveBeenLastCalledWith({ summary: "Add Roof 2", detail: "Add roof Roof 2" });
  });

  it("won't add a roof whose walls don't make an outline", () => {
    const { level, editor } = setUp();
    expect(editor.addRoof(level, level.walls.slice(0, 2)).ok).toBe(false);
  });

  it("sets and clears a roof's and an edge's settings", () => {
    const { level, notify, editor } = setUp();
    const added = editor.addRoof(level, outer(level));
    if (!added.ok) throw new Error(added.error);
    const item = added.item;
    expect(editor.updateRoof(item, { name: "Main", pitch: 35 })).toEqual({ ok: true });
    expect(notify).toHaveBeenLastCalledWith({
      summary: "Edit Main",
      detail: "Edit roof Main: name (was Roof 1), pitch",
    });
    expect(editor.updateRoof(item, { type: "gable", overhang: 150 }, item.edges[1])).toEqual({ ok: true });
    expect(item.edges[1].toJson()).toEqual({ ref: "east", type: "gable", overhang: 150 });
    expect(editor.updateRoof(item, { pitch: null })).toEqual({ ok: true });
    expect(item.explicitPitch).toBeUndefined();
    expect(editor.updateRoof(item, { pitch: 90 })).toMatchObject({ ok: false, field: "pitch" });
    expect(editor.updateRoof(item, { overhang: -1 })).toMatchObject({ ok: false, field: "overhang" });
    expect(editor.updateRoof(item, { eavesHeight: 2100 })).toEqual({ ok: true });
    expect(notify).toHaveBeenLastCalledWith({ summary: "Edit Main", detail: "Edit roof Main: eaves height" });
    expect(item.effectiveEavesHeight.metres).toBe(2.1);
    expect(editor.updateRoof(item, { eavesHeight: null })).toEqual({ ok: true });
    expect(item.effectiveEavesHeight.metres).toBe(level.height.metres);
    expect(editor.updateRoof(item, { eavesHeight: -5 })).toMatchObject({ ok: false, field: "eavesHeight" });
  });

  it("sets a roof's own defaults, nearest of its scopes", () => {
    const { level, notify, editor } = setUp();
    const added = editor.addRoof(level, outer(level));
    if (!added.ok) throw new Error(added.error);
    const item = added.item;
    expect(editor.updateDefaults(item, { roof: { roofing: { type: "polycarbonate" } } }).ok).toBe(true);
    expect(notify).toHaveBeenCalled();
    expect(resolveRoofing(item.defaultsScopes())?.type).toBe("polycarbonate");
    expect(item.defaultsOwners()[0]).toBe(item);
  });

  it("deletes a roof, and a roof with the wall it follows", () => {
    const { plan, level, notify, editor } = setUp();
    const first = editor.addRoof(level, outer(level));
    editor.addRoof(level, outer(level));
    if (!first.ok) throw new Error(first.error);
    expect(editor.deleteRoof(first.item)).toEqual({ ok: true });
    expect(plan.buildings[0].roofs.map((item) => item.name)).toEqual(["Roof 2"]);
    editor.deleteWall(level.walls[0]);
    expect(plan.buildings[0].roofs).toEqual([]);
    expect(notify).toHaveBeenLastCalledWith({
      summary: "Delete south and Roof 2",
      detail: "Delete wall south on Ground, and roof Roof 2",
    });
  });

  it("changes a roof's outline to the areas picked, keeping the settings of edges it keeps", () => {
    const { level, notify, editor } = setUp();
    const added = editor.addRoof(level, outer(level));
    if (!added.ok) throw new Error(added.error);
    const item = added.item;
    editor.updateRoof(item, { pitch: 40 }, item.edges[0]);
    const { areas, outline } = wallAreas(level);
    // Both halves of the box are inside the roof
    expect(areasWithin(areas, wallsPolygon(item.edges.map((edge) => edge.wall)))).toHaveLength(2);
    const west = areas.find((area) => Math.min(...area.polygon.map((point) => point.x)) === 0)!;
    const walls = outline(new Set([west.id]))!.walls;
    expect(editor.setRoofOutline(item, walls)).toEqual({ ok: true });
    expect(item.edges.map((edge) => edge.wall.id).sort()).toEqual(["north", "south", "split", "west"]);
    expect(item.edges.find((edge) => edge.wall.id === "south")?.explicitPitch).toBe(40);
    expect(notify).toHaveBeenLastCalledWith({
      summary: "Change Roof 1 outline",
      detail: "Change the outline of roof Roof 1",
    });
  });
});

describe("a roof's own scope of defaults and eaves height", () => {
  const own = {
    ...roof,
    eavesHeight: 2100,
    defaults: {
      roof: {
        roofing: { type: "polycarbonate", polycarbonate: { thickness: 16, bars: { depth: 80, colour: "brown" } } },
        gutter: { type: "quarterRound" },
      },
    },
  };

  it("load and save as they were, and come before the level's", () => {
    const { document, warnings } = validatePlanJson({
      ...json([own]),
      defaults: { roof: { roofing: { type: "profiledMetal" }, gutter: { colour: "grey" } } },
    } as JsonPlan);
    expect(warnings).toEqual([]);
    const plan = Plan.fromJson(document);
    const loaded = plan.buildings[0].roofs[0];
    expect(loaded.effectiveEavesHeight.metres).toBe(2.1);
    const roofing = resolveRoofing(loaded.defaultsScopes());
    expect(roofing).toMatchObject({ type: "polycarbonate", thickness: { metres: 0.016 } });
    expect(roofing?.type === "polycarbonate" && roofing.bars).toMatchObject({
      depth: { metres: 0.08 },
      colour: "brown",
    });
    expect(loaded.undersideDepth().metres).toBe(0.08);
    expect(resolveGutter(loaded.defaultsScopes())).toMatchObject({ type: "quarterRound", colour: "grey" });
    expect(plan.toJson().buildings?.[0].roofs).toEqual([own]);
  });

  it("hold only a roof's finishes", () => {
    const { warnings } = validatePlanJson(json([{ ...own, defaults: { wall: { width: 90 } } }]));
    expect(warnings).toHaveLength(1);
  });

  it("are among a colour's uses, and follow its renaming", () => {
    const plan = Plan.fromJson(validatePlanJson(json([own])).document);
    expect(colourUses(plan, "brown")).toContain("Main roof defaults: Glazing bar colour");
    renameColourReferences(plan, "brown", "pine");
    expect(plan.buildings[0].roofs[0].toJson().defaults?.roof?.roofing?.polycarbonate?.bars?.colour).toBe("pine");
  });
});

describe("gutters", () => {
  it("are ogee unless set, in the exterior trim's colour unless a scope as near gives their own", () => {
    expect(resolveGutter([])).toMatchObject({ type: "ogee", width: { metres: 0.125 }, height: { metres: 0.09 } });
    const plan = { exteriorTrim: { colour: "cream" }, roof: { gutter: { colour: "black", width: 150 } } };
    expect(resolveGutter([plan])).toMatchObject({ colour: "black", width: { metres: 0.15 } });
    expect(resolveGutter([{ exteriorTrim: { colour: "red" } }, plan])?.colour).toBe("red");
    expect(resolveGutter([{ roof: { gutter: { type: "none" } } }, plan])).toBeUndefined();
  });
});
