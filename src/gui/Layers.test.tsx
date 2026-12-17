import { defaultGhostLevel, type GhostLevel } from "./layerVisibility";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Layers } from "./Layers";
import { shownLayers } from "./layerVisibility";
import { defaultLayerVisibility } from "./settingsStorage";

describe("layers", () => {
  it("hide skirting with wall linings, and cornices with wall linings or ceilings, keeping their own settings", () => {
    const shown = (changes: Partial<typeof defaultLayerVisibility>) =>
      shownLayers({ ...defaultLayerVisibility, ...changes });
    expect(shown({})).toEqual(defaultLayerVisibility);
    expect(shown({ wallLinings: false })).toMatchObject({ wallLinings: false, skirting: false, cornices: false });
    expect(shown({ ceilings: false })).toMatchObject({ skirting: true, cornices: false });
    expect(shown({ skirting: false })).toMatchObject({ wallLinings: true, skirting: false, cornices: true });
  });

  it("grey out a layer hidden with others, saying which, and keep its own setting", () => {
    const markup = renderToStaticMarkup(
      <Layers
        visibility={{ ...defaultLayerVisibility, wallLinings: false, ceilings: false }}
        onChange={() => {}}
        ghost={defaultGhostLevel}
        onGhostChange={() => {}}
      />,
    );
    expect(markup).toContain(
      '<label class="is-hidden-with" title="Hidden with Wall linings"><input type="checkbox" disabled="" checked=""/><span>Skirting (3D)<span class="layer-note">Hidden with Wall linings</span>',
    );
    expect(markup).toContain('<input type="checkbox" disabled="" checked=""/><span>Cornices (3D)');
    expect(markup).toContain("Hidden with Wall linings and Ceilings");
    expect(markup).toContain('<label><input type="checkbox"/><span>Ceilings (3D)</span>');
  });

  it("offers a ghost level, with its opacity only while one is shown", () => {
    const markup = (ghost: GhostLevel) =>
      renderToStaticMarkup(
        <Layers visibility={defaultLayerVisibility} onChange={() => {}} ghost={ghost} onGhostChange={() => {}} />,
      );
    expect(markup(defaultGhostLevel)).toContain('<option value="below">Level below</option>');
    expect(markup(defaultGhostLevel)).toMatch(/Ghost opacity 35%<input[^>]*disabled=""/);
    expect(markup({ level: "below", opacity: 0.5 })).toMatch(/Ghost opacity 50%<input(?![^>]*disabled)/);
  });
});
