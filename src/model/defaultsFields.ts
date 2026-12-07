import { WHITE } from "./builtInColours";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import type { LiningSide } from "./json/Document";
import {
  DEFAULT_DOOR_THICKNESS_MM,
  DEFAULT_LINING_THICKNESS_MM,
  liningSides,
  type BevelField,
  type GlazingBarField,
} from "./Opening";
import { inheritedSettings, type InheritedSetting, type SettingSource } from "./openingSettings";
import { Room } from "./Room";
import { Plan } from "./Plan";
import { BUILT_IN_FENCE_COLOUR } from "./Fence";
import {
  BUILT_IN_LINING_COLOUR,
  BUILT_IN_LINING_THICKNESS_MM,
  BUILT_IN_WALL_COLOUR,
  BUILT_IN_WALL_WIDTH_MM,
} from "./Wall";

/**
 * Every setting that a scope of defaults can hold, for the defaults editor. Each is a value at a path in the defaults
 * JSON. Window settings share their ids with the opening editor's inherited settings (`sash.depth` and so on), so the
 * diagrams highlight the same parts for both; the others use their path as their id.
 */

export type DefaultsPage = "general" | "windows";
export type DefaultsSection = "colours" | "walls" | "doors" | "sash" | "glazingBars" | "profiles" | "post" | "lining";

export const defaultsSectionNames: Record<DefaultsSection, string> = {
  colours: "Colours",
  walls: "Walls and ceilings",
  doors: "Doors",
  sash: "Sash",
  glazingBars: "Glazing bars",
  profiles: "Profiles",
  post: "Posts",
  lining: "Lining",
};

export const defaultsPageSections: Record<DefaultsPage, DefaultsSection[]> = {
  general: ["colours", "walls", "doors"],
  windows: ["sash", "glazingBars", "profiles", "post", "lining"],
};

/** The types of wall lining, and their names. */
export const wallLiningTypeOptions = [
  ["none", "None"],
  ["plasterboard", "Plasterboard"],
] as const;

/** What a wall's width covers. */
export const WALL_WIDTH_DESCRIPTION = "The framing only, excluding lining and cladding.";

/** A built-in value: a number, or for a colour field the id of a colour; `name` describes it if there's none. */
type BuiltIn = { value?: number; colour?: string; name?: string };

export type DefaultsField = {
  id: string;
  path: readonly string[];
  section: DefaultsSection;
  group?: string;
  label: string;
  /** A line under the label saying what the value covers. */
  description?: string;
  /** The label used away from the field's section, such as in the list of what a scope sets. */
  overrideLabel: string;
  kind: "colour" | "length" | "choice";
  /** For a choice, its values and their names. */
  options?: readonly (readonly [string, string])[];
  /** Whether zero is allowed for a length; lengths must be finite and not negative. */
  minimum: "positive" | "zero";
  /** Whether a room can set it; rooms only hold what can differ from room to room. */
  room: boolean;
  /** Whether only the plan can set it, as for fences, which belong to the plan. */
  planOnly?: boolean;
  /** For a side of the lining, the path of the same property for all sides, which the side falls back to. */
  allSides?: readonly string[];
  /** The value when no scope sets it; `value` looks up another field's value. */
  builtIn: (value: (id: string) => number | undefined) => BuiltIn;
};

export const defaultsPage = (field: DefaultsField): DefaultsPage =>
  defaultsPageSections.windows.includes(field.section) ? "windows" : "general";

const field = (
  path: string[],
  section: DefaultsSection,
  label: string,
  options: Partial<DefaultsField> & { overrideLabel?: string } = {},
): DefaultsField => ({
  id: path.join("."),
  path,
  section,
  label,
  overrideLabel: label,
  kind: "length",
  minimum: "positive",
  room: false,
  builtIn: () => ({}),
  ...options,
});

const colour = (
  element: string,
  label: string,
  room = false,
  section: DefaultsSection = "colours",
  builtInColour?: string,
) =>
  field([element, "colour"], section, label, {
    kind: "colour",
    room,
    overrideLabel: `${label} colour`,
    builtIn: () => (builtInColour ? { colour: builtInColour } : { name: "none" }),
  });

const bevelPath = (field: BevelField) => {
  const [face, dimension] = field.split(/(?=Bevel)/);
  return [face, `bevel${dimension.slice("Bevel".length)}`];
};

const glazingBarPath = (field: GlazingBarField) =>
  field === "barWidth" ? ["width"] : field === "barDepth" ? ["depth"] : bevelPath(field);

// The window settings, from the opening editor's registry, at their places in the defaults
const windowField = (setting: InheritedSetting): DefaultsField => {
  const { storage } = setting;
  const path =
    storage.kind === "sash"
      ? ["window", "sash", storage.field]
      : storage.kind === "sashBevel"
        ? ["window", "sash", ...bevelPath(storage.field)]
        : storage.kind === "glazingBar"
          ? ["window", "glazingBars", ...glazingBarPath(storage.field)]
          : storage.kind === "post"
            ? ["post", storage.field]
            : [];
  return {
    id: setting.id,
    path,
    section: setting.section as DefaultsSection,
    ...(setting.group ? { group: setting.group } : {}),
    label: setting.label,
    overrideLabel: setting.overrideLabel,
    kind: "length",
    minimum: setting.minimum,
    room: false,
    builtIn: (value) => {
      const builtIn = setting.builtIn(value);
      return { ...builtIn, value: typeof builtIn.value === "number" ? builtIn.value : undefined };
    },
  };
};

const liningFields = (side?: LiningSide): DefaultsField[] => {
  const group = side ? side[0].toUpperCase() + side.slice(1) : "All sides";
  const prefix = side ? ["openingLining", side] : ["openingLining"];
  const sideLabel = side ? `${side} opening lining` : "Opening lining";
  const options = (property: string, builtIn: BuiltIn) => ({
    group,
    minimum: "zero" as const,
    ...(side ? { allSides: ["openingLining", property] } : {}),
    builtIn: () => builtIn,
  });
  return [
    field([...prefix, "colour"], "lining", "Colour", {
      ...options("colour", { colour: WHITE }),
      kind: "colour",
      overrideLabel: `${sideLabel} colour`,
    }),
    field([...prefix, "thickness"], "lining", "Thickness", {
      ...options("thickness", { value: DEFAULT_LINING_THICKNESS_MM }),
      overrideLabel: `${sideLabel} thickness`,
    }),
    field([...prefix, "interiorProjection"], "lining", "Interior projection", {
      ...options("interiorProjection", { value: 0 }),
      overrideLabel: `${sideLabel} interior projection`,
    }),
    field([...prefix, "exteriorProjection"], "lining", "Exterior projection", {
      ...options("exteriorProjection", { value: 0 }),
      overrideLabel: `${sideLabel} exterior projection`,
    }),
  ];
};

// Window and post lengths; door thickness is on the General page, and colours and the lining have fields of their own
const windowSettings = inheritedSettings.filter(
  (setting) => setting.kind === "length" && (setting.itemKind === "window" || setting.itemKind === "post"),
);

export const defaultsFields: readonly DefaultsField[] = [
  colour("exteriorWall", "Exterior wall"),
  colour("interiorWall", "Interior wall", true),
  colour("ceiling", "Ceiling", true, "colours", WHITE),
  colour("roof", "Roof"),
  { ...colour("fence", "Fence", false, "colours", BUILT_IN_FENCE_COLOUR), planOnly: true },
  { ...colour("door.exterior", "Exterior door face", false, "colours", WHITE), path: ["door", "exterior", "colour"] },
  { ...colour("door.interior", "Interior door face", false, "colours", WHITE), path: ["door", "interior", "colour"] },
  colour("exteriorTrim", "Exterior trim", false, "colours", WHITE),
  colour("interiorTrim", "Interior trim", true, "colours", WHITE),
  field(["wall", "timberFramed", "width"], "walls", "Framing width", {
    group: "Timber-framed walls",
    overrideLabel: "Timber framing width",
    description: WALL_WIDTH_DESCRIPTION,
    builtIn: () => ({ value: BUILT_IN_WALL_WIDTH_MM.timberFramed }),
  }),
  {
    ...colour("wall.timberFramed", "Framing", false, "walls", BUILT_IN_WALL_COLOUR.timberFramed),
    label: "Framing colour",
    path: ["wall", "timberFramed", "colour"],
    group: "Timber-framed walls",
    overrideLabel: "Timber framing colour",
    description: "Seen where nothing covers the framing, such as when wall linings are hidden.",
  },
  field(["interiorWall", "lining", "type"], "walls", "Type", {
    group: "Interior wall lining",
    kind: "choice",
    options: wallLiningTypeOptions,
    room: true,
    overrideLabel: "Wall lining",
    builtIn: () => ({ name: "None" }),
  }),
  field(["interiorWall", "lining", "plasterboard", "thickness"], "walls", "Plasterboard thickness", {
    group: "Interior wall lining",
    room: true,
    builtIn: () => ({ value: BUILT_IN_LINING_THICKNESS_MM.plasterboard }),
  }),
  {
    ...colour("interiorWall.lining.plasterboard", "Plasterboard", true, "walls", BUILT_IN_LINING_COLOUR.plasterboard),
    label: "Plasterboard colour",
    path: ["interiorWall", "lining", "plasterboard", "colour"],
    group: "Interior wall lining",
    description: "Seen where the plasterboard isn't painted.",
  },
  // Without a ceiling height, the level's total height or 2400 is used
  field(["ceiling", "height"], "walls", "Ceiling height", {
    group: "Ceilings",
    builtIn: () => ({ value: 2400, name: "level height, or 2400" }),
  }),
  field(["door", "thickness"], "doors", "Door thickness", { builtIn: () => ({ value: DEFAULT_DOOR_THICKNESS_MM }) }),
  { ...colour("window.sash", "Sash", false, "sash", WHITE), path: ["window", "sash", "colour"], group: "Colour" },
  ...windowSettings.filter((setting) => setting.section === "sash").map(windowField),
  {
    ...colour("window.glazingBars", "Glazing bar", false, "glazingBars"),
    label: "Glazing bar colour",
    path: ["window", "glazingBars", "colour"],
    builtIn: () => ({ name: "sash colour" }),
  },
  ...windowSettings
    .filter((setting) => setting.section === "glazingBars" || setting.section === "profiles")
    .map(windowField),
  {
    ...colour("post", "Colour", false, "post"),
    overrideLabel: "Post colour",
    builtIn: () => ({ name: "lining colour" }),
  },
  ...windowSettings.filter((setting) => setting.section === "post").map(windowField),
  ...liningFields(),
  ...liningSides.flatMap(liningFields),
];

export const defaultsFieldById = new Map(defaultsFields.map((candidate) => [candidate.id, candidate]));

export const isRoomOwner = (owner: DefaultsOwner): owner is Room => owner instanceof Room;

/** The fields a scope can hold: everything, or for a room only what can differ between rooms. */
export const ownerFields = (owner: DefaultsOwner) =>
  isRoomOwner(owner)
    ? defaultsFields.filter((candidate) => candidate.room)
    : owner instanceof Plan
      ? defaultsFields
      : defaultsFields.filter((candidate) => !candidate.planOnly);

export const readDefault = (defaults: object | undefined, path: readonly string[]): string | number | undefined => {
  let value: unknown = defaults;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === "string" || typeof value === "number" ? value : undefined;
};

/**
 * Sets or, given undefined, removes the value at a path, removing any objects left empty. Returns undefined when
 * nothing is left.
 */
export const writeDefault = <T extends object>(
  defaults: T | undefined,
  path: readonly string[],
  value: string | number | undefined,
): T | undefined => {
  const root = structuredClone(defaults ?? {}) as Record<string, unknown>;
  const parents: Record<string, unknown>[] = [root];
  for (const key of path.slice(0, -1)) {
    const parent = parents.at(-1)!;
    const next = parent[key];
    const child = typeof next === "object" && next !== null ? (next as Record<string, unknown>) : {};
    parent[key] = child;
    parents.push(child);
  }
  const last = path.at(-1)!;
  if (value === undefined) delete parents.at(-1)![last];
  else parents.at(-1)![last] = value;
  for (let index = path.length - 2; index >= 0; index--) {
    const child = parents[index + 1];
    if (Object.keys(child).length === 0) delete parents[index][path[index]];
  }
  return Object.keys(root).length === 0 ? undefined : (root as T);
};

/** How many values a scope sets. */
export const countDefaults = (defaults: object | undefined): number =>
  defaults === undefined
    ? 0
    : Object.values(defaults).reduce<number>(
        (sum, value) => sum + (typeof value === "object" && value !== null ? countDefaults(value) : 1),
        0,
      );

export type ResolvedDefault = { value: string | number | undefined; source: SettingSource };

/**
 * The value a field takes from the given scopes, nearest first, or its built-in value. A side of the lining uses the
 * value set for that side, then the value for all sides, in each scope. `ownAllSides` is the scope being edited, whose
 * all-sides value a side inherits before any further scope.
 */
export const resolveDefaultField = (
  candidate: DefaultsField,
  scopes: DefaultsScopes,
  names: readonly string[],
  owners: readonly DefaultsOwner[],
  value: (id: string) => number | undefined,
  ownScope?: { defaults: object | undefined; name: string; owner: DefaultsOwner },
): ResolvedDefault => {
  if (ownScope && candidate.allSides) {
    const found = readDefault(ownScope.defaults, candidate.allSides);
    if (found !== undefined) {
      return { value: found, source: { kind: "defaults", name: `${ownScope.name}, all sides`, owner: ownScope.owner } };
    }
  }
  for (const [index, scope] of scopes.entries()) {
    const found =
      readDefault(scope, candidate.path) ?? (candidate.allSides ? readDefault(scope, candidate.allSides) : undefined);
    if (found !== undefined) {
      const owner = owners[index];
      return {
        value: found,
        source: { kind: "defaults", name: names[index] ?? "Defaults", ...(owner ? { owner } : {}) },
      };
    }
  }
  const builtIn = candidate.builtIn(value);
  return {
    value: builtIn.colour ?? builtIn.value,
    source: { kind: "builtIn", ...(builtIn.name ? { name: builtIn.name } : {}) },
  };
};
