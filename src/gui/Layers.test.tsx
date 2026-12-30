// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Layers } from "./Layers";
import {
  defaultGhostLevel,
  defaultLayerSettings,
  defaultLayerVisibility,
  shownLayers,
  viewVisibility,
  type LayerSettings,
  type LayerVisibility,
  type ViewKind,
} from "./layerVisibility";

describe("layers", () => {
  it("hide skirting with wall linings, and cornices with wall linings or ceilings, keeping their own settings", () => {
    const shown = (changes: Partial<LayerVisibility>) => shownLayers({ ...defaultLayerVisibility, ...changes });
    expect(shown({})).toEqual(defaultLayerVisibility);
    expect(shown({ wallLinings: false })).toMatchObject({ wallLinings: false, skirting: false, cornices: false });
    expect(shown({ ceilings: false })).toMatchObject({ skirting: true, cornices: false });
    expect(shown({ skirting: false })).toMatchObject({ wallLinings: true, skirting: false, cornices: true });
  });

  it("hide floor coverings with the decking in 3D, but not in 2D, which has no decking layer", () => {
    expect(shownLayers(viewVisibility("3d", { floorStructures: false }))).toMatchObject({ floorCoverings: false });
    expect(shownLayers(viewVisibility("2d", { floorCoverings: true }))).toMatchObject({ floorCoverings: true });
  });
});

describe("the Layers panel", () => {
  let host: HTMLElement;
  let root: Root;
  let settings: LayerSettings;
  let show: (view: ViewKind) => void;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    const Harness = () => {
      const [view, setView] = useState<ViewKind>("2d");
      const [layers, setLayers] = useState(defaultLayerSettings);
      const [ghost, setGhost] = useState(defaultGhostLevel);
      useEffect(() => {
        settings = layers;
        show = setView;
      }, [layers]);
      return (
        <Layers
          view={view}
          layers={layers[view]}
          onChange={(changed) => setLayers((current) => ({ ...current, [view]: changed }))}
          ghost={ghost}
          onGhostChange={setGhost}
        />
      );
    };
    act(() => root.render(<Harness />));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const layer = (label: string) =>
    [...host.querySelectorAll<HTMLLabelElement>(".layer-list label")].find((row) => row.textContent.startsWith(label));
  const checkbox = (label: string) => layer(label)!.querySelector("input")!;
  const group = (name: string) => host.querySelector<HTMLInputElement>(`input[aria-label="Show ${name}"]`)!;
  const click = (element: HTMLElement) => act(() => element.click());
  const press = (element: Element, key: string) =>
    act(() => {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
  const trigger = () => host.querySelector<HTMLElement>(".layer-preset-trigger")!;
  const choose = (label: string) => {
    press(trigger(), "Enter");
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (candidate) => candidate.textContent === label && candidate !== trigger(),
    );
    if (!item) throw new Error(`No menu item ${label}`);
    click(item);
  };

  it("lists only the view's layers, each view with its own setting", () => {
    expect(layer("Joists")).toBeDefined();
    expect(layer("Ceilings")).toBeUndefined();
    click(checkbox("Wall linings"));
    act(() => show("3d"));
    expect(layer("Joists")).toBeUndefined();
    expect(checkbox("Wall linings").checked).toBe(true);
    expect(host.textContent).not.toContain("Ghost level");
  });

  it("greys out a layer hidden with others, saying which, and keeps its own setting", () => {
    act(() => show("3d"));
    click(checkbox("Wall linings"));
    click(checkbox("Ceilings"));
    expect(layer("Skirting")!.textContent).toContain("Hidden with Wall linings");
    expect(layer("Cornices")!.textContent).toContain("Hidden with Wall linings and Ceilings");
    expect(checkbox("Skirting").disabled).toBe(true);
    expect(checkbox("Skirting").checked).toBe(true);
  });

  it("hides a group and brings back the layers that were on, even after seeing the other view", () => {
    act(() => show("3d"));
    click(checkbox("Skirting"));
    expect(group("finishes").indeterminate).toBe(true);
    click(group("finishes"));
    expect(settings["3d"].visibility).toMatchObject({ wallLinings: false, ceilings: false, roofs: true });
    act(() => show("2d"));
    // Floor coverings are off by default there
    expect(group("finishes").indeterminate).toBe(true);
    act(() => show("3d"));
    click(group("finishes"));
    expect(settings["3d"].visibility).toEqual(viewVisibility("3d", { skirting: false }));
  });

  it("saves, recalls, updates and deletes a preset of the view's layers", () => {
    vi.spyOn(window, "prompt").mockReturnValue("No walls");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    click(checkbox("Walls"));
    expect(trigger().textContent).toBe("Default(changed)");
    choose("Save as new preset…");
    expect(trigger().textContent).toBe("No walls");
    choose("Default");
    expect(checkbox("Walls").checked).toBe(true);
    choose("No walls");
    expect(checkbox("Walls").checked).toBe(false);
    click(checkbox("Fences"));
    choose("Update “No walls”");
    expect(settings["2d"].presets).toEqual([
      { name: "No walls", visibility: viewVisibility("2d", { normalWalls: false, fences: false }) },
    ]);
    expect(settings["3d"].presets).toEqual([]);
    choose("Delete “No walls”…");
    expect(settings["2d"]).toMatchObject({ presets: [], preset: undefined });
    expect(checkbox("Walls").checked).toBe(false);
  });

  it("offers a ghost level, with its opacity only while one is shown", () => {
    expect(host.textContent).not.toContain("Ghost opacity");
    const select = host.querySelector("select")!;
    act(() => {
      select.value = "below";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.textContent).toContain("Ghost opacity 35%");
  });
});
