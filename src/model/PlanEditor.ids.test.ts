import { describe, expect, it, vi } from "vitest";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";
import type { Window } from "./Opening";

const setup = () => {
  const plan = Plan.fromJson({
    colours: [
      { id: "white", name: "White", value: "FFFFFF" },
      { id: "grey", name: "Grey", value: "888888" },
    ],
    defaults: { interiorWall: { colour: "white" }, openingLining: { colour: "white", head: { colour: "white" } } },
    fences: [
      { id: "fence0", start: [0, 5000], end: [1000, 5000] },
      { id: "fence1", start: [1000, 5000], end: [2000, 5000] },
    ],
    buildings: [
      {
        name: "House",
        defaults: { exteriorTrim: { colour: "white" } },
        levels: [
          {
            number: 0,
            name: "Ground",
            defaults: { window: { sash: { colour: "white" }, glazingBars: { colour: "grey" } } },
            walls: [
              {
                id: "wall0",
                start: [0, 0],
                end: [3000, 0],
                colour: "white",
                openings: [
                  {
                    id: "opening0",
                    width: 900,
                    distanceAlongWall: 1000,
                    faceA: { trim: { colour: "white" } },
                    lining: { bottom: { colour: "white" } },
                    contents: [
                      {
                        type: "Window",
                        windowType: "fixed",
                        sash: { colour: "white" },
                        glazingBars: { colour: "white" },
                      },
                    ],
                  },
                  {
                    id: "opening1",
                    width: 600,
                    distanceAlongWall: 2200,
                    contents: [{ type: "SlidingDoor", colour: "white" }],
                  },
                ],
              },
              { id: "wall1", start: [3000, 0], end: [3000, 3000] },
              { id: "wall2", start: [3000, 3000], end: [0, 0] },
            ],
            rooms: [
              {
                name: "Room",
                defaults: { ceiling: { colour: "white" } },
                walls: [{ ref: "wall0" }, { ref: "wall1" }, { ref: "wall2" }],
              },
            ],
          },
        ],
      },
    ],
  });
  const notify = vi.fn();
  return { plan, editor: new PlanEditor(plan, notify), notify, level: plan.buildings[0].levels[0] };
};

describe("renaming items", () => {
  it("renames walls, updating the rooms that refer to them, and refuses blank or duplicate ids", () => {
    const { plan, editor, notify, level } = setup();
    const [wall0, wall1] = level.walls;
    expect(editor.updateWall(wall0, { id: "north" })).toEqual({ ok: true });
    expect(plan.toJson().buildings?.[0].levels[0].rooms?.[0].walls[0]).toEqual({ ref: "north" });
    expect(Plan.fromJson(plan.toJson()).buildings[0].levels[0].rooms[0].walls[0].id).toBe("north");
    expect(editor.updateWall(wall1, { id: "north" })).toMatchObject({ ok: false, field: "id" });
    expect(editor.updateWall(wall1, { id: " " })).toMatchObject({ ok: false, field: "id" });
    expect(editor.updateWall(wall1, { id: " east" })).toMatchObject({ ok: false, field: "id" });
    expect(editor.updateWall(wall1, { id: "east wall" })).toMatchObject({ ok: false, field: "id" });
    expect(wall1.id).toBe("wall1");
    expect(notify).toHaveBeenCalledOnce();
  });

  it("renames fences and openings, with ids unique for their type", () => {
    const { plan, editor, level } = setup();
    const [fence0, fence1] = plan.fences;
    expect(editor.updateFence(fence1, { id: "fence0" })).toMatchObject({ ok: false, field: "id" });
    expect(editor.updateFence(fence0, { id: "north-boundary" }).ok).toBe(true);
    expect(plan.toJson().fences?.[0].id).toBe("north-boundary");

    const [opening0, opening1] = level.walls[0].openings;
    expect(editor.updateOpening(opening1, { id: "opening0" })).toMatchObject({ ok: false, field: "id" });
    expect(editor.updateOpening(opening0, { id: "lounge-window" }).ok).toBe(true);
    expect(plan.toJson().buildings?.[0].levels[0].walls?.[0].openings?.[0].id).toBe("lounge-window");
  });

  it("points every reference to a colour at its new id", () => {
    const { plan, editor } = setup();
    expect(editor.saveColour({ id: "snow", name: "White", value: "FFFFFF" }, plan.colours[0]).ok).toBe(true);
    const json = JSON.stringify(plan.toJson());
    expect(json).not.toContain('"white"');
    // Every reference was renamed, and the other colour's left alone
    expect(json.match(/"snow"/g)).toHaveLength(13);
    expect(json).toContain('"glazingBars":{"colour":"grey"}');
    const window = plan.buildings[0].levels[0].walls[0].openings[0].contents[0] as Window;
    expect(window.sashColour).toBe("snow");
  });
});
