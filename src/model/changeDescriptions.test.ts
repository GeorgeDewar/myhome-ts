import { describe, expect, it } from "vitest";
import testPlan from "../testData/McKeefry.json";
import { change, commitMessage, type Change } from "./changeDescriptions";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";
import type { StandardDoor, Window } from "./Opening";

describe("commitMessage", () => {
  it("leads with the summary, followed by the details unless they would only repeat it", () => {
    expect(commitMessage([])).toBeUndefined();
    expect(commitMessage([change("Add fence: fence3")])).toBe("Add fence: fence3");
    expect(commitMessage([change("Move wall12", "Move wall wall12 on Floor 0")])).toBe(
      "Move wall12\n\n- Move wall wall12 on Floor 0",
    );
  });

  it("lists repeated changes once", () => {
    const nudge = change("Move wall12", "Move wall wall12 on Floor 0");
    const door = (detail: string) => change("Edit frontDoor", detail);
    expect(commitMessage([nudge, nudge, nudge])).toBe("Move wall12\n\n- Move wall wall12 on Floor 0");
    expect(commitMessage([door("Edit opening frontDoor: width"), door("Edit door in opening frontDoor: swing")])).toBe(
      "Edit frontDoor\n\n- Edit opening frontDoor: width\n- Edit door in opening frontDoor: swing",
    );
  });
});

describe("PlanEditor's descriptions", () => {
  const setUp = () => {
    const plan = Plan.fromJson({ ...testPlan, measurements: [] });
    const changes: Change[] = [];
    const editor = new PlanEditor(plan, (change) => changes.push(change));
    const level = plan.buildings[0].levels[0];
    const wall = (id: string) => level.walls.find((candidate) => candidate.id === id)!;
    return { plan, editor, changes, level, wall };
  };

  it("summarise briefly, with the level and the fields in the detail", () => {
    const { editor, changes, level, wall } = setUp();
    editor.moveLine({ kind: "translate", item: wall("wall12"), delta: [10, 0] });
    editor.moveLine({ kind: "end", item: wall("wall12"), end: "start", position: [0, 0] });
    editor.updateWall(wall("wall12"), { id: "hallWall" });
    editor.updateWall(wall("hallWall"), { id: "wall12", width: 120, attic: true });
    editor.addWall(level, [0, 0], [1000, 0]);
    // Those without names are described by where they are
    const between = "wall between Kitchen and Dining Room";
    expect(changes).toEqual([
      change(`Move ${between}`, `Move ${between} on Downstairs of House`),
      change(`Move ${between}`, `Move the start of ${between} on Downstairs of House`),
      change(`Edit ${between}`, `Edit ${between} on Downstairs of House: ID (was wall12)`),
      change(`Edit ${between}`, `Edit ${between} on Downstairs of House: ID (was hallWall), width, attic`),
      change("Add wall", expect.stringMatching(/^Add wall.* on Downstairs of House$/)),
    ]);
  });

  it("summarise changes inside an opening as an edit of the opening", () => {
    const { editor, changes, wall } = setUp();
    const opening = wall("dsEastWall3").openings.find((candidate) => candidate.id === "frontDoor")!;
    const door = opening.contents[2] as StandardDoor;
    editor.updateWindow(opening.contents[4] as Window, { liteColumns: 7 });
    editor.updateDoor(door, { hingeSide: door.hingeSide === "left" ? "right" : "left", openAngle: 30 });
    editor.deleteOpeningItem(door);
    expect(changes).toEqual([
      change("Edit Front door", "Edit window 2 in opening Front door on Downstairs of House: lites"),
      change("Edit Front door", "Edit door in opening Front door on Downstairs of House: hinge side, open angle"),
      change("Edit Front door", "Delete door in opening Front door on Downstairs of House"),
    ]);
  });

  it("name rooms removed with a wall", () => {
    const { editor, changes, wall } = setUp();
    editor.deleteWall(wall("wall10"));
    expect(changes).toEqual([
      change(
        "Delete wall between Lounge and Hallway, Lounge, Kitchen, Hallway, and Coat Cupboard",
        "Delete wall between Lounge and Hallway on Downstairs of House, and rooms Lounge, Kitchen, Hallway, Coat Cupboard",
      ),
    ]);
  });
});
