import { describe, expect, it, vi } from "vitest";
import {
  defaultsFields,
  ownerFields,
  readDefault,
  resolveDefaultField,
  writeDefault,
  defaultsFieldById,
  materialIdOf,
  materialValue,
  readField,
  writeField,
} from "./defaultsFields";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const field = (id: string) => defaultsFieldById.get(id)!;

describe("defaults fields", () => {
  it("place window settings where the defaults keep them", () => {
    expect(field("sash.depth").path).toEqual(["window", "sash", "depth"]);
    expect(field("sashBevel.exteriorBevelWidth").path).toEqual(["window", "sash", "exterior", "bevelWidth"]);
    expect(field("glazingBar.barWidth").path).toEqual(["window", "glazingBars", "width"]);
    expect(field("glazingBar.interiorBevelDepth").path).toEqual(["window", "glazingBars", "interior", "bevelDepth"]);
    expect(new Set(defaultsFields.map((candidate) => candidate.id)).size).toBe(defaultsFields.length);
  });

  it("write values, removing objects left empty", () => {
    const written = writeDefault(undefined, ["openingLining", "head", "thickness"], 25);
    expect(written).toEqual({ openingLining: { head: { thickness: 25 } } });
    expect(readDefault(written, ["openingLining", "head", "thickness"])).toBe(25);
    const withColour = writeDefault(written, ["roof", "colour"], "red");
    expect(writeDefault(withColour, ["openingLining", "head", "thickness"], undefined)).toEqual({
      roof: { colour: "red" },
    });
    expect(writeDefault({ roof: { colour: "red" } }, ["roof", "colour"], undefined)).toBeUndefined();
    // The original isn't changed
    expect(written).toEqual({ openingLining: { head: { thickness: 25 } } });
  });

  it("replaces a covering's colour with a material, and the other way round", () => {
    const look = defaultsFieldById.get("floor.covering.carpet.colour")!;
    const coloured = { floor: { covering: { carpet: { thickness: 12, colour: "grey" } } } };
    const textured = writeField(coloured, look, materialValue("wool"));
    expect(textured).toEqual({ floor: { covering: { carpet: { thickness: 12, material: "wool" } } } });
    expect(materialIdOf(readField(textured, look))).toBe("wool");
    expect(writeField(textured, look, "grey")).toEqual(coloured);
    expect(writeField(textured, look, undefined)).toEqual({ floor: { covering: { carpet: { thickness: 12 } } } });
  });

  it("resolve a side of the lining from its own scope's all-sides value, then further scopes", () => {
    const plan = Plan.fromJson({
      defaults: { openingLining: { thickness: 20, head: { thickness: 30 } } },
      buildings: [{ name: "House", defaults: { openingLining: { exteriorProjection: 5 } }, levels: [] }],
    });
    const house = plan.buildings[0];
    const parents = { scopes: plan.defaultsScopes(), names: plan.defaultsScopeNames(), owners: plan.defaultsOwners() };
    const resolve = (id: string, own?: object) =>
      resolveDefaultField(field(id), parents.scopes, parents.names, parents.owners, () => undefined, {
        defaults: own,
        name: "House defaults",
        owner: house,
      });
    expect(resolve("openingLining.head.thickness")).toMatchObject({ value: 30, source: { name: "Plan defaults" } });
    expect(resolve("openingLining.left.thickness")).toMatchObject({ value: 20, source: { owner: plan } });
    expect(resolve("openingLining.left.exteriorProjection", house.defaults)).toMatchObject({
      value: 5,
      source: { name: "House defaults, all sides", owner: house },
    });
    expect(resolve("openingLining.left.interiorProjection")).toMatchObject({ value: 0, source: { kind: "builtIn" } });
  });

  it("save scopes through the editor, checking them as when loading", () => {
    const plan = Plan.fromJson({
      colours: [{ id: "white", name: "White", value: "FFFFFF" }],
      buildings: [
        {
          name: "House",
          levels: [{ number: 0, name: "Ground", walls: [{ id: "a", start: [0, 0], end: [1000, 0] }], rooms: [] }],
        },
      ],
    });
    const notify = vi.fn();
    const editor = new PlanEditor(plan, notify);
    const [level] = plan.buildings[0].levels;
    expect(
      editor.updateDefaults(level, { wall: { timberFramed: { width: 150 } }, interiorWall: { colour: "white" } }),
    ).toEqual({ ok: true });
    expect(level.walls[0].width.toJson()).toBe(150);
    expect(editor.updateDefaults(level, { wall: { timberFramed: { width: -1 } } }).ok).toBe(false);
    expect(editor.updateDefaults(plan, { roof: { colour: "missing" } }).ok).toBe(false);
    // Fences belong to the plan, so only its defaults hold their colour
    expect(ownerFields(plan).some((candidate) => candidate.id === "fence.colour")).toBe(true);
    expect(ownerFields(level).some((candidate) => candidate.id === "fence.colour")).toBe(false);
    expect(editor.updateDefaults(level, { fence: { colour: "white" } }).ok).toBe(false);
    expect(editor.updateDefaults(level, undefined)).toEqual({ ok: true });
    expect(level.defaults).toBeUndefined();
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("offer exterior wall settings only to outdoor rooms", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                { id: "a", type: "timberFramed", start: [0, 0], end: [1000, 0] },
                { id: "b", type: "timberFramed", start: [1000, 0], end: [0, 1000] },
                { id: "c", type: "timberFramed", start: [0, 1000], end: [0, 0] },
              ],
              rooms: [
                { name: "Lounge", walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }] },
                { name: "Verandah", outdoor: true, walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }] },
                { name: "Attic", attic: true, walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }] },
              ],
            },
          ],
        },
      ],
    });
    const [lounge, verandah, attic] = plan.buildings[0].levels[0].rooms;
    const offers = (room: typeof lounge) =>
      ownerFields(room).some((candidate) => candidate.id === "exteriorWall.cladding.type");
    expect(offers(lounge)).toBe(false);
    expect(offers(verandah)).toBe(true);
    expect(offers(attic)).toBe(false);
    expect(ownerFields(plan.buildings[0]).some((candidate) => candidate.id === "exteriorWall.cladding.type")).toBe(
      true,
    );
  });
});
