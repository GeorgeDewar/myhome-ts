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
    // Opening at a window setting shows its section, with the diagrams beside it
    expect(host.querySelector('.settings-nav-item[aria-current="true"][data-section="sash"]')).not.toBeNull();
    expect(host.textContent).toContain("bottom rail");
    const depth = host.querySelector<HTMLInputElement>("#defaults-field-sash-depth")!;
    expect(depth.placeholder).toBe("45");
    expect(host.textContent).toContain("from Plan defaults");
    expect(host.textContent).toContain("1 window sets its own depth");
    await act(async () => button("show").click());
    await act(async () => button("Window in Lounge").click());
    expect(onOpenItem).toHaveBeenCalledWith(plan.buildings[0].levels[0].walls[0].openings[0], expect.anything());

    await setValue(depth, "50");
    expect(host.textContent).toContain("sash depth 50");
    await act(async () => button("Apply").click());
    expect(house.defaults).toEqual({ window: { sash: { depth: 50 } } });
    expect(notify).toHaveBeenCalledOnce();

    // Resetting removes the value, and the objects that held it
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Reset Sash depth to 45"]')!.click());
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
    expect(rows.closest(".setting-row")?.querySelector(".setting-unit")).toBeNull();
    await setValue(rows, "1.5");
    await act(async () => button("Apply").click());
    expect(host.textContent).toContain("Enter a whole number from 0");
    expect(plan.defaults?.wall).toBeUndefined();
    await setValue(rows, "0");
    await act(async () => button("Apply").click());
    expect(plan.defaults?.wall).toEqual({ timberFramed: { blockingRows: 0 } });
    expect(plan.buildings[0].levels[0].walls[0].blockingRows).toBe(0);
  });
});
