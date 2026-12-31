import { LAMP_ADAPTATION_MIREDS } from "./colourTemperature";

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
  /** How much cooler the plan's lights are drawn than their colour temperature, in mireds. */
  lampCoolerMireds: number;
};

/** What each amount can be set to in the lighting panel. Manual exposure is from a sunny garden to a room at night. */
export const LIGHTING_RANGES = {
  exposureStops: { min: -3, max: 3, step: 0.5 },
  manualStops: { min: -7, max: 8, step: 0.1 },
  bounceStrength: { min: 0, max: 1.5, step: 0.05 },
  lampCoolerMireds: { min: 0, max: 150, step: 5 },
};
/** The choices of how many seconds exposure takes to adapt, from slow to fast. */
export const ADAPT_SECONDS = [30, 20, 15, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1];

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
    lampCoolerMireds: LAMP_ADAPTATION_MIREDS,
  };
};

// The settings that only change how light is shown, and not the light itself
const VIEW_SETTINGS = new Set<keyof LightingSettings>(["autoExposure", "exposureStops", "adaptSeconds", "manualStops"]);

/** Whether the light itself is different, and not only how it is shown. */
export const changesLight = (from: LightingSettings, to: LightingSettings) =>
  (Object.keys(to) as (keyof LightingSettings)[]).some((key) => !VIEW_SETTINGS.has(key) && to[key] !== from[key]);
