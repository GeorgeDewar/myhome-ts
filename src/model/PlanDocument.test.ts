import { describe, expect, it } from "vitest";
import testPlan from "../testData/McKeefry.json";
import { Plan } from "./Plan";
import { PlanDocument } from "./PlanDocument";

describe("PlanDocument", () => {
  it("counts edits and tells listeners", () => {
    const document = new PlanDocument(Plan.fromJson(testPlan));
    let calls = 0;
    const unsubscribe = document.subscribe(() => calls++);
    const building = document.plan.buildings[0];
    expect(document.editor.updateBuilding(building, { name: "Renamed" }).ok).toBe(true);
    expect(document.version).toBe(1);
    expect(calls).toBe(1);
    unsubscribe();
    document.editor.updateBuilding(building, { name: "Again" });
    expect(document.version).toBe(2);
    expect(calls).toBe(1);
  });

  it("replaces the plan with a new editor", () => {
    const first = Plan.fromJson(testPlan);
    const document = new PlanDocument(first);
    const oldEditor = document.editor;
    const second = Plan.fromJson(testPlan);
    document.replace(second, "history");
    expect(document.plan).toBe(second);
    expect(document.editor).not.toBe(oldEditor);
    expect(document.version).toBe(1);
    expect(document.opened).toBe(0);
    expect(document.lastReplacement).toBe("history");

    // The old editor still edits the old plan, but no longer counts as a change to the document
    oldEditor.updateBuilding(first.buildings[0], { name: "Stale" });
    expect(document.version).toBe(1);

    document.replace(Plan.fromJson(testPlan), "open");
    expect(document.opened).toBe(1);
    expect(document.lastReplacement).toBe("open");
  });
});
