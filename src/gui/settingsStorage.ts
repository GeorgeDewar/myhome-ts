import { gridSpacings, type GridSpacing } from "../graphics2d/planView2DHelpers";
import { suggestionTypes, type SuggestionType } from "../model/geom/measurementSuggestions";
import type { MeasurementMethod } from "../model/json/Document";
import {
  defaultGhostLevel,
  defaultIntegrityChecks,
  defaultLayerSettings,
  defaultPresetName,
  defaultViewLayers,
  ghostOpacityRange,
  layerGroups,
  layersIn,
  viewVisibility,
  type GhostLevel,
  type IntegrityChecks,
  type LayerPreset,
  type LayerSettings,
  type LayerVisibility,
  type ViewKind,
  type ViewLayers,
} from "./layerVisibility";

const storageKey = "myhome.settings";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Layers saved before each view had its own settings, as `layerVisibility`, which both views take. Skirting and cornices
 * were once one layer, `trim`, whose setting each of them takes.
 */
const upgradeLayers = (value: unknown): unknown => {
  if (!isObject(value)) return value;
  const { trim, ...rest } = value;
  const visibility = trim === undefined ? rest : { skirting: trim, cornices: trim, ...rest };
  return { "2d": { visibility }, "3d": { visibility } };
};

export type StoredSettings = {
  apiKey: string;
  layers: LayerSettings;
  basemapEnabled: boolean;
  gridSpacing: GridSpacing;
  ghostLevel: GhostLevel;
  integrityChecks: IntegrityChecks;
  /** Whether walls and fences being drawn snap, which is turned off only on a phone, where Ctrl can't be held. */
  snapLines: boolean;
  /** What the last measurement entered was taken with. */
  measurementMethod: MeasurementMethod;
  /** Whether what to add to the plan next is suggested. */
  suggestions: boolean;
  /** What the Measure tool suggests measuring. */
  suggestionType: SuggestionType;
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

const isMethod = (value: unknown): value is MeasurementMethod => value === "tape" || value === "laser";

const isSuggestionType = (value: unknown): value is SuggestionType => suggestionTypes.includes(value as SuggestionType);

const isGridSpacing = (value: unknown): value is GridSpacing => gridSpacings.includes(value as GridSpacing);

/** Whether each of the view's layers is on or off, or missing, as for a layer added since they were saved. */
const isVisibility = (view: ViewKind, value: unknown): value is Partial<LayerVisibility> =>
  isObject(value) && layersIn(view).every(({ id }) => value[id] === undefined || typeof value[id] === "boolean");

const isPreset = (view: ViewKind, value: unknown): value is { name: string; visibility: Partial<LayerVisibility> } =>
  isObject(value) &&
  typeof value.name === "string" &&
  value.name !== "" &&
  value.name !== defaultPresetName &&
  isVisibility(view, value.visibility);

/** A view's layers from those saved, keeping the parts that are valid and reporting others. */
const readViewLayers = <View extends ViewKind>(view: View, value: unknown, invalid: () => void): ViewLayers<View> => {
  const result = defaultViewLayers(view);
  if (!isObject(value)) {
    invalid();
    return result;
  }
  if (isVisibility(view, value.visibility)) result.visibility = viewVisibility(view, value.visibility);
  else invalid();
  if (Array.isArray(value.presets)) {
    const presets: LayerPreset<View>[] = [];
    for (const preset of value.presets as unknown[]) {
      if (isPreset(view, preset) && !presets.some(({ name }) => name === preset.name))
        presets.push({ name: preset.name, visibility: viewVisibility(view, preset.visibility) });
      else invalid();
    }
    result.presets = presets;
  } else if (value.presets !== undefined) invalid();
  if (result.presets.some(({ name }) => name === value.preset)) result.preset = value.preset as string;
  else if (value.preset !== undefined) invalid();
  if (Array.isArray(value.collapsedGroups)) {
    const collapsed: unknown[] = value.collapsedGroups;
    result.collapsedGroups = layerGroups.filter((group) => collapsed.includes(group));
  } else if (value.collapsedGroups !== undefined) invalid();
  return result;
};

export const loadSettings = (): StoredSettings => {
  const defaults: StoredSettings = {
    apiKey: "",
    layers: defaultLayerSettings(),
    basemapEnabled: false,
    gridSpacing: "auto",
    ghostLevel: defaultGhostLevel,
    integrityChecks: defaultIntegrityChecks,
    snapLines: true,
    measurementMethod: "tape",
    suggestions: true,
    suggestionType: "everything",
  };
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null) return defaults;
    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("Settings must be an object.");
    }
    const settings = { ...(value as Record<string, unknown>) };
    const savedLayers = settings.layers ?? upgradeLayers(settings.layerVisibility);
    let layersInvalid = false;
    const invalidLayers = () => {
      layersInvalid = true;
    };
    const views = isObject(savedLayers) ? savedLayers : {};
    const layers: LayerSettings = {
      "2d": readViewLayers("2d", views["2d"], invalidLayers),
      "3d": readViewLayers("3d", views["3d"], invalidLayers),
    };
    if (
      layersInvalid ||
      typeof settings.apiKey !== "string" ||
      typeof settings.basemapEnabled !== "boolean" ||
      // Settings saved before the grid could be chosen have no spacing
      (settings.gridSpacing !== undefined && !isGridSpacing(settings.gridSpacing)) ||
      // Nor a ghost level
      (settings.ghostLevel !== undefined && !isGhostLevel(settings.ghostLevel)) ||
      // Nor integrity checks
      (settings.integrityChecks !== undefined && !isIntegrityChecks(settings.integrityChecks)) ||
      // Nor snapping
      (settings.snapLines !== undefined && typeof settings.snapLines !== "boolean") ||
      // Nor a measurement method
      (settings.measurementMethod !== undefined && !isMethod(settings.measurementMethod)) ||
      // Nor suggestions
      (settings.suggestions !== undefined && typeof settings.suggestions !== "boolean") ||
      // Nor a type of suggestion
      (settings.suggestionType !== undefined && !isSuggestionType(settings.suggestionType))
    ) {
      console.error("Some saved settings have an invalid format.");
    }
    return {
      apiKey: typeof settings.apiKey === "string" ? settings.apiKey : defaults.apiKey,
      basemapEnabled: typeof settings.basemapEnabled === "boolean" ? settings.basemapEnabled : defaults.basemapEnabled,
      layers,
      gridSpacing: isGridSpacing(settings.gridSpacing) ? settings.gridSpacing : defaults.gridSpacing,
      ghostLevel: isGhostLevel(settings.ghostLevel) ? settings.ghostLevel : defaults.ghostLevel,
      integrityChecks: isIntegrityChecks(settings.integrityChecks)
        ? settings.integrityChecks
        : defaults.integrityChecks,
      snapLines: typeof settings.snapLines === "boolean" ? settings.snapLines : defaults.snapLines,
      measurementMethod: isMethod(settings.measurementMethod) ? settings.measurementMethod : defaults.measurementMethod,
      suggestions: typeof settings.suggestions === "boolean" ? settings.suggestions : defaults.suggestions,
      suggestionType: isSuggestionType(settings.suggestionType) ? settings.suggestionType : defaults.suggestionType,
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
