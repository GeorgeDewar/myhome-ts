import { gridSpacings, type GridSpacing } from "../graphics2d/planView2DHelpers";
import type { GhostLevel, LayerVisibility } from "./Layers";
import { defaultGhostLevel, defaultIntegrityChecks, ghostOpacityRange, type IntegrityChecks } from "./layerVisibility";

const storageKey = "myhome.settings";

export const defaultLayerVisibility: LayerVisibility = {
  fences: true,
  normalWalls: true,
  virtualWalls: false,
  atticWalls: false,
  wallLinings: true,
  wallCladding: true,
  ceilings: true,
  floorStructures: true,
  joists: false,
  decking: true,
  skirting: true,
  cornices: true,
  roofs: true,
  roomLabels: true,
  doors: true,
  compass: true,
  camera: true,
};

// Layers added after settings were first saved, which take their default when missing from saved settings
const laterLayers: ReadonlySet<string> = new Set<keyof LayerVisibility>([
  "compass",
  "camera",
  "wallLinings",
  "wallCladding",
  "ceilings",
  "floorStructures",
  "skirting",
  "cornices",
  "roofs",
  "joists",
  "decking",
]);

/**
 * Saved layers brought up to date: skirting and cornices were one layer, `trim`, whose setting each of them takes. Other
 * properties are left for checking.
 */
const upgradeLayers = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null || Array.isArray(value) || !("trim" in value)) return value;
  const { trim, ...rest } = value as Record<string, unknown>;
  return { skirting: trim, cornices: trim, ...rest };
};

export type StoredSettings = {
  apiKey: string;
  layerVisibility: LayerVisibility;
  basemapEnabled: boolean;
  gridSpacing: GridSpacing;
  ghostLevel: GhostLevel;
  integrityChecks: IntegrityChecks;
};

const isGhostLevel = (value: unknown): value is GhostLevel => {
  if (typeof value !== "object" || value === null) return false;
  const { level, opacity } = value as Record<string, unknown>;
  return (
    (level === "none" || level === "below" || level === "above") &&
    typeof opacity === "number" &&
    opacity >= ghostOpacityRange.min &&
    opacity <= ghostOpacityRange.max
  );
};

const isIntegrityChecks = (value: unknown): value is IntegrityChecks =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Record<string, unknown>).unsupportedJoists === "boolean";

const isGridSpacing = (value: unknown): value is GridSpacing => gridSpacings.includes(value as GridSpacing);

const isLayerVisibility = (value: unknown): value is Partial<LayerVisibility> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const layers = value as Record<string, unknown>;
  return Object.keys(defaultLayerVisibility).every(
    (key) => typeof layers[key] === "boolean" || (laterLayers.has(key) && !Object.hasOwn(layers, key)),
  );
};

export const loadSettings = (): StoredSettings => {
  const defaults: StoredSettings = {
    apiKey: "",
    layerVisibility: defaultLayerVisibility,
    basemapEnabled: false,
    gridSpacing: "auto",
    ghostLevel: defaultGhostLevel,
    integrityChecks: defaultIntegrityChecks,
  };
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null) return defaults;
    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("Settings must be an object.");
    }
    const settings = { ...(value as Record<string, unknown>) };
    settings.layerVisibility = upgradeLayers(settings.layerVisibility);
    if (
      typeof settings.apiKey !== "string" ||
      typeof settings.basemapEnabled !== "boolean" ||
      !isLayerVisibility(settings.layerVisibility) ||
      // Settings saved before the grid could be chosen have no spacing
      (settings.gridSpacing !== undefined && !isGridSpacing(settings.gridSpacing)) ||
      // Nor a ghost level
      (settings.ghostLevel !== undefined && !isGhostLevel(settings.ghostLevel)) ||
      // Nor integrity checks
      (settings.integrityChecks !== undefined && !isIntegrityChecks(settings.integrityChecks))
    ) {
      console.error("Some saved settings have an invalid format.");
    }
    return {
      apiKey: typeof settings.apiKey === "string" ? settings.apiKey : defaults.apiKey,
      basemapEnabled: typeof settings.basemapEnabled === "boolean" ? settings.basemapEnabled : defaults.basemapEnabled,
      layerVisibility: isLayerVisibility(settings.layerVisibility)
        ? { ...defaults.layerVisibility, ...settings.layerVisibility }
        : defaults.layerVisibility,
      gridSpacing: isGridSpacing(settings.gridSpacing) ? settings.gridSpacing : defaults.gridSpacing,
      ghostLevel: isGhostLevel(settings.ghostLevel) ? settings.ghostLevel : defaults.ghostLevel,
      integrityChecks: isIntegrityChecks(settings.integrityChecks)
        ? settings.integrityChecks
        : defaults.integrityChecks,
    };
  } catch (error) {
    console.error("Could not load saved settings.", error);
    return defaults;
  }
};

export const saveSettings = (settings: StoredSettings) => {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch (error) {
    console.error("Could not save settings.", error);
  }
};
