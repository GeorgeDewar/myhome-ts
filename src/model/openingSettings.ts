import type { DefaultsOwner } from "./defaults";
import type { JsonDefaults } from "./json/Document";
import {
  DEFAULT_DOOR_THICKNESS_MM,
  DEFAULT_GLAZING_BAR_WIDTH_MM,
  DEFAULT_SASH_DIMENSION_MM,
  readBevelField,
  readGlazingBarField,
  type BevelField,
  type GlazingBarField,
  DEFAULT_POST_DEPTH_MM,
  type Opening,
  type Post,
  type SashField,
  type SlidingDoor,
  type StandardDoor,
  type Window,
} from "./Opening";
import { windowTypes, type WindowType } from "./windowTypes";

/**
 * A registry of the opening item settings that can be inherited from the defaults. Each setting is described once,
 * with where it is stored, how it is labelled and validated, and how its inherited value is found, so that editors
 * can present any of them in the same way.
 */

export type SettingSection = "sash" | "glazingBars" | "profiles" | "leaf" | "post";

export const settingSectionNames: Record<SettingSection, string> = {
  sash: "Sash",
  glazingBars: "Glazing bars",
  profiles: "Profiles",
  leaf: "Door leaf",
  post: "Post",
};

/** Where a setting is stored on an item, which decides how an editor writes it. */
export type SettingStorage =
  | { kind: "sash"; field: SashField }
  | { kind: "sashBevel"; field: BevelField }
  | { kind: "glazingBar"; field: GlazingBarField }
  | { kind: "doorThickness" }
  | { kind: "post"; field: "depth" | "setback" };

/** Where a value comes from: the item itself, a scope of defaults (by name), or the built-in value. */
export type SettingSource =
  { kind: "own" } | { kind: "defaults"; name: string; owner?: DefaultsOwner } | { kind: "builtIn"; name?: string };

/** A value in millimetres, or undefined where the built-in behaviour has no number (such as centred glass). */
export type ResolvedSetting = { value: number | undefined; source: SettingSource };

/** The parts of a window that decide which settings it has. */
export type WindowShape = { windowType: WindowType; liteColumns: number; liteRows: number };

export type SettingItem = Window | StandardDoor | SlidingDoor | Post;

type BuiltIn = { value: number | undefined; name?: string };

export type InheritedSetting = {
  id: string;
  itemKind: "window" | "door" | "post";
  section: SettingSection;
  /** A heading within the section that groups related settings. */
  group?: string;
  label: string;
  /** The label used where the setting appears away from its section, such as in a list of overrides. */
  overrideLabel: string;
  /** Whether zero is allowed; all settings must be finite and not negative. */
  minimum: "positive" | "zero";
  storage: SettingStorage;
  /** Whether a window of the given shape has this setting. */
  appliesTo?: (shape: WindowShape) => boolean;
  own: (item: SettingItem) => number | undefined;
  fromDefaults: (scope: JsonDefaults, opening: Opening) => number | undefined;
  /** The value when neither the item nor any defaults set it; `value` looks up another setting's value. */
  builtIn: (value: (id: string) => number | undefined) => BuiltIn;
};

const hasSash = (shape: WindowShape) => windowTypes[shape.windowType].sashRequired;
export const hasGlazingBars = (shape: WindowShape) => shape.liteColumns * shape.liteRows > 1;

const sashSetting = (
  field: SashField,
  group: string,
  label: string,
  overrideLabel: string,
  builtIn: BuiltIn,
  minimum: "positive" | "zero" = "positive",
): InheritedSetting => ({
  id: `sash.${field}`,
  itemKind: "window",
  section: "sash",
  group,
  label,
  overrideLabel,
  minimum,
  storage: { kind: "sash", field },
  appliesTo: hasSash,
  own: (item) => (item.type === "Window" ? item.sash?.[field]?.toJson() : undefined),
  fromDefaults: (scope) => scope.window?.sash?.[field],
  builtIn: () => builtIn,
});

const bevelLabels: Record<BevelField, [string, string]> = {
  exteriorBevelWidth: ["Exterior bevel", "Width"],
  exteriorBevelDepth: ["Exterior bevel", "Depth"],
  interiorBevelWidth: ["Interior bevel", "Width"],
  interiorBevelDepth: ["Interior bevel", "Depth"],
};
// Exterior first, matching the section drawing, which has the exterior on the left
const bevelOrder: BevelField[] = [
  "exteriorBevelWidth",
  "exteriorBevelDepth",
  "interiorBevelWidth",
  "interiorBevelDepth",
];

const sashBevelSetting = (field: BevelField): InheritedSetting => {
  const [group, label] = bevelLabels[field];
  return {
    id: `sashBevel.${field}`,
    itemKind: "window",
    section: "profiles",
    group: `Sash · ${group.toLowerCase()}`,
    label,
    overrideLabel: `Sash ${group.toLowerCase()} ${label.toLowerCase()}`,
    minimum: "zero",
    storage: { kind: "sashBevel", field },
    appliesTo: hasSash,
    own: (item) => (item.type === "Window" ? item.sashBevels?.[field]?.toJson() : undefined),
    fromDefaults: (scope) => readBevelField(scope.window?.sash, field),
    builtIn: () => ({ value: 0, name: "square" }),
  };
};

const glazingBarSetting = (field: GlazingBarField): InheritedSetting => {
  const bevel = field !== "barWidth" && field !== "barDepth";
  const [group, label] = bevel ? bevelLabels[field] : ["", field === "barWidth" ? "Width" : "Depth"];
  return {
    id: `glazingBar.${field}`,
    itemKind: "window",
    section: bevel ? "profiles" : "glazingBars",
    ...(bevel ? { group: `Glazing bar · ${group.toLowerCase()}` } : {}),
    label,
    overrideLabel: bevel
      ? `Glazing bar ${group.toLowerCase()} ${label.toLowerCase()}`
      : `Glazing bar ${label.toLowerCase()}`,
    minimum: bevel ? "zero" : "positive",
    storage: { kind: "glazingBar", field },
    appliesTo: hasGlazingBars,
    own: (item) => (item.type === "Window" ? item.glazingBars?.[field]?.toJson() : undefined),
    fromDefaults: (scope) => readGlazingBarField(scope.window?.glazingBars, field),
    builtIn: (value) =>
      field === "barWidth"
        ? { value: DEFAULT_GLAZING_BAR_WIDTH_MM }
        : field === "barDepth"
          ? { value: value("sash.depth") ?? DEFAULT_SASH_DIMENSION_MM, name: "same as sash depth" }
          : { value: 0, name: "square" },
  };
};

const sashDimension = { value: DEFAULT_SASH_DIMENSION_MM };

export const inheritedSettings: readonly InheritedSetting[] = [
  sashSetting("widthTop", "Members", "Top width", "Sash top width", sashDimension),
  sashSetting("widthRight", "Members", "Right width", "Sash right width", sashDimension),
  sashSetting("widthBottom", "Members", "Bottom width", "Sash bottom width", sashDimension),
  sashSetting("widthLeft", "Members", "Left width", "Sash left width", sashDimension),
  sashSetting("depth", "Position in the wall", "Depth", "Sash depth", sashDimension),
  sashSetting(
    "setback",
    "Position in the wall",
    "Setback from exterior face",
    "Sash setback",
    { value: 0, name: "flush" },
    "zero",
  ),
  sashSetting("glassInset", "Position in the wall", "Glass inset from interior face", "Glass inset", {
    value: undefined,
    name: "centred",
  }),
  glazingBarSetting("barWidth"),
  glazingBarSetting("barDepth"),
  ...bevelOrder.map(sashBevelSetting),
  ...bevelOrder.map(glazingBarSetting),
  {
    id: "door.thickness",
    itemKind: "door",
    section: "leaf",
    label: "Thickness",
    overrideLabel: "Door thickness",
    minimum: "positive",
    storage: { kind: "doorThickness" },
    own: (item) => (item.type === "StandardDoor" || item.type === "SlidingDoor" ? item.thickness?.toJson() : undefined),
    fromDefaults: (scope, opening) => scope[opening.doorElement()]?.thickness,
    builtIn: () => ({ value: DEFAULT_DOOR_THICKNESS_MM }),
  },
  {
    id: "post.depth",
    itemKind: "post",
    section: "post",
    label: "Depth",
    overrideLabel: "Post depth",
    minimum: "positive",
    storage: { kind: "post", field: "depth" },
    own: (item) => (item.type === "Post" ? item.depth?.toJson() : undefined),
    fromDefaults: (scope) => scope.post?.depth,
    builtIn: () => ({ value: DEFAULT_POST_DEPTH_MM }),
  },
  {
    id: "post.setback",
    itemKind: "post",
    section: "post",
    label: "Setback from exterior face",
    overrideLabel: "Post setback",
    minimum: "zero",
    storage: { kind: "post", field: "setback" },
    own: (item) => (item.type === "Post" ? item.setback?.toJson() : undefined),
    fromDefaults: (scope) => scope.post?.setback,
    builtIn: () => ({ value: 0, name: "flush" }),
  },
];

export const settingById = new Map(inheritedSettings.map((setting) => [setting.id, setting]));

export const settingItemKind = (item: SettingItem) =>
  item.type === "Window" ? "window" : item.type === "Post" ? "post" : "door";

/** Whether an item of this shape has the setting; doors have all door settings. */
export const settingApplies = (setting: InheritedSetting, item: SettingItem, shape?: WindowShape) =>
  setting.itemKind === settingItemKind(item) &&
  (setting.appliesTo === undefined || (shape !== undefined && setting.appliesTo(shape)));

/** The value a setting would have without the item's own value. */
export const inheritedSettingValue = (
  setting: InheritedSetting,
  opening: Opening,
  value: (id: string) => number | undefined = (id) => {
    const other = settingById.get(id);
    return other === undefined ? undefined : inheritedSettingValue(other, opening).value;
  },
): ResolvedSetting => {
  const names = opening.levelScopeNames();
  const owners = opening.levelScopeOwners();
  const scopes = opening.levelScopes();
  for (const [index, scope] of scopes.entries()) {
    const found = scope === undefined ? undefined : setting.fromDefaults(scope, opening);
    if (found !== undefined) {
      const owner = owners[index];
      return {
        value: found,
        source: { kind: "defaults", name: names[index] ?? "Defaults", ...(owner ? { owner } : {}) },
      };
    }
  }
  const builtIn = setting.builtIn(value);
  return { value: builtIn.value, source: { kind: "builtIn", ...(builtIn.name ? { name: builtIn.name } : {}) } };
};

/** The value a setting has for an item: its own, or else the inherited value. */
export const resolveSetting = (setting: InheritedSetting, opening: Opening, item: SettingItem): ResolvedSetting => {
  const own = setting.own(item);
  if (own !== undefined) return { value: own, source: { kind: "own" } };
  return inheritedSettingValue(setting, opening, (id) => {
    const other = settingById.get(id);
    return other === undefined ? undefined : resolveSetting(other, opening, item).value;
  });
};

export const windowShape = (window: Window): WindowShape => ({
  windowType: window.windowType,
  liteColumns: window.liteColumns,
  liteRows: window.liteRows,
});
