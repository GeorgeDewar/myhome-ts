import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { applyPropertyDraft, createPropertyDraft } from "./propertyDraft";
import { PropertyWindow } from "./PropertyWindow";

const setup = () => {
  const plan = Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            rooms: [{ name: "Room", walls: [{ ref: "wall" }] }],
            walls: [
              {
                id: "wall",
                start: [0, 0],
                end: [3000, 0],
                openings: [
                  {
                    id: "opening",
                    width: 1000,
                    distanceAlongWall: 500,
                    contents: [
                      { type: "StandardDoor", hingeSide: "left", swingDirection: "in" },
                      { type: "SlidingDoor" },
                      { type: "Window", windowType: "awning" },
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
  const level = plan.buildings[0].levels[0];
  const wall = level.walls[0];
  const opening = wall.openings[0];
  const [door, slidingDoor, window] = opening.contents;
  if (door.type !== "StandardDoor" || slidingDoor.type !== "SlidingDoor" || window.type !== "Window") {
    throw new Error("Unexpected opening contents");
  }
  const notify = vi.fn();
  return { plan, level, wall, opening, door, slidingDoor, window, notify, editor: new PlanEditor(plan, notify) };
};

describe("property drafts", () => {
  it("turns a wall glazed, dropping its openings, and gives it its own frame material and member width", () => {
    const { wall, editor } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    expect(draft.values.wallType).toBe("timberFramed");
    draft.values = { ...draft.values, wallType: "glazed", material: "timber", memberWidth: "60" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.glazed).toBe(true);
    expect(wall.openings).toEqual([]);
    expect(wall.toJson()).toMatchObject({ type: "glazed", material: "timber", memberWidth: 60 });
    editor.updateWall(wall, { frame: { columns: [{}, { item: { type: "SlidingDoor" } }] } });
    expect(wall.framePart.columns).toHaveLength(2);
    // Back to timber framing, the frame and its settings go
    editor.updateWall(wall, { type: "timberFramed" });
    expect(wall.toJson()).not.toHaveProperty("frame");
    expect(wall.toJson()).not.toHaveProperty("material");
  });

  it("marks a room as outdoors, removing the flag when it's turned off", () => {
    const { level, editor, plan } = setup();
    const [room] = level.rooms;
    const draft = createPropertyDraft({ kind: "room", item: room });
    expect(draft.values.outdoor).toBe(false);
    draft.values = { ...draft.values, outdoor: true };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(plan.toJson().buildings?.[0].levels[0].rooms?.[0].outdoor).toBe(true);
    const off = createPropertyDraft({ kind: "room", item: room });
    off.values = { ...off.values, outdoor: false };
    expect(applyPropertyDraft(off, editor)).toEqual({});
    expect(room.outdoor).toBeUndefined();
  });

  it("marks a room as an attic space, removing the flag when it's turned off", () => {
    const { level, editor, plan } = setup();
    const [room] = level.rooms;
    const draft = createPropertyDraft({ kind: "room", item: room });
    expect(draft.values.attic).toBe(false);
    draft.values = { ...draft.values, attic: true };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(plan.toJson().buildings?.[0].levels[0].rooms?.[0].attic).toBe(true);
    const off = createPropertyDraft({ kind: "room", item: room });
    off.values = { ...off.values, attic: false };
    expect(applyPropertyDraft(off, editor)).toEqual({});
    expect(room.attic).toBeUndefined();
  });

  it("edits and clears multiline label text independently of the room name", () => {
    const { level, editor } = setup();
    const room = level.rooms[0];
    const draft = createPropertyDraft({ kind: "roomLabel", item: room });
    draft.values = { ...draft.values, labelText: "First\nSecond" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(room.name).toBe("Room");
    expect(room.toJson().label).toEqual({ text: "First\nSecond" });
    const reset = createPropertyDraft({ kind: "roomLabel", item: room });
    reset.values = { ...reset.values, labelText: "" };
    expect(applyPropertyDraft(reset, editor)).toEqual({});
    expect(room.toJson().label).toBeUndefined();
  });

  it("edits label size and angle atomically, without saving unchanged automatic values", () => {
    const { level, editor, notify } = setup();
    const room = level.rooms[0];
    const target = { kind: "roomLabel" as const, item: room };
    const draft = createPropertyDraft(target);
    expect(draft.values).toEqual({ labelText: "", fontSize: "", rotation: "" });
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(room.label).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();

    draft.values = { ...draft.values, labelText: "New", fontSize: "150.5", rotation: "35" };
    expect(applyPropertyDraft(draft, editor).fontSize).toBeDefined();
    expect(room.label).toBeUndefined();
    draft.values = { ...draft.values, fontSize: "151" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(room.label).toEqual({ text: "New", fontSize: 151, rotation: 35 });
    const reset = createPropertyDraft(target);
    expect(reset.values).toMatchObject({ fontSize: "151", rotation: "35" });
    reset.values = { ...reset.values, fontSize: "", rotation: "" };
    expect(applyPropertyDraft(reset, editor)).toEqual({});
    expect(room.label).toEqual({ text: "New" });
    room.label = { text: "New", rotation: 0 };
    const zeroRotation = createPropertyDraft(target);
    expect(zeroRotation.values.rotation).toBe("0");
    expect(applyPropertyDraft(zeroRotation, editor)).toEqual({});
    expect(room.label.rotation).toBe(0);
  });

  it("shows a separate window for a room's label", () => {
    const { level, editor, plan } = setup();
    const room = level.rooms[0];
    const target = { kind: "roomLabel" as const, item: room };
    const markup = renderToStaticMarkup(
      createElement(PropertyWindow, { target, plan, editPlan: editor, onClose: () => {} }),
    );
    expect(markup).toContain('aria-label="Room, room label"');
    expect(markup).toContain('id="property-fontSize"');
    expect(markup).toContain('id="property-rotation"');
    expect(markup).toContain('placeholder="Automatic"');
    expect(markup).toContain('placeholder="0"');
    const roomMarkup = renderToStaticMarkup(
      createElement(PropertyWindow, {
        target: { kind: "room", item: room },
        plan,
        editPlan: editor,
        onClose: () => {},
      }),
    );
    expect(roomMarkup).not.toContain("Label text");
  });

  it("applies wall edits only on request, preserving defaults for unchanged values", () => {
    const { wall, editor, notify } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.explicitWidth).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();

    draft.values = { width: "250" };
    expect(wall.width.toJson()).toBe(90);
    expect(notify).not.toHaveBeenCalled();
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.width.toJson()).toBe(250);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("shows where an inherited wall width comes from, and clears the wall's own width to inherit it again", () => {
    const { wall, editor, plan } = setup();
    const markup = () =>
      renderToStaticMarkup(
        createElement(PropertyWindow, {
          target: { kind: "wall", item: wall },
          plan,
          editPlan: editor,
          onClose: () => {},
        }),
      );
    expect(markup()).toContain('id="property-width"');
    expect(markup()).toContain('placeholder="90"');
    expect(markup()).toContain("built-in");

    const draft = createPropertyDraft({ kind: "wall", item: wall });
    draft.values = { width: "120" };
    applyPropertyDraft(draft, editor);
    expect(markup()).toContain("is-own");
    expect(markup()).toMatch(/aria-label="Reset [^"]* to 90"/);

    const reset = createPropertyDraft({ kind: "wall", item: wall });
    expect(reset.values.width).toBe("120");
    reset.values = { width: "" };
    expect(applyPropertyDraft(reset, editor)).toEqual({});
    expect(wall.explicitWidth).toBeUndefined();
  });

  it("rejects invalid and stale wall edits without mutating or notifying", () => {
    const { level, wall, editor, notify } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    draft.values = { width: "-10" };
    expect(applyPropertyDraft(draft, editor).width).toBeDefined();
    level.walls.pop();
    draft.values = { width: "200" };
    expect(applyPropertyDraft(draft, editor)).toEqual({ form: "This wall is no longer in the plan." });
    draft.values = { ...draft.initialValues, virtual: true };
    expect(applyPropertyDraft(draft, editor)).toEqual({ form: "This wall is no longer in the plan." });
    expect(wall.width.toJson()).toBe(90);
    expect(notify).not.toHaveBeenCalled();
  });

  it("overrides a wall's stud centres and rows of blocking, inheriting them when blank", () => {
    const { level, wall, editor, plan, notify } = setup();
    level.defaults = { wall: { timberFramed: { studCentreSpacing: 400 } } };
    const markup = (item = wall) =>
      renderToStaticMarkup(
        createElement(PropertyWindow, { target: { kind: "wall", item }, plan, editPlan: editor, onClose: () => {} }),
      );
    expect(markup()).toContain("Stud centres");
    expect(markup()).toMatch(/id="property-studCentreSpacing"[^>]*placeholder="400"/);
    expect(markup()).toMatch(/id="property-blockingRows"[^>]*placeholder="3"/);
    expect(wall.studCentreSpacing.toJson()).toBe(400);

    const draft = createPropertyDraft({ kind: "wall", item: wall });
    draft.values = { ...draft.initialValues, studCentreSpacing: "450", blockingRows: "0" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.toJson()).toMatchObject({ studCentreSpacing: 450, blockingRows: 0 });
    expect(wall.blockingRows).toBe(0);
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ detail: expect.stringContaining("stud centres, blocking rows") }),
    );
    expect(markup()).toMatch(/aria-label="Reset [^"]* to 3"/);

    const reset = createPropertyDraft({ kind: "wall", item: wall });
    expect(reset.values).toMatchObject({ studCentreSpacing: "450", blockingRows: "0" });
    reset.values = { ...reset.initialValues, studCentreSpacing: "", blockingRows: "" };
    expect(applyPropertyDraft(reset, editor)).toEqual({});
    expect(wall.explicitStudCentreSpacing).toBeUndefined();
    expect(wall.explicitBlockingRows).toBeUndefined();
    expect(wall.studCentreSpacing.toJson()).toBe(400);

    wall.virtual = true;
    expect(markup()).not.toContain("Stud centres");
  });

  it("rejects stud centres and rows of blocking that aren't valid, under their fields", () => {
    const { wall, editor, notify } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    draft.values = { ...draft.initialValues, blockingRows: "1.5" };
    expect(applyPropertyDraft(draft, editor).blockingRows).toBeDefined();
    draft.values = { ...draft.initialValues, studCentreSpacing: "0" };
    expect(applyPropertyDraft(draft, editor).studCentreSpacing).toBeDefined();
    expect(wall.explicitStudCentreSpacing).toBeUndefined();
    expect(wall.explicitBlockingRows).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it("renames walls, trimming spaces, and reports a duplicate id under its field", () => {
    const { plan, wall, editor } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    draft.values = { ...draft.values, id: " north-wall " };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(plan.toJson().buildings?.[0].levels[0].rooms?.[0].walls).toEqual([{ ref: "north-wall" }]);
    const fence = Plan.fromJson({
      fences: [
        { id: "a", start: [0, 0], end: [1000, 0] },
        { id: "b", start: [0, 1000], end: [1000, 1000] },
      ],
    });
    const fenceDraft = createPropertyDraft({ kind: "fence", item: fence.fences[1] });
    fenceDraft.values = { ...fenceDraft.values, id: "a" };
    expect(applyPropertyDraft(fenceDraft, new PlanEditor(fence, () => {}))).toEqual({
      id: "Another fence already has this ID.",
    });
  });

  it("applies room changes", () => {
    const { level, editor, notify } = setup();
    const room = level.rooms[0];
    const roomDraft = createPropertyDraft({ kind: "room", item: room });
    roomDraft.values = { name: "Kitchen" };
    expect(room.name).toBe("Room");

    expect(applyPropertyDraft(roomDraft, editor)).toEqual({});
    expect(room.name).toBe("Kitchen");
    expect(room.walls).toEqual([level.walls[0]]);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("reports removed rooms without applying their drafts", () => {
    const { level, editor, notify } = setup();
    const room = level.rooms[0];
    const roomDraft = createPropertyDraft({ kind: "room", item: room });
    roomDraft.values = { name: "Kitchen" };
    level.rooms.pop();

    expect(applyPropertyDraft(roomDraft, editor).form).toBe("This room is no longer in the plan.");
    expect(room.name).toBe("Room");
    expect(notify).not.toHaveBeenCalled();
  });

  it("applies wall endpoints atomically with width and rejects collapsed or fractional lines", () => {
    const { wall, editor, notify } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    draft.values = { ...draft.values, width: "-1", endX: "1500" };
    expect(applyPropertyDraft(draft, editor)).toEqual({
      width: "Framing width must be a positive, finite number of millimetres.",
    });
    draft.values = { ...draft.values, width: "200", endX: "0" };
    expect(applyPropertyDraft(draft, editor).form).toBeDefined();
    expect(wall.width.toJson()).toBe(90);
    expect(wall.to.x.toPositionJson()).toBe(3000);
    draft.values = { ...draft.values, endX: "1500.5" };
    expect(applyPropertyDraft(draft, editor).form).toBeDefined();
    expect(notify).not.toHaveBeenCalled();
    draft.values = { ...draft.values, endX: "1500", endY: "1000" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.to.toJson()).toEqual([1500, 1000]);
    expect(wall.width.toJson()).toBe(200);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("sets a fence's colour or inherits it from the plan defaults, showing where it comes from", () => {
    const plan = Plan.fromJson({
      colours: [{ id: "green", name: "Green", value: "2E5E4E" }],
      fences: [{ id: "f", start: [0, 0], end: [1000, 0] }],
    });
    const editor = new PlanEditor(plan, () => {});
    const target = { kind: "fence" as const, item: plan.fences[0] };
    const markup = () =>
      renderToStaticMarkup(createElement(PropertyWindow, { target, plan, editPlan: editor, onClose: () => {} }));
    expect(markup()).toContain("Brown (inherited)");
    expect(markup()).toContain("Green");

    const draft = createPropertyDraft(target);
    draft.values = { ...draft.values, colour: "green" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(plan.fences[0].toJson().colour).toBe("green");
    expect(markup()).toMatch(/aria-label="Reset [^"]* to Brown"/);

    expect(editor.updateFence(plan.fences[0], { colour: "missing" })).toMatchObject({ ok: false, field: "colour" });
    expect(editor.updateFence(plan.fences[0], { colour: null }).ok).toBe(true);
    expect(editor.updateDefaults(plan, { fence: { colour: "green" } }).ok).toBe(true);
    expect(plan.fences[0].colour(plan.defaultsScopes())).toBe("green");
    expect(markup()).toContain("Green (inherited)");
    expect(markup()).toContain("Plan defaults");
  });

  it("reports fence dimension errors under their fields and geometry errors at form level", () => {
    const { editor, notify } = setup();
    const added = editor.addFence([0, 0], [1000, 0]);
    if (!added.ok) throw new Error(added.error);
    notify.mockClear();
    const draft = createPropertyDraft({ kind: "fence", item: added.item });
    draft.values = { ...draft.values, width: "-1", endX: "500" };
    expect(applyPropertyDraft(draft, editor)).toEqual({
      width: "Fence width must be a positive, finite number of millimetres.",
    });
    draft.values = { ...draft.values, width: "75", height: "-1" };
    expect(applyPropertyDraft(draft, editor)).toEqual({
      height: "Fence height must be a positive, finite number of millimetres.",
    });
    draft.values = { ...draft.values, height: "", endX: "0" };
    expect(applyPropertyDraft(draft, editor)).toEqual({ form: "Start and end must define a finite, non-zero line." });
    expect(added.item.width.toJson()).toBe(50);
    expect(notify).not.toHaveBeenCalled();
  });

  it("edits wall virtual status atomically and preserves an untouched default", () => {
    const { plan, wall, editor, notify } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    expect(draft.values.virtual).toBe(false);
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.toJson()).not.toHaveProperty("virtual");
    expect(notify).not.toHaveBeenCalled();

    draft.values = { ...draft.values, virtual: true, width: "-1" };
    expect(applyPropertyDraft(draft, editor).width).toBeDefined();
    expect(wall.virtual).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();

    draft.values = { ...draft.values, width: "200" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.width.toJson()).toBe(200);
    expect(wall.virtual).toBe(true);
    expect(Plan.fromJson(plan.toJson()).buildings[0].levels[0].walls[0].virtual).toBe(true);
    expect(notify).toHaveBeenCalledOnce();

    const next = createPropertyDraft({ kind: "wall", item: wall });
    next.values = { ...next.values, virtual: false };
    expect(applyPropertyDraft(next, editor)).toEqual({});
    expect(wall.toJson()).not.toHaveProperty("virtual");
    expect(Plan.fromJson(plan.toJson()).buildings[0].levels[0].walls[0].virtual).toBeUndefined();
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("renders a checkbox reflecting wall virtual status", () => {
    const { wall, editor, plan } = setup();
    const render = () =>
      renderToStaticMarkup(
        createElement(PropertyWindow, {
          target: { kind: "wall", item: wall },
          plan,
          editPlan: editor,
          onClose: () => {},
        }),
      );
    expect(render()).toMatch(/<input id="property-virtual" type="checkbox" aria-describedby="[^"]*"\/>/);
    wall.virtual = true;
    expect(render()).toMatch(/<input id="property-virtual" type="checkbox" aria-describedby="[^"]*" checked=""\/>/);
  });

  it("edits attic status atomically and preserves an untouched default", () => {
    const { plan, level, wall, editor, notify } = setup();
    const draft = createPropertyDraft({ kind: "wall", item: wall });
    expect(draft.values.attic).toBe(false);
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.toJson()).not.toHaveProperty("attic");

    draft.values = { ...draft.values, attic: true, width: "-1" };
    expect(applyPropertyDraft(draft, editor).width).toBeDefined();
    expect(wall.attic).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();

    draft.values = { ...draft.values, width: "200" };
    expect(applyPropertyDraft(draft, editor)).toEqual({});
    expect(wall.attic).toBe(true);
    expect(Plan.fromJson(plan.toJson()).buildings[0].levels[0].walls[0].attic).toBe(true);
    expect(notify).toHaveBeenCalledOnce();

    const next = createPropertyDraft({ kind: "wall", item: wall });
    next.values = { ...next.values, attic: false };
    expect(applyPropertyDraft(next, editor)).toEqual({});
    expect(wall.toJson()).not.toHaveProperty("attic");
    expect(notify).toHaveBeenCalledTimes(2);
    level.walls.pop();
    next.values = { ...next.values, attic: false };
    expect(applyPropertyDraft(next, editor)).toEqual({ form: "This wall is no longer in the plan." });
  });

  it("renders a checkbox reflecting wall attic status", () => {
    const { wall, editor, plan } = setup();
    const render = () =>
      renderToStaticMarkup(
        createElement(PropertyWindow, {
          target: { kind: "wall", item: wall },
          plan,
          editPlan: editor,
          onClose: () => {},
        }),
      );
    expect(render()).toMatch(/<input id="property-attic" type="checkbox" aria-describedby="[^"]*"\/>/);
    wall.attic = true;
    expect(render()).toMatch(/<input id="property-attic" type="checkbox" aria-describedby="[^"]*" checked=""\/>/);
  });

  it("renders room properties with a name field but no wall selection", () => {
    const { level, editor, plan } = setup();
    const room = level.rooms[0];
    const markup = renderToStaticMarkup(
      createElement(PropertyWindow, {
        target: { kind: "room", item: room },
        plan,
        editPlan: editor,
        onClose: () => {},
      }),
    );
    expect(markup).toContain('id="property-name"');
    expect(markup).toContain('value="Room"');
    // The wall's flags aren't shown; the room's own Outdoors and Attic space flags are
    expect(markup).not.toContain("Virtual");
    expect(markup).not.toContain("Attic<");
    expect(markup).toContain("Outdoors");
    expect(markup).toContain("Attic space");
  });
});
