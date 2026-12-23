// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { PropertyWindow } from "./PropertyWindow";
import type { PropertyTarget } from "./propertyDraft";

const setup = () => {
  const plan = Plan.fromJson({
    colours: [{ id: "white", name: "White", value: "FFFFFF" }],
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            defaults: { light: { lumens: 900 } },
            walls: [
              { id: "a", start: [0, 0], end: [4000, 0] },
              { id: "b", start: [4000, 0], end: [4000, 3000] },
              { id: "c", start: [4000, 3000], end: [0, 3000] },
              { id: "d", start: [0, 3000], end: [0, 0] },
            ],
            rooms: [{ name: "Lounge", walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }, { ref: "d" }] }],
          },
        ],
        roofs: [
          { id: "roof", name: "Main roof", level: 0, edges: [{ ref: "a" }, { ref: "b" }, { ref: "c" }, { ref: "d" }] },
        ],
      },
    ],
  });
  const notify = vi.fn();
  return { plan, notify, editor: new PlanEditor(plan, notify) };
};

const render = async (plan: Plan, editor: PlanEditor, target: PropertyTarget, initialField?: string) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onOpenDefaults = vi.fn();
  await act(async () =>
    root.render(
      <PropertyWindow
        target={target}
        plan={plan}
        editPlan={editor}
        onClose={() => {}}
        onOpenDefaults={onOpenDefaults}
        initialField={initialField}
      />,
    ),
  );
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === text);
  const setValue = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    });
  };
  const sections = () => [...host.querySelectorAll(".opening-editor-settings-name")].map((name) => name.textContent);
  return { host, button, setValue, sections, onOpenDefaults };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("property window", () => {
  it("holds a room's own settings, inheriting from its level's defaults", async () => {
    const { plan, editor } = setup();
    const level = plan.buildings[0].levels[0];
    const room = level.rooms[0];
    const { host, button, setValue, sections, onOpenDefaults } = await render(plan, editor, {
      kind: "room",
      item: room,
    });
    // Walls, ceiling, floor, trim and lights, but not cladding, which only outdoor rooms have
    expect(sections()).toEqual(["Walls", "Ceiling", "Floor", "Trim", "Lights"]);
    const lumens = host.querySelector<HTMLInputElement>("#property-setting-light-lumens")!;
    expect(lumens.placeholder).toBe("900");
    await act(async () => button("Ground defaults")!.click());
    expect(onOpenDefaults).toHaveBeenCalledWith(level, "light.lumens");

    await setValue(host.querySelector<HTMLInputElement>("#property-setting-floor-offset")!, "150");
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-ceiling-colour")!, "white");
    await act(async () => button("Apply")!.click());
    expect(room.defaults).toEqual({ floor: { offset: 150 }, ceiling: { colour: "white" } });
    expect(room.floorOffset.toJson()).toBe(150);
  });

  it("gives an outdoor room its cladding", async () => {
    const { plan, editor } = setup();
    const room = plan.buildings[0].levels[0].rooms[0];
    room.outdoor = true;
    const { sections } = await render(plan, editor, { kind: "room", item: room });
    expect(sections()).toContain("Cladding");
  });

  it("hides a room's skirting and cornice without the linings they need, removing what it sets for them", async () => {
    const { plan, editor } = setup();
    const room = plan.buildings[0].levels[0].rooms[0];
    room.defaults = {
      interiorWall: { lining: { type: "plasterboard" } },
      interiorTrim: { skirting: { type: "bevelled" }, cornice: { type: "bevelled", height: 70 } },
    };
    const { host, button, setValue } = await render(plan, editor, { kind: "room", item: room });
    // With a wall lining but no ceiling lining, there is skirting but no cornice, and applying removes the cornice
    expect(host.querySelector("#property-setting-interiorTrim-skirting-type")).not.toBeNull();
    expect(host.querySelector("#property-setting-interiorTrim-cornice-type")).toBeNull();
    expect(host.textContent).toContain(
      "This room has no ceiling lining, so it has no cornice. Applying removes the settings it has for them.",
    );

    // A ceiling lining brings the cornice back, as it was
    const ceiling = host.querySelector<HTMLSelectElement>("#property-setting-ceiling-lining-type")!;
    await setValue(ceiling, "plasterboard");
    expect(host.querySelector<HTMLInputElement>("#property-setting-interiorTrim-cornice-height")!.value).toBe("70");
    await setValue(ceiling, "");
    await act(async () => button("Apply")!.click());
    expect(room.defaults).toEqual({
      interiorWall: { lining: { type: "plasterboard" } },
      interiorTrim: { skirting: { type: "bevelled" } },
    });
  });

  it("holds a roof's roofing, fascia, soffits and gutters, opening at the setting asked for", async () => {
    const { plan, editor } = setup();
    const roof = plan.buildings[0].roofs[0];
    const { host, button, setValue, sections } = await render(
      plan,
      editor,
      { kind: "roof", item: roof },
      "roof.gutter.type",
    );
    expect(sections()).toEqual(["Shape", "Roofing", "Fascia and soffits", "Gutters"]);
    expect(button("Defaults…")).toBeUndefined();
    const gutter = host.querySelector<HTMLSelectElement>("#property-setting-roof-gutter-type")!;
    expect(gutter.closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(gutter);
    // Only the settings of the roofing it has, and once it has polycarbonate, those of polycarbonate
    expect(host.querySelector("#property-setting-roof-roofing-profiledMetal-pitch")).not.toBeNull();
    expect(host.querySelector("#property-setting-roof-roofing-polycarbonate-thickness")).toBeNull();
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-roof-roofing-type")!, "polycarbonate");
    expect(host.querySelector("#property-setting-roof-roofing-profiledMetal-pitch")).toBeNull();
    expect(host.querySelector("#property-setting-roof-roofing-polycarbonate-thickness")).not.toBeNull();
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-roof-roofing-type")!, "");
    await setValue(gutter, "box");
    await act(async () => button("Apply")!.click());
    expect(roof.defaults).toEqual({ roof: { gutter: { type: "box" } } });
  });

  it("renames a level and sets its total height", async () => {
    const { plan, editor, notify } = setup();
    const level = plan.buildings[0].levels[0];
    const { host, button, setValue } = await render(plan, editor, { kind: "level", item: level });
    const [name, height] = host.querySelectorAll<HTMLInputElement>(".property-window-body input");
    expect(height.placeholder).toBe("2400");
    await setValue(name, "Ground floor");
    await setValue(height, "2700");
    await act(async () => button("Apply")!.click());
    expect(level.name).toBe("Ground floor");
    expect(level.totalHeight?.toJson()).toBe(2700);
    expect(notify).toHaveBeenCalledOnce();

    await setValue(height, "-1");
    await act(async () => button("Apply")!.click());
    expect(host.textContent).toContain("Total height");
    expect(level.totalHeight?.toJson()).toBe(2700);
  });
});
