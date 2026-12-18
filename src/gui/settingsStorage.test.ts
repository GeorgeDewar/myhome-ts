import { defaultGhostLevel, defaultIntegrityChecks } from "./layerVisibility";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultLayerVisibility, loadSettings, saveSettings } from "./settingsStorage";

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
      layerVisibility: { ...defaultLayerVisibility, fences: false, virtualWalls: true, compass: false },
      gridSpacing: 100 as const,
      ghostLevel: { level: "below" as const, opacity: 0.5 },
      integrityChecks: { unsupportedJoists: true },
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
    expect(loadSettings().layerVisibility).toEqual({ ...defaultLayerVisibility, skirting: false, cornices: false });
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
            layerVisibility: { ...oldLayers, fences: false, virtualWalls: true },
          }),
      },
    });
    expect(loadSettings()).toEqual({
      apiKey: "test-key",
      basemapEnabled: true,
      layerVisibility: { ...defaultLayerVisibility, fences: false, virtualWalls: true },
      gridSpacing: "auto",
      ghostLevel: defaultGhostLevel,
      integrityChecks: defaultIntegrityChecks,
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
    expect(loadSettings().layerVisibility).toEqual({ ...defaultLayerVisibility, compass: false, camera: true });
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
      layerVisibility: defaultLayerVisibility,
      gridSpacing: 1000,
      ghostLevel: defaultGhostLevel,
      integrityChecks: defaultIntegrityChecks,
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
      layerVisibility: defaultLayerVisibility,
      gridSpacing: "auto",
      ghostLevel: defaultGhostLevel,
      integrityChecks: defaultIntegrityChecks,
    });
    saveSettings(settings);
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
