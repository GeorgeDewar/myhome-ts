import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialLightingSettings, type LightingSettings } from "./lightingSettings";
import { loadLightingSettings, saveLightingSettings } from "./lightingStorage";

describe("saved lighting settings", () => {
  const values = new Map<string, string>();

  beforeEach(() => {
    values.clear();
    vi.useFakeTimers({ now: new Date(2026, 5, 10, 9) });
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("remembers every setting", () => {
    const settings: LightingSettings = {
      mode: "simple",
      date: new Date(2026, 11, 21, 18, 35),
      lightsOn: true,
      autoExposure: false,
      exposureStops: -1.5,
      adaptSeconds: 5,
      manualStops: 3.2,
      sun: false,
      sky: false,
      bounce: false,
      bounceStrength: 0.8,
      lampCoolerMireds: 60,
    };
    saveLightingSettings(settings, "2026-06-10");
    expect(loadLightingSettings()).toEqual(settings);
  });

  it("remembers the time but follows the current day, unless another was chosen", () => {
    saveLightingSettings({ ...initialLightingSettings(), date: new Date(2026, 5, 10, 18, 35) }, "2026-06-10");
    vi.setSystemTime(new Date(2026, 5, 12, 9));
    expect(loadLightingSettings().date).toEqual(new Date(2026, 5, 12, 18, 35));
  });

  it("uses the usual setting in place of an invalid one", () => {
    values.set(
      "myhome.lighting",
      JSON.stringify({ mode: "dim", lightsOn: true, adaptSeconds: 9, manualStops: 100, day: "soon" }),
    );
    expect(loadLightingSettings()).toEqual({ ...initialLightingSettings(), lightsOn: true });
  });
});
