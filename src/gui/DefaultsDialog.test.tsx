// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { DefaultsDialog, type DefaultsRequest } from "./DefaultsDialog";

const setup = () => {
  const plan = Plan.fromJson({
    colours: [{ id: "white", name: "White", value: "FFFFFF" }],
    defaults: { window: { sash: { depth: 45 } } },
    buildings: [
      {
        name: "House",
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
                    width: 1000,
                    height: 1000,
                    distanceAlongWall: 2000,
                    contents: [{ type: "Window", windowType: "awning", sash: { depth: 40 } }],
                  },
                ],
              },
              { id: "b", start: [4000, 0], end: [0, 3000] },
              { id: "c", start: [0, 3000], end: [0, 0] },
            ],
            rooms: [{ name: "Lounge", walls: [{ ref: "wall" }, { ref: "b" }, { ref: "c" }] }],
          },
        ],
      },
    ],
  });
  const notify = vi.fn();
  return { plan, notify, editor: new PlanEditor(plan, notify) };
};

const render = async (plan: Plan, editor: PlanEditor, request: DefaultsRequest) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: () => {} });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: () => {} });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onOpenItem = vi.fn();
  await act(async () =>
    root.render(
      <DefaultsDialog
        plan={plan}
        editor={editor}
        request={request}
        onClose={() => {}}
        onManageColours={() => {}}
        onOpenItem={onOpenItem}
      />,
    ),
  );
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === text)!;
  const setValue = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    });
  };
  return { host, button, setValue, onOpenItem };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  document.body.replaceChildren();
});

describe("defaults dialog", () => {
  it("edits a building's window defaults, showing what it inherits and which windows set their own", async () => {
    const { plan, editor, notify } = setup();
    const house = plan.buildings[0];
    const { host, button, setValue, onOpenItem } = await render(plan, editor, { owner: house, field: "sash.depth" });
    expect(host.querySelector("#defaults-dialog-title")?.textContent).toBe("House defaults");
    // Opening at a window setting shows the windows page, with the preview window's section
    expect(host.textContent).toContain("bottom rail of opening");
    const depth = host.querySelector<HTMLInputElement>("#defaults-field-sash-depth")!;
    expect(depth.placeholder).toBe("45");
    expect(host.textContent).toContain("from Plan defaults");
    expect(host.textContent).toContain("1 window sets its own depth");
    await act(async () => button("show").click());
    await act(async () => button("opening").click());
    expect(onOpenItem).toHaveBeenCalledWith(plan.buildings[0].levels[0].walls[0].openings[0], expect.anything());

    await setValue(depth, "50");
    expect(host.textContent).toContain("sash depth 50");
    await act(async () => button("Apply").click());
    expect(house.defaults).toEqual({ window: { sash: { depth: 50 } } });
    expect(notify).toHaveBeenCalledOnce();

    // Resetting removes the value, and the objects that held it
    await act(async () => button("Reset to 45").click());
    await act(async () => button("Apply").click());
    expect(house.defaults).toBeUndefined();
  });

  it("takes whole numbers from 0 for rows of blocking", async () => {
    const { plan, editor } = setup();
    const { host, button, setValue } = await render(plan, editor, {
      owner: plan,
      field: "wall.timberFramed.blockingRows",
    });
    const rows = host.querySelector<HTMLInputElement>("#defaults-field-wall-timberFramed-blockingRows")!;
    expect(rows.placeholder).toBe("3");
    expect(rows.closest(".opening-editor-setting")?.querySelector(".opening-editor-unit")).toBeNull();
    await setValue(rows, "1.5");
    await act(async () => button("Apply").click());
    expect(host.textContent).toContain("Enter a whole number from 0");
    expect(plan.defaults?.wall).toBeUndefined();
    await setValue(rows, "0");
    await act(async () => button("Apply").click());
    expect(plan.defaults?.wall).toEqual({ timberFramed: { blockingRows: 0 } });
    expect(plan.buildings[0].levels[0].walls[0].blockingRows).toBe(0);
  });

  it("offers a room only the settings a room can set", async () => {
    const { plan, editor } = setup();
    const room = plan.buildings[0].levels[0].rooms[0];
    const { host, button, setValue } = await render(plan, editor, { owner: room });
    expect(host.querySelector("#defaults-dialog-title")?.textContent).toBe("Lounge defaults");
    expect(button("Windows and linings").disabled).toBe(true);
    expect([...host.querySelectorAll(".opening-editor-setting label")].map((label) => label.textContent)).toEqual([
      "Interior wall",
      "Ceiling",
      "Interior trim",
      "Type",
      "Plasterboard thickness mm",
      "Plasterboard colourSeen where the plasterboard isn't painted.",
      "Ceiling height mmFrom the structural floor surface, before any floor covering, to the ceiling surface.",
      "Lining",
      "Plasterboard thickness mm",
      "Plasterboard colourSeen where the plasterboard isn't painted.",
      "Lowered by mmHow far this room's floor is below the level's, as for a garage. Heights in the room are still measured from the level's floor.",
      "TypeWhat holds up the floor, below its surface, down to the ceiling of the level below or the ground.",
      "Depth mm",
      "Width mm",
      "Centre spacing mmFrom one joist's centre to the next.",
      "Direction °Degrees anticlockwise from the plan's x axis, which points right.",
      "Colour",
      "TypeOn the joists; its top is the floor surface. None leaves the joists bare, as in an attic.",
      "Particleboard thickness mm",
      "Particleboard colour",
      "Plywood thickness mm",
      "Plywood colour",
      "Thickness mmDown from the floor surface.",
      "Colour",
      "Footing width mmInwards from the slab's edge, under walls with no floor beyond them.",
      "Footing depth mmDown from the floor surface. A footing needs a width and a depth more than the slab's thickness.",
      "Brightness lmHow much light each light gives out.",
      "Colour temperature KFrom warm (low) to cool (high): 2700 K is warm white, 4000 K cool white.",
      "Default lightingLights an indoor room that has no lights of its own as if it had one, for about 150 lux.",
    ]);
    // Without linings, the room has no skirting or cornice
    expect(host.textContent).toContain("This room has no wall lining, so it has no skirting or cornice.");
    await setValue(host.querySelector<HTMLSelectElement>("#defaults-field-ceiling-colour")!, "white");
    await act(async () => button("Apply").click());
    expect(room.defaults).toEqual({ ceiling: { colour: "white" } });
  });

  it("hides a room's skirting and cornice without the linings they need, removing what it sets for them", async () => {
    const { plan, editor } = setup();
    const room = plan.buildings[0].levels[0].rooms[0];
    room.defaults = {
      interiorWall: { lining: { type: "plasterboard" } },
      interiorTrim: { skirting: { type: "bevelled" }, cornice: { type: "bevelled", height: 70 } },
    };
    const { host, button, setValue } = await render(plan, editor, { owner: room });
    // With a wall lining but no ceiling lining, there is skirting but no cornice, and applying removes the cornice
    expect(host.querySelector("#defaults-field-interiorTrim-skirting-type")).not.toBeNull();
    expect(host.querySelector("#defaults-field-interiorTrim-cornice-type")).toBeNull();
    expect(host.textContent).toContain(
      "This room has no ceiling lining, so it has no cornice. Applying removes the settings it has for them.",
    );
    expect(button("Apply").disabled).toBe(false);

    // A ceiling lining brings the cornice back, as it was
    const ceiling = host.querySelector<HTMLSelectElement>("#defaults-field-ceiling-lining-type")!;
    await setValue(ceiling, "plasterboard");
    expect(host.querySelector<HTMLInputElement>("#defaults-field-interiorTrim-cornice-height")!.value).toBe("70");
    await setValue(ceiling, "");
    await act(async () => button("Apply").click());
    expect(room.defaults).toEqual({
      interiorWall: { lining: { type: "plasterboard" } },
      interiorTrim: { skirting: { type: "bevelled" } },
    });
    expect(button("Apply").disabled).toBe(true);
  });
});
