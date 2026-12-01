import { describe, expect, it, vi } from "vitest";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import type { Window } from "../model/Opening";
import {
  applicableSettings,
  applyOpeningDraft,
  discardsSash,
  effectiveSetting,
  fieldView,
  selectItems,
  type OpeningSelection,
} from "./openingDraft";

const setup = () => {
  const plan = Plan.fromJson({
    defaults: { window: { sash: { depth: 45, glassInset: 30 } } },
    buildings: [
      {
        name: "House",
        defaults: { exteriorDoor: { thickness: 40 }, interiorDoor: { thickness: 38 } },
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              {
                id: "wall",
                start: [0, 0],
                end: [4000, 0],
                openings: [
                  {
                    id: "opening",
                    width: 3000,
                    height: 2000,
                    distanceAlongWall: 2000,
                    contents: [
                      { type: "Window", windowType: "awning", width: 1000, height: 1000, sash: { widthBottom: 23 } },
                      { type: "Window", windowType: "awning", y: 1000, width: 1000, height: 1000 },
                      { type: "Window", windowType: "fixed", x: 1000, width: 1000, sash: { widthBottom: 170 } },
                      { type: "StandardDoor", x: 2000, width: 800, hingeSide: "left", swingDirection: "in" },
                      { type: "SlidingDoor", x: 2800, width: 200 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  const opening = plan.buildings[0].levels[0].walls[0].openings[0];
  const [first, second, third, door, slidingDoor] = opening.contents;
  if (
    first.type !== "Window" ||
    second.type !== "Window" ||
    third.type !== "Window" ||
    door.type !== "StandardDoor" ||
    slidingDoor.type !== "SlidingDoor"
  ) {
    throw new Error("Unexpected opening contents");
  }
  const notify = vi.fn();
  return { plan, opening, first, second, third, door, slidingDoor, notify, editor: new PlanEditor(plan, notify) };
};

const windows = (...items: Window[]): OpeningSelection => selectItems(items);

describe("opening drafts", () => {
  it("renames the opening, trimming spaces and refusing a blank id", () => {
    const { opening, editor } = setup();
    const selection: OpeningSelection = { kind: "opening" };
    expect(fieldView(opening, selection, {}, "openingId").value).toBe("opening");
    expect(applyOpeningDraft(opening, selection, { openingId: "  " }, editor)).toEqual({ openingId: "Enter an ID." });
    expect(applyOpeningDraft(opening, selection, { openingId: " Lounge window " }, editor)).toEqual({});
    expect(opening.id).toBe("Lounge window");
  });

  it("shows where inherited values come from", () => {
    const { opening, first } = setup();
    const selection = windows(first);
    expect(fieldView(opening, selection, {}, "sash.widthBottom")).toMatchObject({
      value: "23",
      ownCount: 1,
      inherited: "35",
    });
    expect(fieldView(opening, selection, {}, "sash.depth")).toMatchObject({
      value: "",
      placeholder: "45",
      ownCount: 0,
      source: { kind: "defaults", name: "Plan defaults" },
    });
    expect(fieldView(opening, selection, {}, "sash.widthTop").source).toEqual({ kind: "builtIn" });
    expect(fieldView(opening, selection, {}, "sash.setback")).toMatchObject({
      placeholder: "0",
      source: { kind: "builtIn", name: "flush" },
    });
    opening.wall!.level!.defaults = { window: { sash: { depth: 50 } } };
    expect(fieldView(opening, selection, {}, "sash.depth")).toMatchObject({
      placeholder: "50",
      source: { kind: "defaults", name: "Ground defaults" },
    });
  });

  it("only offers settings that apply to every selected item, following pending edits", () => {
    const { opening, first, third, door } = setup();
    const ids = (selection: OpeningSelection, draft = {}) => applicableSettings(selection, draft).map((s) => s.id);
    expect(ids(windows(first))).toContain("sash.depth");
    expect(ids(windows(first))).not.toContain("glazingBar.barWidth");
    expect(ids(windows(first), { liteColumns: "3" })).toContain("glazingBar.barWidth");
    expect(ids(windows(first, third), { windowType: "direct" })).not.toContain("sash.depth");
    expect(ids(selectItems([door]))).toEqual(["door.thickness"]);
    expect(ids({ kind: "opening" })).toEqual([]);
    // Bars are as deep as the sash unless set, including a pending sash depth
    expect(effectiveSetting(opening, first, { "sash.depth": "60" }, "glazingBar.barDepth")).toBe(60);
    expect(
      fieldView(opening, windows(first), { liteColumns: "2", "sash.depth": "60" }, "glazingBar.barDepth"),
    ).toMatchObject({ placeholder: "60", source: { kind: "builtIn", name: "same as sash depth" } });
  });

  it("shows mixed values and applies an edit to every selected window", () => {
    const { opening, first, second, third, editor, notify } = setup();
    const selection = windows(first, second, third);
    expect(fieldView(opening, selection, {}, "sash.widthBottom")).toMatchObject({
      value: "",
      placeholder: "mixed",
      mixed: true,
      ownCount: 2,
      mixedValues: [
        ["23", 1],
        ["35", 1],
        ["170", 1],
      ],
    });
    expect(fieldView(opening, selection, {}, "windowType")).toMatchObject({ mixed: true, placeholder: "mixed" });
    expect(fieldView(opening, selection, {}, "sash.depth")).toMatchObject({ mixed: false, placeholder: "45" });

    expect(applyOpeningDraft(opening, selection, { "sash.setback": "10", "sash.widthBottom": "40" }, editor)).toEqual(
      {},
    );
    for (const window of [first, second, third]) {
      expect(window.toJson().sash).toEqual({ setback: 10, widthBottom: 40 });
    }
    expect(notify).toHaveBeenCalledTimes(3);

    // A reset clears every window's own value, so they inherit again
    expect(fieldView(opening, selection, { "sash.setback": "" }, "sash.setback")).toMatchObject({
      value: "",
      placeholder: "0",
      ownCount: 0,
    });
    expect(applyOpeningDraft(opening, selection, { "sash.setback": "" }, editor)).toEqual({});
    expect(first.toJson().sash).toEqual({ widthBottom: 40 });
  });

  it("checks every edit before applying any of them", () => {
    const { opening, first, second, editor, notify } = setup();
    const selection = windows(first, second);
    expect(
      applyOpeningDraft(
        opening,
        selection,
        { windowType: "fixed", "sash.depth": "0", "sash.setback": "-1", "sashBevel.exteriorBevelWidth": "-1" },
        editor,
      ),
    ).toEqual({
      "sash.depth": expect.stringContaining("positive"),
      "sash.setback": expect.stringContaining("zero"),
      "sashBevel.exteriorBevelWidth": expect.stringContaining("zero"),
    });
    expect(first.windowType).toBe("awning");
    expect(notify).not.toHaveBeenCalled();
    expect(applyOpeningDraft(opening, selection, { liteColumns: "0", x: "1.5" }, editor)).toEqual({
      liteColumns: "Enter a whole number of at least 1.",
      x: "Enter a whole number of millimetres, or leave it blank.",
    });
  });

  it("edits sash settings, which can be zero where allowed, and clears them", () => {
    const { opening, first, editor } = setup();
    const selection = windows(first);
    expect(
      applyOpeningDraft(
        opening,
        selection,
        {
          windowType: "fixed",
          "sash.widthTop": "45.5",
          "sash.setback": "0",
          "sash.widthBottom": "",
          "sashBevel.exteriorBevelWidth": "7.5",
          "sashBevel.exteriorBevelDepth": "15",
        },
        editor,
      ),
    ).toEqual({});
    expect(first.toJson()).toMatchObject({
      windowType: "fixed",
      sash: { widthTop: 45.5, setback: 0, exterior: { bevelWidth: 7.5, bevelDepth: 15 } },
    });
    expect(first.toJson().sash).not.toHaveProperty("widthBottom");
  });

  it("edits lites and glazing bars, which a single pane discards", () => {
    const { opening, first, editor } = setup();
    const selection = windows(first);
    // Bar settings are ignored while the window has a single lite
    expect(applyOpeningDraft(opening, selection, { "glazingBar.barWidth": "-5" }, editor)).toEqual({});
    expect(first.glazingBars).toBeUndefined();
    expect(
      applyOpeningDraft(
        opening,
        selection,
        { liteColumns: "3", liteRows: "2", "glazingBar.barWidth": "18", "glazingBar.interiorBevelWidth": "6" },
        editor,
      ),
    ).toEqual({});
    expect(first.toJson()).toMatchObject({
      lites: { columns: 3, rows: 2 },
      glazingBars: { width: 18, interior: { bevelWidth: 6 } },
    });
    expect(applyOpeningDraft(opening, selection, { liteColumns: "", liteRows: "1" }, editor)).toEqual({});
    expect(first.toJson()).not.toHaveProperty("lites");
    expect(first.toJson()).not.toHaveProperty("glazingBars");
  });

  it("warns before switching to direct glazing, which discards the sash", () => {
    const { opening, first, second, editor } = setup();
    expect(discardsSash(windows(first), { windowType: "direct" })).toBe(true);
    expect(discardsSash(windows(second), { windowType: "direct" })).toBe(false);
    expect(discardsSash(windows(first), { windowType: "fixed" })).toBe(false);
    expect(applyOpeningDraft(opening, windows(first), { windowType: "direct", "sash.depth": "x" }, editor)).toEqual({});
    expect(first.toJson()).toEqual({ type: "Window", windowType: "direct", width: 1000, height: 1000 });
  });

  it("edits door settings, letting the thickness and open angle inherit again", () => {
    const { opening, door, slidingDoor, editor } = setup();
    const selection = selectItems([door]);
    // A wall with no rooms against it is exterior, so the door takes the exterior defaults
    expect(fieldView(opening, selection, {}, "door.thickness")).toMatchObject({
      placeholder: "40",
      source: { kind: "defaults", name: "House defaults" },
    });
    expect(fieldView(opening, selection, {}, "openAngle")).toMatchObject({ value: "", placeholder: "90" });
    expect(applyOpeningDraft(opening, selection, { openAngle: "200" }, editor)).toEqual({
      openAngle: "Enter an angle between 0 and 180 degrees.",
    });
    expect(
      applyOpeningDraft(
        opening,
        selection,
        { hingeSide: "right", swingDirection: "out", "door.thickness": "50", openAngle: "22.5" },
        editor,
      ),
    ).toEqual({});
    expect(door.toJson()).toMatchObject({ hingeSide: "right", swingDirection: "out", thickness: 50, openAngle: 22.5 });
    expect(applyOpeningDraft(opening, selection, { "door.thickness": "", openAngle: "" }, editor)).toEqual({});
    expect(door.toJson()).not.toHaveProperty("thickness");
    expect(door.toJson()).not.toHaveProperty("openAngle");

    expect(applyOpeningDraft(opening, selectItems([slidingDoor]), { "door.thickness": "55" }, editor)).toEqual({});
    expect(opening.doorThickness(slidingDoor).toJson()).toBe(55);
  });

  it("edits item positions and sizes, reporting which item doesn't fit", () => {
    const { opening, first, second, editor } = setup();
    expect(fieldView(opening, windows(first, second), {}, "y")).toMatchObject({ mixed: true, placeholder: "mixed" });
    expect(fieldView(opening, windows(first), {}, "x")).toMatchObject({ value: "", placeholder: "0" });
    expect(applyOpeningDraft(opening, windows(first, second), { width: "900" }, editor)).toEqual({});
    expect([first.width?.toJson(), second.width?.toJson()]).toEqual([900, 900]);
    expect(applyOpeningDraft(opening, windows(first, second), { height: "1500" }, editor)).toEqual({
      form: "Item 2: The item must fit within the opening.",
    });
  });

  it("edits the opening, requiring its width and position", () => {
    const { opening, editor, notify } = setup();
    const selection: OpeningSelection = { kind: "opening" };
    expect(fieldView(opening, selection, {}, "openingHeight")).toMatchObject({ value: "2000" });
    expect(fieldView(opening, selection, {}, "distanceFromFloor")).toMatchObject({ value: "", placeholder: "0" });
    expect(applyOpeningDraft(opening, selection, { openingWidth: "", distanceAlongWall: "1.5" }, editor)).toEqual({
      openingWidth: "Enter a positive number of millimetres.",
      distanceAlongWall: "Enter a whole number of millimetres.",
    });
    expect(notify).not.toHaveBeenCalled();
    expect(
      applyOpeningDraft(
        opening,
        selection,
        { shape: "halfCircleArch", openingWidth: "3200", openingHeight: "", distanceFromFloor: "100" },
        editor,
      ),
    ).toEqual({});
    expect(opening.toJson()).toMatchObject({ shape: "halfCircleArch", width: 3200, distanceFromFloor: 100 });
    expect(opening.height).toBeUndefined();
    expect(applyOpeningDraft(opening, selection, { openingWidth: "500" }, editor)).toEqual({
      form: "Opening items must fit within the opening.",
    });
  });

  it("reports items removed from the plan", () => {
    const { opening, door, editor } = setup();
    const selection = selectItems([door]);
    opening.contents = opening.contents.filter((item) => item !== door);
    expect(applyOpeningDraft(opening, selection, { hingeSide: "right" }, editor)).toEqual({
      form: "This door is no longer in the plan.",
    });
  });
});
