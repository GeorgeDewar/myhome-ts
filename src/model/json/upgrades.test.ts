import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import { PLAN_FORMAT_VERSION, upgradePlanJson } from "./upgrades";

describe("upgrading plan files", () => {
  it("treats a file without a format version as format 1, and brings it to the current format", () => {
    const { json, from, steps } = upgradePlanJson({ buildings: [] });
    expect(from).toBe(1);
    expect(steps).toHaveLength(PLAN_FORMAT_VERSION - 1);
    expect(json).toEqual({ buildings: [], formatVersion: PLAN_FORMAT_VERSION });
  });

  it("leaves files in the current or a newer format as they are", () => {
    const current = { formatVersion: PLAN_FORMAT_VERSION, defaults: { lining: { thickness: 1 } } };
    expect(upgradePlanJson(current)).toEqual({ json: current, from: PLAN_FORMAT_VERSION, steps: [] });
    const newer = { formatVersion: PLAN_FORMAT_VERSION + 1 };
    expect(upgradePlanJson(newer).json).toBe(newer);
  });

  it("leaves what isn't a plan for validation", () => {
    expect(upgradePlanJson(null)).toEqual({ json: null, from: 1, steps: [] });
    expect(upgradePlanJson({ formatVersion: "2", buildings: "none" }).json).toEqual({
      formatVersion: PLAN_FORMAT_VERSION,
      buildings: "none",
    });
  });

  it("1 to 2: renames the opening lining defaults of the plan, buildings and levels, in place", () => {
    const input = {
      formatVersion: 1,
      defaults: { interiorWall: { colour: "white" }, lining: { thickness: 31 }, door: { thickness: 35 } },
      buildings: [
        {
          name: "House",
          defaults: { lining: { colour: "white" } },
          levels: [
            {
              number: 0,
              defaults: { lining: { head: { thickness: 20 } } },
              walls: [{ id: "w", start: [0, 0], end: [1, 0], openings: [{ id: "o", lining: { thickness: 5 } }] }],
            },
          ],
        },
      ],
    };
    const { json, steps } = upgradePlanJson(input);
    expect(steps[0]).toBe("Rename the opening lining defaults from lining to openingLining");
    const plan = json as typeof input & { defaults: object };
    expect(Object.keys(plan.defaults)).toEqual(["interiorWall", "openingLining", "door"]);
    expect(plan.buildings[0].defaults).toEqual({ openingLining: { colour: "white" } });
    expect(plan.buildings[0].levels[0].defaults).toEqual({ openingLining: { head: { thickness: 20 } } });
    // An opening's own lining keeps its name
    expect(plan.buildings[0].levels[0].walls[0].openings[0].lining).toEqual({ thickness: 5 });
    // The input is untouched
    expect(input.defaults.lining).toEqual({ thickness: 31 });
  });

  it("1 to 2: keeps openingLining if a file somehow has both", () => {
    const { json } = upgradePlanJson({ defaults: { lining: { thickness: 1 }, openingLining: { thickness: 2 } } });
    expect(json).toMatchObject({ defaults: { lining: { thickness: 1 }, openingLining: { thickness: 2 } } });
  });

  it("2 to 3: gives every wall a type, and moves wall widths in the defaults under the type", () => {
    const input = {
      formatVersion: 2,
      defaults: { wall: { width: 90 }, interiorWall: { colour: "white" } },
      buildings: [
        {
          name: "House",
          defaults: { wall: { width: 100 } },
          levels: [
            {
              number: 0,
              defaults: { wall: { width: 140 } },
              walls: [
                { id: "a", start: [0, 0], end: [1, 0], width: 70 },
                { id: "b", start: [0, 0], end: [0, 1] },
              ],
            },
          ],
        },
      ],
    };
    const { json, steps } = upgradePlanJson(input);
    expect(steps).toEqual([
      "Give every wall a type (timber framed), and keep wall widths under the type in the defaults",
      "Allow colours to refer to the built-in colours (white, grey and pine)",
      "Make the interior door colour the colour of all doors, with the exterior colour for exterior faces",
    ]);
    const plan = json as typeof input;
    expect(plan.defaults).toEqual({ wall: { timberFramed: { width: 90 } }, interiorWall: { colour: "white" } });
    expect(plan.buildings[0].defaults).toEqual({ wall: { timberFramed: { width: 100 } } });
    expect(plan.buildings[0].levels[0].defaults).toEqual({ wall: { timberFramed: { width: 140 } } });
    // A wall's own width stays where it is
    expect(plan.buildings[0].levels[0].walls).toEqual([
      { id: "a", start: [0, 0], end: [1, 0], width: 70, type: "timberFramed" },
      { id: "b", start: [0, 0], end: [0, 1], type: "timberFramed" },
    ]);
  });

  it("4 to 5: makes the interior door colour the colour of all doors, keeping the order of the door defaults", () => {
    const input = {
      formatVersion: 4,
      defaults: { door: { thickness: 40, interior: { colour: "white" }, exterior: { colour: "green" } } },
      buildings: [
        {
          defaults: { door: { interior: {} } },
          levels: [{ defaults: { door: { colour: "red", interior: { colour: "blue" } } } }],
        },
      ],
    };
    const { json, steps } = upgradePlanJson(input);
    expect(steps).toEqual([
      "Make the interior door colour the colour of all doors, with the exterior colour for exterior faces",
    ]);
    const plan = json as typeof input;
    expect(plan.defaults.door).toEqual({ thickness: 40, colour: "white", exterior: { colour: "green" } });
    expect(Object.keys(plan.defaults.door)).toEqual(["thickness", "colour", "exterior"]);
    // An empty interior is dropped; a scope that somehow has both is left for validation to report
    expect(plan.buildings[0].defaults.door).toEqual({});
    expect(plan.buildings[0].levels[0].defaults.door).toEqual({ colour: "red", interior: { colour: "blue" } });
  });

  it("are applied when a plan is read, which records what was done", () => {
    const plan = Plan.fromJson({ defaults: { lining: { thickness: 31 } } });
    expect(plan.defaults).toEqual({ openingLining: { thickness: 31 } });
    expect(plan.format).toEqual({
      from: 1,
      upgrades: [
        "Rename the opening lining defaults from lining to openingLining",
        "Give every wall a type (timber framed), and keep wall widths under the type in the defaults",
        "Allow colours to refer to the built-in colours (white, grey and pine)",
        "Make the interior door colour the colour of all doors, with the exterior colour for exterior faces",
      ],
      newer: false,
      incomplete: false,
    });
    expect(plan.toJson().formatVersion).toBe(PLAN_FORMAT_VERSION);
    expect(plan.loadWarnings).toEqual([]);
  });
});
