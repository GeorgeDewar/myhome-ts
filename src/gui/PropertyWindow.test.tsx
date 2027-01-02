// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { placeRoofEdgeWalls, roofEdgeWall } from "../model/RoofEdgeWall";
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
  const onClose = vi.fn();
  await act(async () =>
    root.render(
      <PropertyWindow
        target={target}
        plan={plan}
        editPlan={editor}
        onClose={onClose}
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
  const sectionItems = () => [...host.querySelectorAll<HTMLButtonElement>(".settings-nav-item")];
  const nameOf = (item: Element) => item.querySelector(".settings-nav-name")!.textContent;
  const sections = () => sectionItems().map(nameOf);
  const showSection = async (name: string) =>
    act(async () =>
      sectionItems()
        .find((item) => nameOf(item) === name)!
        .click(),
    );
  return { host, button, setValue, sections, showSection, onOpenDefaults, onClose };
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
    const { host, button, setValue, sections, showSection, onOpenDefaults } = await render(plan, editor, {
      kind: "room",
      item: room,
    });
    // Walls, ceiling, floor, trim and lights, but not cladding, which only outdoor rooms have
    expect(sections()).toEqual(["Details", "Walls", "Ceiling", "Floor", "Trim", "Lights"]);
    await showSection("Lights");
    const lumens = host.querySelector<HTMLInputElement>("#property-setting-light-lumens")!;
    expect(lumens.placeholder).toBe("900");
    await act(async () => button("Ground defaults")!.click());
    expect(onOpenDefaults).toHaveBeenCalledWith(level, "light.lumens");

    await showSection("Floor");
    await setValue(host.querySelector<HTMLInputElement>("#property-setting-floor-offset")!, "150");
    await showSection("Ceiling");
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
    const { host, button, setValue, showSection } = await render(plan, editor, { kind: "room", item: room });
    await showSection("Trim");
    // With a wall lining but no ceiling lining, there is skirting but no cornice, and applying removes the cornice
    expect(host.querySelector("#property-setting-interiorTrim-skirting-type")).not.toBeNull();
    expect(host.querySelector("#property-setting-interiorTrim-cornice-type")).toBeNull();
    expect(host.textContent).toContain(
      "This room has no ceiling lining, so it has no cornice. Applying removes the settings it has for them.",
    );

    // A ceiling lining brings the cornice back, as it was
    const ceiling = () => host.querySelector<HTMLSelectElement>("#property-setting-ceiling-lining-type")!;
    await showSection("Ceiling");
    await setValue(ceiling(), "plasterboard");
    await showSection("Trim");
    expect(host.querySelector<HTMLInputElement>("#property-setting-interiorTrim-cornice-height")!.value).toBe("70");
    await showSection("Ceiling");
    await setValue(ceiling(), "");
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
    expect(sections()).toEqual(["Details", "Shape", "Roofing and trim", "Framing"]);
    const gutter = () => host.querySelector<HTMLSelectElement>("#property-setting-roof-gutter-type")!;
    expect(document.activeElement).toBe(gutter());
    // Only the settings of the roofing it has, and once it has polycarbonate, those of polycarbonate
    expect(host.querySelector("#property-setting-roof-roofing-profiledMetal-pitch")).not.toBeNull();
    expect(host.querySelector("#property-setting-roof-roofing-polycarbonate-thickness")).toBeNull();
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-roof-roofing-type")!, "polycarbonate");
    expect(host.querySelector("#property-setting-roof-roofing-profiledMetal-pitch")).toBeNull();
    expect(host.querySelector("#property-setting-roof-roofing-polycarbonate-thickness")).not.toBeNull();
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-roof-roofing-type")!, "");
    await setValue(gutter(), "box");
    await act(async () => button("Apply")!.click());
    expect(roof.defaults).toEqual({ roof: { gutter: { type: "box" } } });
  });

  it("raises or lowers a roof's soffit and eaves together, though each fits only the other's new height", async () => {
    const { plan, editor } = setup();
    const roof = plan.buildings[0].roofs[0];
    const { host, button, setValue, showSection } = await render(plan, editor, { kind: "roof", item: roof });
    const setHeights = async (soffit: string, eaves: string) => {
      await showSection("Shape");
      await setValue(host.querySelector<HTMLInputElement>("#property-eavesHeight")!, eaves);
      await showSection("Roofing and trim");
      await setValue(host.querySelector<HTMLInputElement>("#property-setting-roof-soffit-height")!, soffit);
      await act(async () => button("Apply")!.click());
      expect(roof.soffit()?.height?.toJson()).toBe(Number(soffit));
      expect(roof.eavesHeight?.toJson()).toBe(Number(eaves));
    };
    await setHeights("2100", "2290");
    await setHeights("2300", "2490");
    await setHeights("2000", "2190");
  });

  it("shows the height a roof's soffit is placed at while none is set, following the eaves height typed", async () => {
    const { plan, editor } = setup();
    const roof = plan.buildings[0].roofs[0];
    const { host, setValue, showSection } = await render(plan, editor, { kind: "roof", item: roof });
    const placeholder = async () => {
      await showSection("Roofing and trim");
      return host.querySelector<HTMLInputElement>("#property-setting-roof-soffit-height")!.placeholder;
    };
    expect(await placeholder()).toBe(String(roof.soffitHeight!.toJson()));
    await showSection("Shape");
    await setValue(host.querySelector<HTMLInputElement>("#property-eavesHeight")!, "2300");
    expect(await placeholder()).toBe("2120");
  });

  it("shows a roof's eaves brought down for its soffit to fit under trusses, and why, as they are chosen", async () => {
    const { plan, editor } = setup();
    const roof = plan.buildings[0].roofs[0];
    const { host, button, setValue, showSection } = await render(plan, editor, { kind: "roof", item: roof });
    const chords = roof.level.framingHeight.toJson();
    await showSection("Framing");
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-roof-framing-type")!, "trusses");
    await showSection("Roofing and trim");
    await setValue(host.querySelector<HTMLInputElement>("#property-setting-roof-fascia-depth")!, "10");
    await setValue(host.querySelector<HTMLInputElement>("#property-setting-roof-soffit-lip")!, "15");
    expect(host.querySelector<HTMLInputElement>("#property-setting-roof-soffit-height")!.placeholder).toBe(
      String(chords - 6),
    );
    await showSection("Shape");
    const highest = chords - 6 - 15 + 10;
    expect(host.querySelector<HTMLInputElement>("#property-eavesHeight")!.placeholder).toBe(String(highest));
    expect(host.textContent).toContain("Blank is the highest that fits the soffit under the trusses.");
    await act(async () => button("Apply")!.click());
    expect(roof.eavesHeight).toBeUndefined();
    expect(roof.effectiveEavesHeight.toJson()).toBe(highest);
  });

  it("draws a section through a roof's eaves that follows the edits and leads to their settings", async () => {
    vi.useFakeTimers();
    const { plan, editor } = setup();
    const roof = plan.buildings[0].roofs[0];
    const { host, setValue, showSection } = await render(plan, editor, { kind: "roof", item: roof });
    const diagram = () => host.querySelector(".property-roof-diagram")!;
    const eaves = host.querySelector<HTMLInputElement>("#property-eavesHeight")!;
    await setValue(eaves, "2300");
    expect(diagram().textContent).toContain("2300 eaves − 200 fascia + 20 lip = 2120 soffit");
    expect(diagram().querySelector(".is-wrong")).toBeNull();
    // Too high for trusses' chords, on the plates
    const highest = roof.level.framingHeight.toJson() - 6;
    await showSection("Framing");
    await setValue(host.querySelector<HTMLSelectElement>("#property-setting-roof-framing-type")!, "trusses");
    await showSection("Shape");
    await setValue(host.querySelector<HTMLInputElement>("#property-eavesHeight")!, String(highest + 200));
    expect(diagram().querySelector(".roof-section-soffit.is-wrong")).not.toBeNull();
    expect(diagram().textContent).toContain(`= ${highest} highest soffit`);
    // Clicking the soffit shows and focuses its height, which highlights it
    await act(async () => {
      diagram()
        .querySelector(".roof-section-soffit")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => vi.runAllTimers());
    expect(document.activeElement?.id).toBe("property-setting-roof-soffit-height");
    expect(diagram().querySelector(".roof-section-soffit")!.classList).toContain("is-highlighted");
    vi.useRealTimers();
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

  it("asks before losing unapplied changes, whether closed with its button or Escape", async () => {
    const { plan, editor } = setup();
    const room = plan.buildings[0].levels[0].rooms[0];
    const { host, setValue, onClose } = await render(plan, editor, { kind: "room", item: room });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const name = host.querySelector<HTMLInputElement>("#property-name")!;
    const escape = () =>
      act(async () => name.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await setValue(name, "Living room");
    expect(host.textContent).toContain("1 unapplied change");
    await escape();
    expect(confirm).toHaveBeenCalledWith("Discard unapplied changes to Lounge?");
    expect(onClose).not.toHaveBeenCalled();

    // Nothing to ask about once it is put back
    confirm.mockClear();
    await setValue(name, "Lounge");
    await escape();
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows what an edge of a roof is, with nothing to edit", async () => {
    const { plan, editor } = setup();
    const roof = plan.buildings[0].roofs[0];
    const edge = roofEdgeWall(roof, roof.edges[0]);
    placeRoofEdgeWalls([edge]);
    const { host } = await render(plan, editor, { kind: "roofEdge", item: edge });
    const details = Object.fromEntries(
      [...host.querySelectorAll("dl > div")].map((row) => [...row.children].map(({ textContent }) => textContent)),
    );
    expect(details).toMatchObject({ Type: "Sloped", "Wall below": "A", ID: "roof.a" });
    expect(host.querySelectorAll("input, select")).toHaveLength(0);
  });
});
