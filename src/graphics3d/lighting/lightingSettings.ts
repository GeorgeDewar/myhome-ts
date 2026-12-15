export type LightingMode = "simple" | "realistic";

export type LightingSettings = {
  mode: LightingMode;
  date: Date;
  lightsOn: boolean;
  /** Whether the exposure adapts to the view, or is `manualStops`. */
  autoExposure: boolean;
  /** Added to the automatic exposure, in stops. */
  exposureStops: number;
  /** About how long the automatic exposure takes to adapt. */
  adaptSeconds: number;
  /** In stops brighter than suits a living room by day. */
  manualStops: number;
  /** Light straight from the sun, and from the sky, and light that has bounced around rooms, for comparing them. */
  sun: boolean;
  sky: boolean;
  bounce: boolean;
  /** How strong bounce light is, as a fraction of the estimate, which assumes nothing in rooms absorbs light. */
  bounceStrength: number;
};

export const initialLightingSettings = (): LightingSettings => {
  // Midday today, so that the view opens in daylight
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  return {
    mode: "realistic",
    date,
    lightsOn: false,
    autoExposure: true,
    exposureStops: 0,
    adaptSeconds: 1,
    manualStops: 0,
    sun: true,
    sky: true,
    bounce: true,
    bounceStrength: 0.3,
  };
};

// The settings that only change how light is shown, and not the light itself
const VIEW_SETTINGS = new Set<keyof LightingSettings>(["autoExposure", "exposureStops", "adaptSeconds", "manualStops"]);

/** Whether the light itself is different, and not only how it is shown. */
export const changesLight = (from: LightingSettings, to: LightingSettings) =>
  (Object.keys(to) as (keyof LightingSettings)[]).some((key) => !VIEW_SETTINGS.has(key) && to[key] !== from[key]);
