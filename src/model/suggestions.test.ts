import { describe, expect, it } from "vitest";
import schema from "../../schema.json";
import testPlan from "../testData/McKeefry.json";
import type { JsonPlan, JsonWall } from "./json/Document";
import { losesDataOnSaving, Plan } from "./Plan";
import { PlanDocument } from "./PlanDocument";
import { planCompleteness, suggestionOrder } from "./suggestions";

const corners = [
  [0, 0],
  [4000, 0],
  [4000, 3000],
  [0, 3000],
] as const;
const walls = corners.map((start, index) => ({
  id: `w${index}`,
  type: "timberFramed",
  start,
  end: corners[(index + 1) % corners.length],
})) as unknown as JsonWall[];
const rooms = [{ id: "r", name: "Room", walls: walls.map(({ id }) => ({ ref: id })) }];

const house = (level: object = {}, rest: Partial<JsonPlan> = {}) =>
  Plan.fromJson({
    buildings: [{ id: "b", name: "House", levels: [{ id: "l", number: 0, name: "Ground", ...level }] }],
    ...rest,
  });

describe("planCompleteness", () => {
  it("suggests every step that the schema lets a plan skip", () => {
    expect(schema.properties.skippedSuggestions.items.enum).toEqual(suggestionOrder);
  });

  it("suggests walls until they enclose an area, then rooms, then doors and windows", () => {
    expect(planCompleteness(house())).toEqual({ done: 0, total: 10, next: "walls" });
    expect(planCompleteness(house({ walls: walls.slice(0, 3) })).next).toBe("walls");
    expect(planCompleteness(house({ walls })).next).toBe("rooms");
    expect(planCompleteness(house({ walls, rooms }))).toEqual({ done: 2, total: 10, next: "openings" });
  });

  it("doesn't count an opening with nothing in it as a door or window", () => {
    const withOpening = (contents: object[]) => {
      const opening = { id: "o", width: 900, height: 1200, distanceAlongWall: 1500, contents };
      return planCompleteness(house({ walls: [{ ...walls[0], openings: [opening] }, ...walls.slice(1)], rooms })).next;
    };
    expect(withOpening([])).toBe("openings");
    expect(withOpening([{ id: "w", type: "Window", windowType: "awning" }])).toBe("roof");
  });

  it("counts a finish chosen anywhere, even as none, and needs both linings", () => {
    const skippedSuggestions = ["openings", "roof"] as const;
    const next = (defaults: JsonPlan["defaults"], levelDefaults?: object) =>
      planCompleteness(
        house({ walls, rooms, defaults: levelDefaults }, { defaults, skippedSuggestions: [...skippedSuggestions] }),
      ).next;
    expect(next(undefined)).toBe("cladding");
    expect(next({ exteriorWall: { cladding: { type: "none" } } })).toBe("linings");
    const cladding = { exteriorWall: { cladding: { type: "weatherboard" as const } } };
    expect(next({ ...cladding, interiorWall: { lining: { type: "plasterboard" } } })).toBe("linings");
    expect(
      next(
        { ...cladding, interiorWall: { lining: { type: "plasterboard" } } },
        { ceiling: { lining: { type: "none" } } },
      ),
    ).toBe("floorStructure");
  });

  it("finds nothing left to add to the test plan", () => {
    expect(planCompleteness(Plan.fromJson(testPlan))).toEqual({ done: 10, total: 10, next: undefined });
  });
});

describe("skipping suggestions", () => {
  it("moves on to the next, leaves it out of the total, and saves it in the plan", () => {
    const document = new PlanDocument(house());
    expect(document.editor.skipSuggestion("walls")).toEqual({ ok: true });
    expect(document.lastChange).toEqual({ summary: "Skip: Draw the walls", detail: "Skip suggestion: Draw the walls" });
    expect(planCompleteness(document.plan)).toEqual({ done: 0, total: 9, next: "rooms" });
    const saved = document.plan.toJson();
    expect(saved.skippedSuggestions).toEqual(["walls"]);
    const reloaded = Plan.fromJson(saved);
    expect(reloaded.loadWarnings).toEqual([]);
    expect(planCompleteness(reloaded).next).toBe("rooms");
  });

  it("keeps the rest of a plan that skips a suggestion this version doesn't know, but won't lose it by saving", () => {
    const plan = Plan.fromJson({ ...house().toJson(), skippedSuggestions: ["roof", "solarPanels"] });
    expect(plan.buildings).toHaveLength(1);
    expect(plan.skippedSuggestions).toEqual(["roof"]);
    expect(plan.loadWarnings).toHaveLength(1);
    expect(losesDataOnSaving(plan)).toBe(true);
  });
});
