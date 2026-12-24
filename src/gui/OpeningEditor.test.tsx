// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Opening, OpeningItem } from "../model/Opening";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { OpeningEditor } from "./OpeningEditor";

const setup = () => {
  const plan = Plan.fromJson({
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
                    width: 2000,
                    height: 1000,
                    distanceAlongWall: 2000,
                    contents: [
                      { type: "Window", windowType: "awning", width: 700, sash: { widthBottom: 23 } },
                      { type: "Post", x: 700, width: 50 },
                      { type: "StandardDoor", x: 750, width: 750, hingeSide: "left", swingDirection: "out" },
                      { type: "Window", windowType: "awning", x: 1500, width: 500 },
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
  const notify = vi.fn();
  return { plan, opening, notify, editor: new PlanEditor(plan, notify) };
};

const render = async (opening: Opening, editor: PlanEditor, initialItem?: OpeningItem) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: () => {} });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: () => {} });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(<OpeningEditor opening={opening} initialItem={initialItem} editPlan={editor} onClose={() => {}} />),
  );
  const showSection = async (section: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(`[data-section="${section}"]`)!.click());
  return { host, root, showSection };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  document.body.replaceChildren();
});

describe("opening editor", () => {
  it("lists the opening's items with their sizes and opens on the opening", () => {
    const { opening, editor } = setup();
    const markup = renderToStaticMarkup(<OpeningEditor opening={opening} editPlan={editor} onClose={() => {}} />);
    expect(markup).toContain("Opening outline");
    expect(markup).toContain("opening-editor-item-opening");
    for (const name of ["Awning window", "Post", "Door"]) expect(markup).toContain(name);
    expect(markup).toContain("750 × 1000");
    expect(markup).toContain("Half-circle arch");
    expect(markup).toContain("bottom lining");
  });

  it("shows a window's type and lites first, and its inherited settings with their sources in sections", async () => {
    const { opening, editor } = setup();
    const { host, showSection, root } = await render(opening, editor, opening.contents[0]);
    expect(host.textContent).toContain("An opening sash hinged at the top.");
    expect(host.textContent).toContain("Lites across");
    expect(host.textContent).toContain("bottom rail of item 1");
    // A single lite has no glazing bars, so there is no section for them
    expect(host.textContent).not.toContain("Glazing bars");
    await showSection("sash");
    expect(host.querySelector<HTMLInputElement>("#opening-field-sash-widthBottom")!.value).toBe("23");
    expect(host.textContent).toContain("from Plan defaults");
    // The sash is drawn as plain rectangles, without mitre lines
    expect(host.querySelector('[data-settings="sash.widthBottom"]')).not.toBeNull();
    expect(host.querySelector('polygon[class^="face"]')).toBeNull();
    await act(async () => root.unmount());
  });

  it("selects several windows together and applies an edit to them all", async () => {
    const { opening, editor } = setup();
    const { host, showSection, root } = await render(opening, editor, opening.contents[0]);
    const button = (text: string) =>
      [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.includes(text))!;
    await act(async () => button("All windows (2)").click());
    expect(host.textContent).toContain("2 windows selected");
    await showSection("sash");
    expect(host.textContent).toContain("mixed: 23 on 1, 35 on 1");

    const setback = host.querySelector<HTMLInputElement>("#opening-field-sash-setback")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(setback, "12");
      setback.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.textContent).toContain("1 unapplied change");
    await act(async () => button("Apply").click());
    expect(opening.contents.map((item) => item.type === "Window" && item.sash?.setback?.toJson())).toEqual([
      12,
      false,
      false,
      12,
    ]);
    expect(host.textContent).toContain("● set here on 2 of 2");

    // Items of another kind can't join the selection
    const post = host.querySelector<SVGGElement>('[aria-label="2. Post"]')!;
    await act(async () => post.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    expect(host.textContent).toContain("Only items of one kind can be selected together.");
    expect(host.textContent).toContain("2 windows selected");

    // Clicking the only selected item again returns to the opening
    await act(async () => button("Just 1").click());
    const first = host.querySelector<SVGGElement>('[aria-label="1. Awning window"]')!;
    await act(async () => first.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(host.querySelector(".opening-editor-item-opening")!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[aria-label="1. Awning window"]')!.getAttribute("aria-pressed")).toBe("false");
    await act(async () => root.unmount());
  });

  it("hides and clears the opening's lining sizes when it has no lining, keeping its colours", async () => {
    const { opening, editor } = setup();
    opening.lining = { projectionA: 5, head: { thickness: 25, colour: "white" } };
    const { host, showSection, root } = await render(opening, editor);
    await showSection("lining");
    const field = (id: string) => host.querySelector(`#opening-field-${id.replaceAll(".", "-")}`);
    expect(field("openingLining.head.projectionA")).not.toBeNull();

    const noLining = [...host.querySelectorAll("label")]
      .find((label) => label.textContent?.startsWith("No lining"))!
      .querySelector("input")!;
    await act(async () => noLining.click());
    expect(noLining.checked).toBe(true);
    expect(field("openingLining.head.projectionA")).toBeNull();
    expect(field("openingLining.head.thickness")).toBeNull();
    // The bare sides are still finished in a colour
    expect(field("openingLining.colour")).not.toBeNull();
    expect(field("openingLining.head.colour")).not.toBeNull();

    const button = (text: string) =>
      [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.includes(text))!;
    await act(async () => button("Apply").click());
    expect(opening.toJson().lining).toEqual({ thickness: 0, head: { colour: "white" } });
    await act(async () => root.unmount());
  });
});
