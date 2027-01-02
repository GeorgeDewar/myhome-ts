import {
  defaultGhostLevel,
  defaultIntegrityChecks,
  defaultLayerSettings,
  defaultLayerVisibility,
  viewVisibility,
  type LayerVisibility,
} from "./layerVisibility";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSettings, saveSettings } from "./settingsStorage";

/** The settings of both views from layers saved before each view had its own. */
const inBothViews = (changes: Partial<LayerVisibility>) => ({
  "2d": { visibility: viewVisibility("2d", changes), presets: [], collapsedGroups: [] },
  "3d": { visibility: viewVisibility("3d", changes), presets: [], collapsedGroups: [] },
});

describe("local settings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("restores the applied API key and visibility choices", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });
    const settings = {
      apiKey: "test-key",
      basemapEnabled: true,
      layers: {
        "2d": {
          visibility: viewVisibility("2d", { fences: false, virtualWalls: true, wallLinings: false }),
          presets: [],
          collapsedGroups: ["Annotations" as const],
        },
        "3d": {
          visibility: viewVisibility("3d", { roofs: false }),
          preset: "Framing",
          presets: [{ name: "Framing", visibility: viewVisibility("3d", { wallLinings: false, ceilings: false }) }],
          collapsedGroups: [],
        },
      },
      gridSpacing: 100 as const,
      ghostLevel: { level: "below" as const, opacity: 0.5 },
      integrityChecks: { unsupportedJoists: true },
      snapLines: false,
      measurementMethod: "laser" as const,
      suggestions: false,
      suggestionType: "openings" as const,
    };
    saveSettings(settings);
    expect(loadSettings()).toEqual(settings);
    saveSettings({ ...settings, apiKey: "" });
    expect(loadSettings().apiKey).toBe("");
  });

  it("gives skirting and cornices the setting of the layer they were split from", () => {
    const { skirting: _skirting, cornices: _cornices, ...others } = defaultLayerVisibility;
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () =>
          JSON.stringify({ apiKey: "", basemapEnabled: false, layerVisibility: { ...others, trim: false } }),
      },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(loadSettings().layers).toEqual(inBothViews({ ...others, skirting: false, cornices: false }));
    expect(error).not.toHaveBeenCalled();
  });

  it("preserves existing visibility choices when saved settings predate the compass layer", () => {
    const { compass: _compass, ...oldLayers } = defaultLayerVisibility;
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            apiKey: "test-key",
            basemapEnabled: true,
            layerVisibility: { ...oldLayers, fences: false, virtualWalls: true, roofs: false },
          }),
      },
    });
    expect(loadSettings()).toEqual({
      apiKey: "test-key",
      basemapEnabled: true,
      layers: inBothViews({ ...oldLayers, fences: false, virtualWalls: true, roofs: false }),
      gridSpacing: "auto",
      ghostLevel: defaultGhostLevel,
      integrityChecks: defaultIntegrityChecks,
      snapLines: true,
      measurementMethod: "tape",
      suggestions: true,
      suggestionType: "everything",
    });
  });

  it("shows the camera layer when saved settings predate it", () => {
    const { camera: _camera, ...oldLayers } = defaultLayerVisibility;
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () =>
          JSON.stringify({ apiKey: "", basemapEnabled: false, layerVisibility: { ...oldLayers, compass: false } }),
      },
    });
    expect(loadSettings().layers).toEqual(inBothViews({ ...oldLayers, compass: false, camera: true }));
  });

  it("keeps valid settings when another stored setting is invalid", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            apiKey: "test-key",
            basemapEnabled: true,
            layerVisibility: { fences: "no" },
            gridSpacing: 1000,
            ghostLevel: { level: "sideways", opacity: 0.5 },
          }),
      },
    });
    expect(loadSettings()).toEqual({
      apiKey: "test-key",
      basemapEnabled: true,
      layers: defaultLayerSettings(),
      gridSpacing: 1000,
      ghostLevel: defaultGhostLevel,
      integrityChecks: defaultIntegrityChecks,
      snapLines: true,
      measurementMethod: "tape",
      suggestions: true,
      suggestionType: "everything",
    });
    expect(console.error).toHaveBeenCalled();
  });

  it("reports storage failures and keeps defaults on read failure", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("unavailable");
        },
        setItem: () => {
          throw new Error("unavailable");
        },
      },
    });
    const settings = loadSettings();
    expect(settings).toEqual({
      apiKey: "",
      basemapEnabled: false,
      layers: defaultLayerSettings(),
      gridSpacing: "auto",
      ghostLevel: defaultGhostLevel,
      integrityChecks: defaultIntegrityChecks,
      snapLines: true,
      measurementMethod: "tape",
      suggestions: true,
      suggestionType: "everything",
    });
    saveSettings(settings);
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
