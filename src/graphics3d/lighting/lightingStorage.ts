import { ADAPT_SECONDS, initialLightingSettings, LIGHTING_RANGES, type LightingSettings } from "./lightingSettings";

const settingsKey = "myhome.lighting";
const offerKey = "myhome.basicLightingOffered";

const pad = (value: number) => String(value).padStart(2, "0");
const dayText = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const timeText = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const openedDay = dayText(new Date());

const switches = ["lightsOn", "autoExposure", "sun", "sky", "bounce"] as const;
const amounts = ["exposureStops", "manualStops", "bounceStrength", "lampCoolerMireds"] as const;

/** The lighting settings last used on this device, with the usual ones for any that are missing or invalid. */
export const loadLightingSettings = (): LightingSettings => {
  const settings = initialLightingSettings();
  try {
    const stored = window.localStorage.getItem(settingsKey);
    if (stored === null) return settings;
    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new Error("Lighting settings must be an object.");
    const saved = value as Record<string, unknown>;
    if (saved.mode === "simple" || saved.mode === "realistic") settings.mode = saved.mode;
    for (const key of switches) {
      const on = saved[key];
      if (typeof on === "boolean") settings[key] = on;
    }
    for (const key of amounts) {
      const amount = saved[key];
      const { min, max } = LIGHTING_RANGES[key];
      if (typeof amount === "number" && amount >= min && amount <= max) settings[key] = amount;
    }
    if (ADAPT_SECONDS.includes(saved.adaptSeconds as number)) settings.adaptSeconds = saved.adaptSeconds as number;
    const day = typeof saved.day === "string" ? saved.day : dayText(settings.date);
    const time = typeof saved.time === "string" ? saved.time : timeText(settings.date);
    const date = new Date(`${day}T${time}`);
    if (!Number.isNaN(date.getTime())) settings.date = date;
  } catch (error) {
    console.error("Could not load the saved lighting settings.", error);
  }
  return settings;
};

/**
 * Keeps the lighting settings on this device. The day is kept only if it isn't `today`, the day the app was opened, so
 * that someone who hasn't chosen a day keeps getting the current one.
 */
export const saveLightingSettings = ({ date, ...settings }: LightingSettings, today = openedDay) => {
  const day = dayText(date);
  try {
    window.localStorage.setItem(
      settingsKey,
      JSON.stringify({ ...settings, time: timeText(date), ...(day !== today && { day }) }),
    );
  } catch (error) {
    console.error("Could not save the lighting settings.", error);
  }
};

/** Whether the offer to switch to basic lighting has been answered on this device, after which it isn't made again. */
export const loadOfferAnswered = () => {
  try {
    return window.localStorage.getItem(offerKey) !== null;
  } catch {
    return false;
  }
};

export const saveOfferAnswered = () => {
  try {
    window.localStorage.setItem(offerKey, "answered");
  } catch (error) {
    console.error("Could not save that the lighting offer was answered.", error);
  }
};
