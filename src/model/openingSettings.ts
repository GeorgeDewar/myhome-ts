import { findColour, WHITE } from "./builtInColours";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import type { DoorPart, JsonDefaults, LiningSide } from "./json/Document";
import {
  DEFAULT_DOOR_FRAME_MM,
  DEFAULT_DOOR_THICKNESS_MM,
  DEFAULT_GLAZING_BAR_WIDTH_MM,
  DEFAULT_SASH_DIMENSION_MM,
  readBevelField,
  readGlazingBarField,
  type BevelField,
  type DoorFrameField,
  type DoorGlazingField,
  type GlazingBarField,
  DEFAULT_LINING_THICKNESS_MM,
  DEFAULT_POST_DEPTH_MM,
  liningSides,
  type Opening,
  type Post,
  type SashField,
  type SlidingDoor,
  type StandardDoor,
  type Window,
} from "./Opening";
import type { WallFace } from "./Wall";
import { windowTypes, type WindowType } from "./windowTypes";

/**
 * A registry of the settings of openings and their items that can be inherited from the defaults. Each setting is
 * described once, with where it is stored, how it is labelled and validated, and how its inherited value is found,
 * so that editors can present any of them in the same way.
 */

export type SettingSection = "lining" | "trim" | "sash" | "leaf" | "doorGlazing" | "glazingBars" | "profiles" | "post";

export const settingSectionNames: Record<SettingSection, string> = {
  lining: "Lining",
  trim: "Trim",
  sash: "Sash",
  leaf: "Door leaf",
  doorGlazing: "Glazing",
  glazingBars: "Glazing bars",
  profiles: "Profiles",
  post: "Post",
};

/** Whether a door has glass, and its names. */
export const doorGlazingTypeOptions = [
  ["none", "None (solid)"],
  ["glazed", "Glazed"],
] as const;

/** A property of an opening's lining, as stored on the opening. */
export type OpeningLiningProperty = "colour" | "thickness" | "projectionA" | "projectionB";

/** Where a setting is stored on an item, which decides how an editor writes it. */
export type SettingStorage =
  | { kind: "sash"; field: SashField }
  | { kind: "sashBevel"; field: BevelField }
  | { kind: "glazingBar"; field: GlazingBarField }
  | { kind: "doorThickness" }
  | { kind: "doorGlazingType" }
  | { kind: "doorGlazing"; field: DoorGlazingField }
  | { kind: "doorGlazingBevel"; field: BevelField }
  | { kind: "doorGlazingBar"; field: GlazingBarField }
  | { kind: "post"; field: "depth" | "setback" }
  | { kind: "colour"; part: "sash" | "glazingBars" | "door" | "doorGlazingBars" | "post" }
  | { kind: "doorPartColour"; part: DoorPart }
  | { kind: "openingLining"; side?: LiningSide; property: OpeningLiningProperty }
  | { kind: "trim"; face: WallFace };

/**
 * Where a value comes from: the item itself, a scope of defaults (by name), the built-in value, the opening's value
 * for all sides of its lining, or for a door, the defaults for each side when they differ.
 */
export type SettingSource =
  | { kind: "own" }
  | { kind: "defaults"; name: string; owner?: DefaultsOwner }
  | { kind: "builtIn"; name?: string }
  | { kind: "allSides"; name?: string }
  | { kind: "eachSide" };

/** A length in millimetres, a colour id or a choice. */
export type SettingValue = number | string;

/**
 * A value in millimetres or a colour id, or undefined where the built-in behaviour has no number (such as centred
 * glass) or a door's sides differ; `text` then describes it.
 */
export type ResolvedSetting = { value: SettingValue | undefined; source: SettingSource; text?: string };

/** The parts of a window that decide which settings it has. */
export type WindowShape = { windowType: WindowType; liteColumns: number; liteRows: number };
/** The parts of a door that decide which settings it has. */
export type DoorShape = { glazed: boolean; liteColumns: number; liteRows: number };
export type ItemShape = WindowShape | DoorShape;

export type SettingItem = Window | StandardDoor | SlidingDoor | Post;
/** What holds a setting: an item, or for the lining and trim, the opening itself. */
export type SettingTarget = SettingItem | Opening;

const isItem = (target: SettingTarget): target is SettingItem => "type" in target;

type BuiltIn = { value: SettingValue | undefined; name?: string };

/** The scopes of defaults a setting is looked up in, nearest first, with their names and owners. */
type Scopes = { scopes: DefaultsScopes; names: string[]; owners: DefaultsOwner[] };

export type InheritedSetting = {
  id: string;
  itemKind: "window" | "door" | "post" | "opening";
  /** A length in millimetres, a colour id, or one of `options`. */
  kind: "length" | "colour" | "choice";
  /** For a choice, its values and their names. */
  options?: readonly (readonly [string, string])[];
  section: SettingSection;
  /** A heading within the section that groups related settings. */
  group?: string;
  /** What a group's settings have in common, given once under the first heading it applies to. */
  groupDescription?: string;
  label: string;
  /** A label that depends on the opening, such as one naming the room on a face; `label` is used elsewhere. */
  labelFor?: (opening: Opening) => string;
  /** The label used where the setting appears away from its section, such as in a list of overrides. */
  overrideLabel: string;
  /** An `overrideLabel` that depends on the opening. */
  overrideLabelFor?: (opening: Opening) => string;
  /** Whether zero is allowed for a length; all lengths must be finite and not negative. */
  minimum: "positive" | "zero";
  storage: SettingStorage;
  /** Whether a window or door of the given shape has this setting. */
  appliesTo?: (shape: ItemShape) => boolean;
  own: (target: SettingTarget) => SettingValue | undefined;
  fromDefaults: (scope: JsonDefaults, opening: Opening) => SettingValue | undefined;
  /** The scopes to look in, when not the opening's level and above, such as the room against a face. */
  scopesFor?: (opening: Opening) => Scopes;
  /**
   * For a side of the lining, the id of the opening's setting for all sides, which it inherits first; likewise for a
   * part of a door, the door's colour.
   */
  allSides?: string;
  /** What `allSides` is called where a value comes from; by default "all sides". */
  allSidesName?: string;
  /** Replaces the usual lookup in the defaults, for a value that depends on more than one scope at a time. */
  inherit?: (opening: Opening) => ResolvedSetting | undefined;
  /** The value when neither the target nor any defaults set it; `value` looks up another setting's value. */
  builtIn: (value: (id: string) => SettingValue | undefined, opening?: Opening) => BuiltIn;
  /** Ids of other settings whose parts of the diagrams show this one, such as a projection's face. */
  highlights?: (opening: Opening) => string[];
};

const hasSash = (shape: ItemShape) => "windowType" in shape && windowTypes[shape.windowType].sashRequired;
export const hasGlazingBars = (shape: ItemShape) =>
  ("windowType" in shape || shape.glazed) && shape.liteColumns * shape.liteRows > 1;
const isGlazedDoor = (shape: ItemShape) => "glazed" in shape && shape.glazed;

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
  kind: "length",
  section: "sash",
  group,
  label,
  overrideLabel,
  minimum,
  storage: { kind: "sash", field },
  appliesTo: hasSash,
  own: (item) => (isItem(item) && item.type === "Window" ? item.sash?.[field]?.toJson() : undefined),
  fromDefaults: (scope) => scope.window?.sash?.[field],
  builtIn: () => builtIn,
});

const BEVEL_DESCRIPTION = "A bevel's width is in across the face, from the edge; its depth is back from the face.";
export const PROJECTION_DESCRIPTION = "Projections are how far the lining stands out past the wall's finished faces.";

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
    kind: "length",
    section: "profiles",
    group: `Sash · ${group.toLowerCase()}`,
    groupDescription: BEVEL_DESCRIPTION,
    label,
    overrideLabel: `Sash ${group.toLowerCase()} ${label.toLowerCase()}`,
    minimum: "zero",
    storage: { kind: "sashBevel", field },
    appliesTo: hasSash,
    own: (item) => (isItem(item) && item.type === "Window" ? item.sashBevels?.[field]?.toJson() : undefined),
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
    kind: "length",
    section: bevel ? "profiles" : "glazingBars",
    ...(bevel ? { group: `Glazing bar · ${group.toLowerCase()}`, groupDescription: BEVEL_DESCRIPTION } : {}),
    label,
    overrideLabel: bevel
      ? `Glazing bar ${group.toLowerCase()} ${label.toLowerCase()}`
      : `Glazing bar ${label.toLowerCase()}`,
    minimum: bevel ? "zero" : "positive",
    storage: { kind: "glazingBar", field },
    appliesTo: hasGlazingBars,
    own: (item) => (isItem(item) && item.type === "Window" ? item.glazingBars?.[field]?.toJson() : undefined),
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

/** What is against a face of an opening's wall: the room's name, or "Outside". */
export const faceName = (opening: Opening, face: WallFace) =>
  opening.wall?.roomAgainst(face, opening.distanceAlongWall.metres)?.name ?? "Outside";

export const sideName = (opening: Opening, face: WallFace) => {
  const name = faceName(opening, face);
  return name === "Outside" ? "outside" : `${name} side`;
};

const colourName = (opening: Opening, id: string) =>
  findColour(opening.wall?.level?.building?.plan?.colours ?? [], id)?.name ?? id;

const levelScopes = (opening: Opening): Scopes => ({
  scopes: opening.levelScopes(),
  names: opening.levelScopeNames(),
  owners: opening.levelScopeOwners(),
});

// Looks a value up in each scope, nearest first
const lookUp = (
  { scopes, names, owners }: Scopes,
  read: (scope: JsonDefaults) => SettingValue | undefined,
): ResolvedSetting | undefined => {
  for (const [index, scope] of scopes.entries()) {
    const found = scope === undefined ? undefined : read(scope);
    if (found !== undefined) {
      const owner = owners[index];
      return {
        value: found,
        source: { kind: "defaults", name: names[index] ?? "Defaults", ...(owner ? { owner } : {}) },
      };
    }
  }
  return undefined;
};

const sameResolved = (a: ResolvedSetting, b: ResolvedSetting) =>
  a.value === b.value &&
  a.source.kind === b.source.kind &&
  (a.source.kind !== "defaults" || (b.source.kind === "defaults" && a.source.name === b.source.name));

/**
 * The colour a face of a door takes from the defaults: on an exterior face, the exterior door colour if any scope sets
 * it, and otherwise the door colour.
 */
const defaultDoorFaceColour = (opening: Opening, face: WallFace): ResolvedSetting =>
  (opening.isFaceExterior(face) ? lookUp(levelScopes(opening), (scope) => scope.door?.exterior?.colour) : undefined) ??
  lookUp(levelScopes(opening), (scope) => scope.door?.colour) ?? { value: WHITE, source: { kind: "builtIn" } };

/**
 * A door's colour without its own: each face takes the door colour from the defaults, or the exterior door colour on
 * an exterior face, so an exterior door can differ inside and out.
 */
const inheritedDoorColour = (opening: Opening): ResolvedSetting => {
  const [a, b] = (["A", "B"] as const).map((face) => {
    const side = opening.isFaceExterior(face) ? "exterior" : "interior";
    return { side, resolved: defaultDoorFaceColour(opening, face) };
  });
  if (sameResolved(a.resolved, b.resolved)) return a.resolved;
  if (a.resolved.value === b.resolved.value) return { value: a.resolved.value, source: { kind: "eachSide" } };
  const [inside, outside] = a.side === "interior" ? [a, b] : [b, a];
  return {
    value: undefined,
    source: { kind: "eachSide" },
    text: `${colourName(opening, String(inside.resolved.value))} inside, ${colourName(opening, String(outside.resolved.value))} outside`,
  };
};

const capitalised = (text: string) => text[0].toUpperCase() + text.slice(1);

const isDoor = (target: SettingTarget): target is StandardDoor | SlidingDoor =>
  isItem(target) && (target.type === "StandardDoor" || target.type === "SlidingDoor");

// The colour of one face of a door, which it takes from the door's own colour before the defaults
const doorFaceSetting = (face: WallFace): InheritedSetting => ({
  id: `door.face${face}.colour`,
  itemKind: "door",
  kind: "colour",
  section: "leaf",
  group: "Colour of each part",
  label: `Face ${face}`,
  labelFor: (opening) => capitalised(sideName(opening, face)),
  overrideLabel: `Door colour, face ${face}`,
  overrideLabelFor: (opening) => `Door colour, ${sideName(opening, face)}`,
  minimum: "zero",
  storage: { kind: "doorPartColour", part: face === "A" ? "faceA" : "faceB" },
  own: (item) => (isDoor(item) ? item.partColours?.[face === "A" ? "faceA" : "faceB"] : undefined),
  allSides: "door.colour",
  allSidesName: "the door's colour",
  fromDefaults: () => undefined,
  inherit: (opening) => defaultDoorFaceColour(opening, face),
  builtIn: () => ({ value: WHITE }),
});

const doorFrameSettings: [DoorFrameField, string, string][] = [
  ["widthTop", "Top rail", "top rail width"],
  ["widthRight", "Right stile", "right stile width"],
  ["widthBottom", "Bottom rail", "bottom rail width"],
  ["widthLeft", "Left stile", "left stile width"],
];

// A length of a glazed door's stiles, rails or glass
const doorGlazingSetting = ([field, label, overrideLabel]: [DoorGlazingField, string, string]): InheritedSetting => ({
  id: `door.glazing.${field}`,
  itemKind: "door",
  kind: "length",
  section: "doorGlazing",
  group: "Stiles and rails, seen from face A",
  label,
  overrideLabel: `Door ${overrideLabel}`,
  minimum: "positive",
  storage: { kind: "doorGlazing", field },
  appliesTo: isGlazedDoor,
  own: (item) => (isDoor(item) ? item.glazing?.[field]?.toJson() : undefined),
  fromDefaults: (scope) => scope.door?.glazing?.[field],
  builtIn: () => ({ value: field === "glassInset" ? undefined : DEFAULT_DOOR_FRAME_MM[field] }),
});

const doorGlazingBevelSetting = (field: BevelField): InheritedSetting => {
  const [group, label] = bevelLabels[field];
  return {
    id: `door.glazing.${field}`,
    itemKind: "door",
    kind: "length",
    section: "profiles",
    group: `Stiles and rails · ${group.toLowerCase()}`,
    groupDescription: BEVEL_DESCRIPTION,
    label,
    overrideLabel: `Door glazing ${group.toLowerCase()} ${label.toLowerCase()}`,
    minimum: "zero",
    storage: { kind: "doorGlazingBevel", field },
    appliesTo: isGlazedDoor,
    own: (item) => (isDoor(item) ? item.glazingBevels?.[field]?.toJson() : undefined),
    fromDefaults: (scope) => readBevelField(scope.door?.glazing, field),
    builtIn: () => ({ value: 0, name: "square" }),
  };
};

// A dimension of a door's glazing bars, like a window's but defaulting to the door's thickness
const doorGlazingBarSetting = (field: GlazingBarField): InheritedSetting => {
  const window = glazingBarSetting(field);
  return {
    ...window,
    id: `door.glazingBars.${field}`,
    itemKind: "door",
    overrideLabel: `Door ${window.overrideLabel.toLowerCase()}`,
    storage: { kind: "doorGlazingBar", field },
    own: (item) => (isDoor(item) ? item.glazingBars?.[field]?.toJson() : undefined),
    fromDefaults: (scope) => readGlazingBarField(scope.door?.glazing?.glazingBars, field),
    builtIn: (value, opening) =>
      field === "barDepth"
        ? { value: value("door.thickness") ?? DEFAULT_DOOR_THICKNESS_MM, name: "same as door thickness" }
        : window.builtIn(value, opening),
  };
};

// The settings of an opening's lining, for all sides and then each side
const liningSettings = (side?: LiningSide): InheritedSetting[] => {
  const group = side ? capitalised(side) : "All sides";
  const prefix = side ? `openingLining.${side}` : "openingLining";
  const subject = side ? `${capitalised(side)} opening lining` : "Opening lining";
  const stored = (target: SettingTarget, property: OpeningLiningProperty) =>
    isItem(target) ? undefined : side ? target.lining?.[side]?.[property] : target.lining?.[property];
  const base = { itemKind: "opening" as const, section: "lining" as const, group };
  const projection = (face: WallFace): InheritedSetting => {
    const property = face === "A" ? "projectionA" : "projectionB";
    const defaultsKey = (opening: Opening) =>
      opening.isFaceExterior(face) ? "exteriorProjection" : "interiorProjection";
    return {
      ...base,
      id: `${prefix}.${property}`,
      kind: "length",
      label: `Projection, face ${face}`,
      labelFor: (opening) => `Projection, ${sideName(opening, face)}`,
      overrideLabel: `${subject} projection, face ${face}`,
      overrideLabelFor: (opening) => `${subject} projection, ${sideName(opening, face)}`,
      groupDescription: PROJECTION_DESCRIPTION,
      minimum: "zero",
      storage: { kind: "openingLining", ...(side ? { side } : {}), property },
      own: (target) => stored(target, property) as number | undefined,
      fromDefaults: (scope, opening) =>
        (side ? scope.openingLining?.[side]?.[defaultsKey(opening)] : undefined) ??
        scope.openingLining?.[defaultsKey(opening)],
      ...(side ? { allSides: `openingLining.${property}` } : {}),
      builtIn: () => ({ value: 0 }),
      // The section shows the projections as interior and exterior
      highlights: (opening) => {
        const key = face === opening.windowExteriorFace() ? "exteriorProjection" : "interiorProjection";
        return [`openingLining.${key}`, `openingLining.bottom.${key}`];
      },
    };
  };
  return [
    {
      ...base,
      id: `${prefix}.colour`,
      kind: "colour",
      label: "Colour",
      overrideLabel: `${subject} colour`,
      minimum: "zero",
      storage: { kind: "openingLining", ...(side ? { side } : {}), property: "colour" },
      own: (target) => stored(target, "colour"),
      fromDefaults: (scope) => (side ? scope.openingLining?.[side]?.colour : undefined) ?? scope.openingLining?.colour,
      ...(side ? { allSides: "openingLining.colour" } : {}),
      builtIn: () => ({ value: WHITE }),
    },
    {
      ...base,
      id: `${prefix}.thickness`,
      kind: "length",
      label: "Thickness",
      overrideLabel: `${subject} thickness`,
      minimum: "zero",
      storage: { kind: "openingLining", ...(side ? { side } : {}), property: "thickness" },
      own: (target) => stored(target, "thickness") as number | undefined,
      fromDefaults: (scope) =>
        (side ? scope.openingLining?.[side]?.thickness : undefined) ?? scope.openingLining?.thickness,
      ...(side ? { allSides: "openingLining.thickness" } : {}),
      builtIn: () => ({ value: DEFAULT_LINING_THICKNESS_MM }),
    },
    projection("A"),
    projection("B"),
  ];
};

const trimSetting = (face: WallFace): InheritedSetting => ({
  id: `face${face}.trim.colour`,
  itemKind: "opening",
  kind: "colour",
  section: "trim",
  label: `Face ${face}`,
  labelFor: (opening) => capitalised(sideName(opening, face)),
  overrideLabel: `Trim colour, face ${face}`,
  overrideLabelFor: (opening) => `Trim colour, ${sideName(opening, face)}`,
  minimum: "zero",
  storage: { kind: "trim", face },
  own: (target) => (isItem(target) ? undefined : (face === "A" ? target.faceA : target.faceB)?.trim?.colour),
  fromDefaults: (scope, opening) => scope[opening.isFaceExterior(face) ? "exteriorTrim" : "interiorTrim"]?.colour,
  // The room against the face is the most specific scope for its trim
  scopesFor: (opening) => {
    const room = opening.wall?.roomAgainst(face, opening.distanceAlongWall.metres);
    return room
      ? { scopes: room.defaultsScopes(), names: room.defaultsScopeNames(), owners: room.defaultsOwners() }
      : levelScopes(opening);
  },
  builtIn: () => ({ value: WHITE }),
});

export const inheritedSettings: readonly InheritedSetting[] = [
  ...liningSettings(),
  ...liningSides.flatMap(liningSettings),
  trimSetting("A"),
  trimSetting("B"),
  {
    id: "window.sash.colour",
    itemKind: "window",
    kind: "colour",
    section: "sash",
    group: "Colour",
    label: "Colour",
    overrideLabel: "Sash colour",
    minimum: "zero",
    storage: { kind: "colour", part: "sash" },
    appliesTo: hasSash,
    own: (item) => (isItem(item) && item.type === "Window" ? item.sashColour : undefined),
    fromDefaults: (scope) => scope.window?.sash?.colour,
    builtIn: () => ({ value: WHITE }),
  },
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
  {
    id: "window.glazingBars.colour",
    itemKind: "window",
    kind: "colour",
    section: "glazingBars",
    label: "Colour",
    overrideLabel: "Glazing bar colour",
    minimum: "zero",
    storage: { kind: "colour", part: "glazingBars" },
    appliesTo: hasGlazingBars,
    own: (item) => (isItem(item) && item.type === "Window" ? item.glazingBarColour : undefined),
    fromDefaults: (scope) => scope.window?.glazingBars?.colour,
    builtIn: (value) => ({ value: value("window.sash.colour") ?? WHITE, name: "same as sash colour" }),
  },
  glazingBarSetting("barWidth"),
  glazingBarSetting("barDepth"),
  ...bevelOrder.map(sashBevelSetting),
  ...bevelOrder.map(glazingBarSetting),
  {
    id: "door.colour",
    itemKind: "door",
    kind: "colour",
    section: "leaf",
    label: "Colour",
    overrideLabel: "Door colour",
    minimum: "zero",
    storage: { kind: "colour", part: "door" },
    own: (item) =>
      isItem(item) && (item.type === "StandardDoor" || item.type === "SlidingDoor") ? item.colour : undefined,
    fromDefaults: () => undefined,
    inherit: inheritedDoorColour,
    builtIn: () => ({ value: WHITE }),
  },
  {
    id: "door.thickness",
    itemKind: "door",
    kind: "length",
    section: "leaf",
    label: "Thickness",
    overrideLabel: "Door thickness",
    minimum: "positive",
    storage: { kind: "doorThickness" },
    own: (item) =>
      isItem(item) && (item.type === "StandardDoor" || item.type === "SlidingDoor")
        ? item.thickness?.toJson()
        : undefined,
    fromDefaults: (scope) => scope.door?.thickness,
    builtIn: () => ({ value: DEFAULT_DOOR_THICKNESS_MM }),
  },
  doorFaceSetting("A"),
  doorFaceSetting("B"),
  {
    id: "door.edges.colour",
    itemKind: "door",
    kind: "colour",
    section: "leaf",
    group: "Colour of each part",
    label: "Edges",
    overrideLabel: "Door edge colour",
    minimum: "zero",
    storage: { kind: "doorPartColour", part: "edges" },
    own: (item) => (isDoor(item) ? item.partColours?.edges : undefined),
    allSides: "door.colour",
    allSidesName: "the door's colour",
    fromDefaults: () => undefined,
    // The face on the inside, as it would be with any pending edits
    builtIn: (value, opening) => {
      const face = opening?.doorInteriorFace() ?? "B";
      const name = opening ? sideName(opening, face) : `face ${face}`;
      return { value: value(`door.face${face}.colour`) ?? WHITE, name: `same as ${name}` };
    },
  },
  {
    id: "door.glazing.type",
    itemKind: "door",
    kind: "choice",
    options: doorGlazingTypeOptions,
    section: "doorGlazing",
    label: "Glass",
    overrideLabel: "Door glazing",
    minimum: "zero",
    storage: { kind: "doorGlazingType" },
    own: (item) => (isDoor(item) ? item.glazingType : undefined),
    fromDefaults: (scope) => scope.door?.glazing?.type,
    builtIn: () => ({ value: "none" }),
  },
  ...doorFrameSettings.map(doorGlazingSetting),
  {
    ...doorGlazingSetting(["glassInset", "Glass inset from interior face", "glass inset"]),
    group: "Glass",
    builtIn: () => ({ value: undefined, name: "centred" }),
  },
  {
    id: "door.glazingBars.colour",
    itemKind: "door",
    kind: "colour",
    section: "glazingBars",
    label: "Colour",
    overrideLabel: "Door glazing bar colour",
    minimum: "zero",
    storage: { kind: "colour", part: "doorGlazingBars" },
    appliesTo: hasGlazingBars,
    own: (item) => (isDoor(item) ? item.glazingBarColour : undefined),
    fromDefaults: (scope) => scope.door?.glazing?.glazingBars?.colour,
    builtIn: () => ({ value: undefined, name: "same as each face of the door" }),
  },
  doorGlazingBarSetting("barWidth"),
  doorGlazingBarSetting("barDepth"),
  ...bevelOrder.map(doorGlazingBevelSetting),
  ...bevelOrder.map(doorGlazingBarSetting),
  {
    id: "post.colour",
    itemKind: "post",
    kind: "colour",
    section: "post",
    label: "Colour",
    overrideLabel: "Post colour",
    minimum: "zero",
    storage: { kind: "colour", part: "post" },
    own: (item) => (isItem(item) && item.type === "Post" ? item.colour : undefined),
    fromDefaults: (scope) => scope.post?.colour,
    builtIn: (value) => ({ value: value("openingLining.colour") ?? WHITE, name: "same as lining colour" }),
  },
  {
    id: "post.depth",
    itemKind: "post",
    kind: "length",
    section: "post",
    label: "Depth",
    overrideLabel: "Post depth",
    minimum: "positive",
    storage: { kind: "post", field: "depth" },
    own: (item) => (isItem(item) && item.type === "Post" ? item.depth?.toJson() : undefined),
    fromDefaults: (scope) => scope.post?.depth,
    builtIn: () => ({ value: DEFAULT_POST_DEPTH_MM }),
  },
  {
    id: "post.setback",
    itemKind: "post",
    kind: "length",
    section: "post",
    label: "Setback from exterior face",
    overrideLabel: "Post setback",
    minimum: "zero",
    storage: { kind: "post", field: "setback" },
    own: (item) => (isItem(item) && item.type === "Post" ? item.setback?.toJson() : undefined),
    fromDefaults: (scope) => scope.post?.setback,
    builtIn: () => ({ value: 0, name: "flush" }),
  },
];

export const settingById = new Map(inheritedSettings.map((setting) => [setting.id, setting]));

export const settingItemKind = (target: SettingTarget) =>
  !isItem(target) ? "opening" : target.type === "Window" ? "window" : target.type === "Post" ? "post" : "door";

/** Whether an item of this shape (or the opening) has the setting. */
export const settingApplies = (setting: InheritedSetting, target: SettingTarget, shape?: ItemShape) =>
  setting.itemKind === settingItemKind(target) &&
  (setting.appliesTo === undefined || (shape !== undefined && setting.appliesTo(shape)));

/** What holds a setting for an item in an opening: the item, or the opening for its lining and trim. */
export const settingTarget = (setting: InheritedSetting, opening: Opening, item: SettingTarget): SettingTarget =>
  setting.itemKind === "opening" ? opening : item;

/**
 * The value a setting would have without its target's own value. `value` looks up another setting's value, and
 * `ownOf` the opening's own value for another setting, for a side of the lining that inherits the opening's value
 * for all sides.
 */
export const inheritedSettingValue = (
  setting: InheritedSetting,
  opening: Opening,
  value: (id: string) => SettingValue | undefined = (id) => {
    const other = settingById.get(id);
    return other === undefined ? undefined : inheritedSettingValue(other, opening).value;
  },
  ownOf: (id: string) => SettingValue | undefined = (id) => settingById.get(id)?.own(opening),
): ResolvedSetting => {
  if (setting.allSides) {
    const all = ownOf(setting.allSides);
    if (all !== undefined) {
      return {
        value: all,
        source: { kind: "allSides", ...(setting.allSidesName ? { name: setting.allSidesName } : {}) },
      };
    }
  }
  const inherited = setting.inherit?.(opening);
  if (inherited) return inherited;
  const found = lookUp(setting.scopesFor?.(opening) ?? levelScopes(opening), (scope) =>
    setting.fromDefaults(scope, opening),
  );
  if (found) return found;
  const builtIn = setting.builtIn(value, opening);
  return { value: builtIn.value, source: { kind: "builtIn", ...(builtIn.name ? { name: builtIn.name } : {}) } };
};

/** The value a setting has for an item (or the opening): its own, or else the inherited value. */
export const resolveSetting = (setting: InheritedSetting, opening: Opening, item: SettingTarget): ResolvedSetting => {
  const own = setting.own(settingTarget(setting, opening, item));
  if (own !== undefined) return { value: own, source: { kind: "own" } };
  return inheritedSettingValue(
    setting,
    opening,
    (id) => {
      const other = settingById.get(id);
      return other === undefined ? undefined : resolveSetting(other, opening, item).value;
    },
    (id) => {
      const other = settingById.get(id);
      return other === undefined ? undefined : other.own(settingTarget(other, opening, item));
    },
  );
};

export const windowShape = (window: Window): WindowShape => ({
  windowType: window.windowType,
  liteColumns: window.liteColumns,
  liteRows: window.liteRows,
});
