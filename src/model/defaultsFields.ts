import { WHITE } from "./builtInColours";
import { BUILT_IN_MEMBER_WIDTH_MM } from "./glazedFrame";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import type { LiningSide, MaterialType } from "./json/Document";
import {
  DEFAULT_DOOR_THICKNESS_MM,
  DEFAULT_LINING_THICKNESS_MM,
  liningSides,
  type BevelField,
  type GlazingBarField,
} from "./Opening";
import {
  BUILT_IN_CEILING_LINING_COLOUR,
  BUILT_IN_CEILING_LINING_THICKNESS_MM,
  BUILT_IN_DECKING_COLOUR,
  BUILT_IN_DECKING_THICKNESS_MM,
  BUILT_IN_FLOOR_COVERING_COLOUR,
  BUILT_IN_FLOOR_COVERING_THICKNESS_MM,
  BUILT_IN_JOISTS,
  BUILT_IN_SLAB,
} from "./levelStructure";
import {
  doorGlazingTypeOptions,
  inheritedSettings,
  type InheritedSetting,
  type SettingSource,
} from "./openingSettings";
import { BUILT_IN_COLOUR_TEMPERATURE, BUILT_IN_LIGHT_LUMENS, COLOUR_TEMPERATURE_RANGE } from "./Light";
import { BUILT_IN_TOLERANCE_MM } from "./Measurement";
import { Room } from "./Room";
import { Plan } from "./Plan";
import { BUILT_IN_FENCE_COLOUR } from "./Fence";
import { BUILT_IN_CORNICE_MM, BUILT_IN_SKIRTING_MM } from "./interiorTrim";
import { BUILT_IN_PROFILED_METAL_CLADDING, BUILT_IN_WEATHERBOARD } from "./cladding";
import { BUILT_IN_PROFILED_METAL_SHEET } from "./profiledMetal";
import {
  BUILT_IN_EAVES_OVERHANG_MM,
  BUILT_IN_GABLE_OVERHANG_MM,
  BUILT_IN_ROOF_PITCH_DEGREES,
  BUILT_IN_ROOFING_COLOUR,
  BUILT_IN_FASCIA_DEPTH_MM,
  BUILT_IN_FASCIA_THICKNESS_MM,
  BUILT_IN_ROOF_TRIM_COLOUR,
  BUILT_IN_GUTTER_HEIGHT_MM,
  BUILT_IN_GUTTER_WIDTH_MM,
  BUILT_IN_SOFFIT_LIP_MM,
  BUILT_IN_FRAMING_COLOUR,
  BUILT_IN_PURLINS,
  BUILT_IN_TRUSSES,
  BUILT_IN_POLYCARBONATE_THICKNESS_MM,
  BUILT_IN_POLYCARBONATE_COLOUR,
  BUILT_IN_GLAZING_BAR_CENTRES_MM,
  BUILT_IN_GLAZING_BAR_WIDTH_MM,
  BUILT_IN_GLAZING_BAR_DEPTH_MM,
  BUILT_IN_GLAZING_BAR_COLOUR,
  Roof,
} from "./Roof";
import {
  BUILT_IN_LINING_COLOUR,
  BUILT_IN_LINING_THICKNESS_MM,
  BUILT_IN_BLOCKING_ROWS,
  BUILT_IN_STUD_CENTRE_SPACING_MM,
  BUILT_IN_WALL_COLOUR,
  BUILT_IN_WALL_WIDTH_MM,
} from "./Wall";

/**
 * Every setting that a scope of defaults can hold, for the defaults editor. Each is a value at a path in the defaults
 * JSON. Window settings share their ids with the opening editor's inherited settings (`sash.depth` and so on), so the
 * diagrams highlight the same parts for both; the others use their path as their id.
 */

export type DefaultsPage = "general" | "windows";
export type DefaultsSection =
  | "walls"
  | "cladding"
  | "ceiling"
  | "floor"
  | "trim"
  | "roof"
  | "framing"
  | "doors"
  | "fences"
  | "lights"
  | "measurements"
  | "sash"
  | "glazingBars"
  | "profiles"
  | "post"
  | "lining";

/**
 * The sections' names. An item's own window uses the same sections, in the same order, so that a setting is in the same
 * place wherever it is set; `itemSectionNames` gives the names that read better for one item.
 */
export const defaultsSectionNames: Record<DefaultsSection, string> = {
  walls: "Walls",
  cladding: "Cladding",
  ceiling: "Ceilings",
  floor: "Floors",
  trim: "Trim",
  roof: "Roof",
  framing: "Roof framing",
  doors: "Doors",
  fences: "Fences",
  lights: "Lights",
  measurements: "Measurements",
  sash: "Sash",
  glazingBars: "Glazing bars",
  profiles: "Profiles",
  post: "Posts",
  lining: "Lining",
};

export const defaultsPageSections: Record<DefaultsPage, DefaultsSection[]> = {
  general: [
    "walls",
    "cladding",
    "ceiling",
    "floor",
    "trim",
    "roof",
    "framing",
    "doors",
    "lights",
    "fences",
    "measurements",
  ],
  windows: ["sash", "glazingBars", "profiles", "post", "lining"],
};

/** Names of sections in a room's or roof's own window, where they differ from the defaults editor's. */
export const itemSectionNames: Partial<Record<DefaultsSection, string>> = {
  ceiling: "Ceiling",
  floor: "Floor",
  // Its shape is a section of its own there, with its edges
  roof: "Roofing and trim",
  framing: "Framing",
};

/** The types of wall lining, and their names. */
export const wallLiningTypeOptions = [
  ["none", "None"],
  ["plasterboard", "Plasterboard"],
] as const;

/** The types of wall cladding, and their names. */
export const wallCladdingTypeOptions = [
  ["none", "None"],
  ["weatherboard", "Weatherboards"],
  ["profiledMetal", "Profiled metal"],
] as const;

/** The sections of weatherboards, and their names. */
export const weatherboardProfileOptions = [["bevelBack", "Bevel-back"]] as const;

/** The sections of profiled metal sheet, and their names. */
export const profiledMetalProfileOptions = [["corrugate", "Corrugated"]] as const;

/** The ways profiled metal cladding can run, and their names. */
export const profiledMetalDirectionOptions = [
  ["vertical", "Vertical"],
  ["horizontal", "Horizontal"],
] as const;

/** The types of ceiling lining, and their names. */
export const ceilingLiningTypeOptions = [
  ["none", "None"],
  ["plasterboard", "Plasterboard"],
] as const;

/** The types of floor covering, and their names. */
export const floorCoveringTypeOptions = [
  ["none", "None"],
  ["carpet", "Carpet"],
  ["vinyl", "Vinyl"],
] as const;

/** The types of floor structure, and their names. */
export const floorStructureTypeOptions = [
  ["none", "None"],
  ["joists", "Joists"],
  ["slab", "Concrete slab"],
] as const;

/** The types of decking on joists, and their names. */
export const deckingTypeOptions = [
  ["none", "None"],
  ["particleboard", "Particleboard"],
  ["plywood", "Plywood"],
] as const;

/** The shapes of a trim element's section, and their names. */
export const trimProfileTypeOptions = [
  ["none", "None"],
  ["bevelled", "Bevelled"],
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
  /**
   * A length is in millimetres; an angle is in degrees, from 0 up to 180; a count is a whole number from 0; lumens and
   * kelvin are numbers in those units, within `range` if given. A choice of `booleanOptions` is stored as true or false.
   */
  kind: "colour" | "length" | "angle" | "count" | "choice" | "lumens" | "kelvin";
  /**
   * For what a covering looks like, the type of material it can be instead of a colour. The path is the colour's, and
   * a value naming a material is one that `materialValue` gives.
   */
  materialType?: MaterialType;
  /** For lumens or kelvin, the least and greatest values allowed. */
  range?: { min: number; max: number };
  /** For a choice, its values and their names. */
  options?: readonly (readonly [string, string])[];
  /** Whether zero is allowed for a length or an angle; lengths must be finite and not negative. */
  minimum: "positive" | "zero";
  /** For an angle, the degrees it must be less than, if not 180. */
  maximumAngle?: number;
  /** Whether a room can set it; rooms only hold what can differ from room to room. */
  room: boolean;
  /** Whether a room can set it when it makes faces exterior: an outdoor room or an attic space. */
  exteriorRoom?: boolean;
  /** Whether a room that makes faces exterior, an outdoor room or an attic space, can't set it. */
  indoorRoom?: boolean;
  /** Whether only the plan can set it, as for fences, which belong to the plan. */
  planOnly?: boolean;
  /** Whether only a room can set it, as for a room's floor being lower than its level's. */
  roomOnly?: boolean;
  /**
   * For a side of the lining, the path of the same property for all sides, which the side falls back to within each
   * scope; likewise for a trim element's colour, the colour of all interior trim.
   */
  allSides?: readonly string[];
  /** What `allSides` covers, in the name of where a value comes from; by default "all sides". */
  allSidesName?: string;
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

const colour = (element: string, label: string, room = false, section: DefaultsSection, builtInColour?: string) =>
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

// Where a window, post or door glazing length from the opening editor's registry is in the defaults
const settingPath = ({ storage }: InheritedSetting): string[] => {
  switch (storage.kind) {
    case "sash":
      return ["window", "sash", storage.field];
    case "sashBevel":
      return ["window", "sash", ...bevelPath(storage.field)];
    case "glazingBar":
      return ["window", "glazingBars", ...glazingBarPath(storage.field)];
    case "post":
      return ["post", storage.field];
    case "doorGlazing":
      return ["door", "glazing", storage.field];
    case "doorGlazingBevel":
      return ["door", "glazing", ...bevelPath(storage.field)];
    case "doorGlazingBar":
      return ["door", "glazing", "glazingBars", ...glazingBarPath(storage.field)];
    default:
      return [];
  }
};

// The window, post and door glazing lengths, from the opening editor's registry, at their places in the defaults.
// Door glazing goes in the doors section, with its bars in a group of their own.
const windowField = (setting: InheritedSetting): DefaultsField => {
  const door = setting.itemKind === "door";
  const group = setting.group ?? (door ? "Glazing bars" : undefined);
  return {
    id: setting.id,
    path: settingPath(setting),
    section: door ? "doors" : (setting.section as DefaultsSection),
    ...(group ? { group } : {}),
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
// The lengths of glazed doors
const doorGlazingSettings = inheritedSettings.filter(
  (setting) => setting.kind === "length" && setting.itemKind === "door" && setting.storage.kind !== "doorThickness",
);

/** The options of a choice stored as true or false, which are read as these strings. */
export const booleanOptions = [
  ["true", "On"],
  ["false", "Off"],
] as const;

/** The types of soffit, and their names. */
export const soffitTypeOptions = [
  ["level", "Level"],
  ["none", "None"],
] as const;

/** The shapes of gutter, and their names. */
export const gutterTypeOptions = [
  ["none", "None"],
  ["ogee", "Ogee"],
  ["quarterRound", "Quarter round"],
  ["box", "Box"],
] as const;

/** What a roof can be framed with, and their names. */
export const roofFramingTypeOptions = [
  ["none", "None"],
  ["trusses", "Trusses"],
] as const;

/** The types of purlin, and their names. */
export const purlinTypeOptions = [
  ["none", "None"],
  ["timber", "Timber"],
] as const;

/** What a glazed wall's frame can be made of, and their names. */
export const glazedMaterialOptions = [
  ["aluminium", "Aluminium"],
  ["timber", "Timber"],
] as const;

/** The types of roofing, and their names. */
export const roofingTypeOptions = [
  ["none", "None"],
  ["profiledMetal", "Profiled metal"],
  ["polycarbonate", "Polycarbonate"],
] as const;

export const defaultsFields: readonly DefaultsField[] = [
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
  field(["wall", "timberFramed", "studCentreSpacing"], "walls", "Stud centres", {
    group: "Timber-framed walls",
    overrideLabel: "Stud centres",
    description: "From one stud's centre to the next, counted from the start of the wall.",
    builtIn: () => ({ value: BUILT_IN_STUD_CENTRE_SPACING_MM }),
  }),
  field(["wall", "timberFramed", "blockingRows"], "walls", "Blocking rows", {
    group: "Timber-framed walls",
    kind: "count",
    minimum: "zero",
    overrideLabel: "Blocking rows",
    description: "Rows of blocking (dwangs or noggings) between the studs, evenly spaced; 0 for none.",
    builtIn: () => ({ value: BUILT_IN_BLOCKING_ROWS }),
  }),
  field(["wall", "glazed", "material"], "walls", "Frame material", {
    group: "Glazed walls",
    kind: "choice",
    options: glazedMaterialOptions,
    overrideLabel: "Glazed frame material",
    description: "What a glazed wall's frame is made of, which decides the built-in member width.",
    builtIn: () => ({ name: "Aluminium" }),
  }),
  field(["wall", "glazed", "width"], "walls", "Frame depth", {
    group: "Glazed walls",
    overrideLabel: "Glazed frame depth",
    description: "How deep a glazed wall's frame is through the wall.",
    builtIn: () => ({ value: BUILT_IN_WALL_WIDTH_MM.glazed }),
  }),
  {
    ...colour("wall.glazed", "Frame", false, "walls", BUILT_IN_WALL_COLOUR.glazed),
    label: "Frame colour",
    path: ["wall", "glazed", "colour"],
    group: "Glazed walls",
    overrideLabel: "Glazed frame colour",
    description: "Its doors and sashes take it too, unless they set their own.",
  },
  field(["wall", "glazed", "memberWidth"], "walls", "Member width", {
    group: "Glazed walls",
    overrideLabel: "Glazed frame member width",
    description:
      "The width on the face of a glazed wall's sill, head, jambs, mullions and transoms; unless set, 50mm for aluminium and 65mm for timber.",
    // For timber frames, it is 65mm
    builtIn: () => ({ value: BUILT_IN_MEMBER_WIDTH_MM.aluminium }),
  }),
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
  {
    ...colour("interiorWall", "Paint", true, "walls"),
    group: "Interior wall lining",
    overrideLabel: "Interior wall colour",
    description: "The paint on the lining, or on the framing where there's none.",
  },
  field(["exteriorWall", "cladding", "type"], "cladding", "Type", {
    kind: "choice",
    options: wallCladdingTypeOptions,
    exteriorRoom: true,
    overrideLabel: "Wall cladding",
    description: "On exterior faces: outside, or against an outdoor room or attic space.",
    builtIn: () => ({ name: "None" }),
  }),
  {
    ...colour("exteriorWall", "Paint", false, "cladding"),
    exteriorRoom: true,
    overrideLabel: "Exterior wall colour",
    description: "The paint on the cladding, or on the framing where there's none.",
  },
  field(["exteriorWall", "cladding", "weatherboard", "profile"], "cladding", "Weatherboard profile", {
    group: "Weatherboards",
    kind: "choice",
    options: weatherboardProfileOptions,
    exteriorRoom: true,
    description: "The section of each board.",
    builtIn: () => ({ name: "Bevel-back" }),
  }),
  field(["exteriorWall", "cladding", "weatherboard", "cover"], "cladding", "Weatherboard cover", {
    group: "Weatherboards",
    exteriorRoom: true,
    description: "The height of each course: the spacing of the boards' bottom edges.",
    builtIn: () => ({ value: BUILT_IN_WEATHERBOARD.cover }),
  }),
  field(["exteriorWall", "cladding", "weatherboard", "thickness"], "cladding", "Weatherboard thickness", {
    group: "Weatherboards",
    exteriorRoom: true,
    description: "How far a board's bottom edge stands out from the back of the cladding.",
    builtIn: () => ({ value: BUILT_IN_WEATHERBOARD.thickness }),
  }),
  field(["exteriorWall", "cladding", "weatherboard", "topThickness"], "cladding", "Weatherboard top thickness", {
    group: "Weatherboards",
    minimum: "zero",
    exteriorRoom: true,
    description: "How far its face stands out where it goes under the board above; no more than the thickness.",
    builtIn: () => ({ value: BUILT_IN_WEATHERBOARD.topThickness }),
  }),
  field(["exteriorWall", "cladding", "weatherboard", "cavity"], "cladding", "Weatherboard cavity", {
    group: "Weatherboards",
    minimum: "zero",
    exteriorRoom: true,
    description: "The gap behind the boards, made by battens; 0 when fixed directly to the framing.",
    builtIn: () => ({ value: BUILT_IN_WEATHERBOARD.cavity }),
  }),
  field(["exteriorWall", "cladding", "weatherboard", "colour"], "cladding", "Weatherboard colour", {
    group: "Weatherboards",
    kind: "colour",
    exteriorRoom: true,
    description: "Seen where the boards aren't painted.",
    builtIn: () => ({ colour: BUILT_IN_WEATHERBOARD.colour }),
  }),
  field(["exteriorWall", "cladding", "profiledMetal", "profile"], "cladding", "Sheet profile", {
    group: "Profiled metal",
    kind: "choice",
    options: profiledMetalProfileOptions,
    exteriorRoom: true,
    description: "The section of the sheet.",
    builtIn: () => ({ name: "Corrugated" }),
  }),
  field(["exteriorWall", "cladding", "profiledMetal", "direction"], "cladding", "Sheet direction", {
    group: "Profiled metal",
    kind: "choice",
    options: profiledMetalDirectionOptions,
    exteriorRoom: true,
    description: "Which way the corrugations run: up the wall or along it.",
    builtIn: () => ({ name: "Vertical" }),
  }),
  field(["exteriorWall", "cladding", "profiledMetal", "pitch"], "cladding", "Sheet pitch", {
    group: "Profiled metal",
    exteriorRoom: true,
    description: "The spacing of the crests.",
    builtIn: () => ({ value: BUILT_IN_PROFILED_METAL_SHEET.pitch }),
  }),
  field(["exteriorWall", "cladding", "profiledMetal", "depth"], "cladding", "Sheet depth", {
    group: "Profiled metal",
    exteriorRoom: true,
    description: "From the bottom of a trough to the top of a crest.",
    builtIn: () => ({ value: BUILT_IN_PROFILED_METAL_SHEET.depth }),
  }),
  field(["exteriorWall", "cladding", "profiledMetal", "cavity"], "cladding", "Sheet cavity", {
    group: "Profiled metal",
    minimum: "zero",
    exteriorRoom: true,
    description: "The gap behind the sheet, made by battens; 0 when fixed directly to the framing.",
    builtIn: () => ({ value: BUILT_IN_PROFILED_METAL_CLADDING.cavity }),
  }),
  field(["exteriorWall", "cladding", "profiledMetal", "colour"], "cladding", "Sheet colour", {
    group: "Profiled metal",
    kind: "colour",
    exteriorRoom: true,
    description: "Seen where the sheet isn't painted.",
    builtIn: () => ({ colour: BUILT_IN_PROFILED_METAL_CLADDING.colour }),
  }),
  field(["roof", "pitch"], "roof", "Pitch", {
    group: "Shape",
    kind: "angle",
    maximumAngle: 90,
    overrideLabel: "Roof pitch",
    description: "Degrees above level, for sloped edges. A roof and each of its edges can set their own.",
    builtIn: () => ({ value: BUILT_IN_ROOF_PITCH_DEGREES }),
  }),
  field(["roof", "eavesOverhang"], "roof", "Eaves overhang", {
    group: "Shape",
    minimum: "zero",
    description: "From the wall cladding's face out to the edge of the roof, along sloped edges.",
    builtIn: () => ({ value: BUILT_IN_EAVES_OVERHANG_MM }),
  }),
  field(["roof", "gableOverhang"], "roof", "Verge overhang", {
    group: "Shape",
    minimum: "zero",
    overrideLabel: "Roof verge overhang",
    description: "From the wall cladding's face out to the edge of the roof, along gable ends.",
    builtIn: () => ({ value: BUILT_IN_GABLE_OVERHANG_MM }),
  }),
  field(["roof", "roofing", "type"], "roof", "Type", {
    group: "Roofing",
    kind: "choice",
    options: roofingTypeOptions,
    overrideLabel: "Roofing",
    builtIn: () => ({ name: "Profiled metal" }),
  }),
  {
    ...colour("roof", "Paint", false, "roof"),
    group: "Roofing",
    overrideLabel: "Roof colour",
    description: "The paint on the roofing.",
  },
  field(["roof", "roofing", "profiledMetal", "profile"], "roof", "Sheet profile", {
    group: "Profiled metal",
    kind: "choice",
    options: profiledMetalProfileOptions,
    overrideLabel: "Roofing sheet profile",
    description: "The section of the sheet, whose corrugations run down the roof.",
    builtIn: () => ({ name: "Corrugated" }),
  }),
  field(["roof", "roofing", "profiledMetal", "pitch"], "roof", "Sheet pitch", {
    group: "Profiled metal",
    overrideLabel: "Roofing sheet pitch",
    description: "The spacing of the crests.",
    builtIn: () => ({ value: BUILT_IN_PROFILED_METAL_SHEET.pitch }),
  }),
  field(["roof", "roofing", "profiledMetal", "depth"], "roof", "Sheet depth", {
    group: "Profiled metal",
    overrideLabel: "Roofing sheet depth",
    description: "From the bottom of a trough to the top of a crest.",
    builtIn: () => ({ value: BUILT_IN_PROFILED_METAL_SHEET.depth }),
  }),
  field(["roof", "roofing", "profiledMetal", "colour"], "roof", "Sheet colour", {
    group: "Profiled metal",
    kind: "colour",
    overrideLabel: "Roofing sheet colour",
    description: "Seen where the roof isn't painted.",
    builtIn: () => ({ colour: BUILT_IN_ROOFING_COLOUR }),
  }),
  field(["roof", "roofing", "polycarbonate", "thickness"], "roof", "Sheet thickness", {
    group: "Polycarbonate",
    overrideLabel: "Polycarbonate sheet thickness",
    description: "Twin-wall polycarbonate, on aluminium glazing bars down the slope.",
    builtIn: () => ({ value: BUILT_IN_POLYCARBONATE_THICKNESS_MM }),
  }),
  field(["roof", "roofing", "polycarbonate", "colour"], "roof", "Sheet colour", {
    group: "Polycarbonate",
    kind: "colour",
    overrideLabel: "Polycarbonate sheet colour",
    description: "Its tint. It isn't painted.",
    builtIn: () => ({ colour: BUILT_IN_POLYCARBONATE_COLOUR }),
  }),
  field(["roof", "roofing", "polycarbonate", "bars", "centreSpacing"], "roof", "Bar centres", {
    group: "Polycarbonate",
    overrideLabel: "Glazing bar centres",
    description:
      "The most the bars are apart, centre to centre; they're spaced evenly across each plane, edge to edge.",
    builtIn: () => ({ value: BUILT_IN_GLAZING_BAR_CENTRES_MM }),
  }),
  field(["roof", "roofing", "polycarbonate", "bars", "width"], "roof", "Bar width", {
    group: "Polycarbonate",
    overrideLabel: "Glazing bar width",
    builtIn: () => ({ value: BUILT_IN_GLAZING_BAR_WIDTH_MM }),
  }),
  field(["roof", "roofing", "polycarbonate", "bars", "depth"], "roof", "Bar depth", {
    group: "Polycarbonate",
    overrideLabel: "Glazing bar depth",
    description: "Under the sheet. Walls under the roof stop at the bars' underside.",
    builtIn: () => ({ value: BUILT_IN_GLAZING_BAR_DEPTH_MM }),
  }),
  field(["roof", "roofing", "polycarbonate", "bars", "colour"], "roof", "Bar colour", {
    group: "Polycarbonate",
    kind: "colour",
    overrideLabel: "Glazing bar colour",
    builtIn: () => ({ colour: BUILT_IN_GLAZING_BAR_COLOUR }),
  }),
  field(["roof", "fascia", "depth"], "roof", "Fascia depth", {
    group: "Fascia",
    description: "The height of the fascia along the eaves, and of the barge boards along the verges.",
    builtIn: () => ({ value: BUILT_IN_FASCIA_DEPTH_MM }),
  }),
  field(["roof", "fascia", "thickness"], "roof", "Fascia thickness", {
    group: "Fascia",
    builtIn: () => ({ value: BUILT_IN_FASCIA_THICKNESS_MM }),
  }),
  field(["roof", "fascia", "colour"], "roof", "Fascia colour", {
    group: "Fascia",
    kind: "colour",
    description: "Of the fascia and barge boards.",
    allSides: ["exteriorTrim", "colour"],
    allSidesName: "exterior trim",
    builtIn: () => ({ colour: BUILT_IN_ROOF_TRIM_COLOUR }),
  }),
  field(["roof", "soffit", "type"], "roof", "Soffit", {
    group: "Soffit",
    kind: "choice",
    options: soffitTypeOptions,
    description: "Level lines the eaves level, and the verges along their rake; none leaves them open.",
    builtIn: () => ({ name: "Level" }),
  }),
  field(["roof", "soffit", "height"], "roof", "Soffit height", {
    group: "Soffit",
    description:
      "From the floor of the roof's level to the eaves soffit's underside. It sets the eaves height of a roof without its own. Blank places the soffit down from the eaves.",
    builtIn: () => ({ name: "automatic" }),
  }),
  field(["roof", "soffit", "lip"], "roof", "Soffit lip", {
    group: "Soffit",
    minimum: "zero",
    description: "How far the fascia and barge boards come down below the soffit.",
    builtIn: () => ({ value: BUILT_IN_SOFFIT_LIP_MM }),
  }),
  field(["roof", "soffit", "colour"], "roof", "Soffit colour", {
    group: "Soffit",
    kind: "colour",
    allSides: ["exteriorTrim", "colour"],
    allSidesName: "exterior trim",
    builtIn: () => ({ colour: BUILT_IN_ROOF_TRIM_COLOUR }),
  }),
  field(["roof", "gutter", "type"], "roof", "Gutters", {
    group: "Gutters",
    kind: "choice",
    options: gutterTypeOptions,
    description: "The shape of the gutters along the eaves, seen from their end.",
    builtIn: () => ({ name: "Ogee" }),
  }),
  field(["roof", "gutter", "width"], "roof", "Gutter width", {
    group: "Gutters",
    description: "How far the gutters reach out from the fascia.",
    builtIn: () => ({ value: BUILT_IN_GUTTER_WIDTH_MM }),
  }),
  field(["roof", "gutter", "height"], "roof", "Gutter height", {
    group: "Gutters",
    description: "From the gutters' underside to their rim.",
    builtIn: () => ({ value: BUILT_IN_GUTTER_HEIGHT_MM }),
  }),
  field(["roof", "gutter", "colour"], "roof", "Gutter colour", {
    group: "Gutters",
    kind: "colour",
    allSides: ["exteriorTrim", "colour"],
    allSidesName: "exterior trim",
    builtIn: () => ({ colour: BUILT_IN_ROOF_TRIM_COLOUR }),
  }),
  field(["roof", "framing", "type"], "framing", "Framing", {
    group: "Framing",
    kind: "choice",
    options: roofFramingTypeOptions,
    overrideLabel: "Roof framing",
    description: "The timber that holds the roof up. In 3D, hide the roofs to see it.",
    builtIn: () => ({ name: "None" }),
  }),
  field(["roof", "framing", "colour"], "framing", "Framing colour", {
    group: "Framing",
    kind: "colour",
    overrideLabel: "Roof framing colour",
    builtIn: () => ({ colour: BUILT_IN_FRAMING_COLOUR }),
  }),
  field(["roof", "framing", "trusses", "centreSpacing"], "framing", "Truss centres", {
    group: "Trusses",
    description: "From one truss's centre to the next, set out from a gable's wall or a hip end's girder.",
    builtIn: () => ({ value: BUILT_IN_TRUSSES.centreSpacing }),
  }),
  field(["roof", "framing", "trusses", "direction"], "framing", "Truss direction", {
    group: "Trusses",
    kind: "angle",
    minimum: "zero",
    description: "Degrees anticlockwise from the plan's x axis, which points right. Blank is across the longest ridge.",
    builtIn: () => ({ name: "automatic" }),
  }),
  field(["roof", "framing", "trusses", "thickness"], "framing", "Truss thickness", {
    group: "Trusses",
    description: "Seen from above.",
    builtIn: () => ({ value: BUILT_IN_TRUSSES.thickness }),
  }),
  field(["roof", "framing", "trusses", "chordDepth"], "framing", "Truss chord depth", {
    group: "Trusses",
    description: "The chords are the timbers along the top and bottom of a truss.",
    builtIn: () => ({ value: BUILT_IN_TRUSSES.chordDepth }),
  }),
  field(["roof", "framing", "trusses", "webDepth"], "framing", "Truss web depth", {
    group: "Trusses",
    description: "The webs are the timbers between the chords.",
    builtIn: () => ({ value: BUILT_IN_TRUSSES.webDepth }),
  }),
  field(["roof", "framing", "trusses", "hipGirderDistance"], "framing", "Hip girder distance", {
    group: "Trusses",
    description: "At a hip end, from the outside of the end wall's framing to the double truss that carries the hip.",
    builtIn: () => ({ value: BUILT_IN_TRUSSES.hipGirderDistance }),
  }),
  field(["roof", "framing", "purlins", "type"], "framing", "Purlins", {
    group: "Purlins",
    kind: "choice",
    options: purlinTypeOptions,
    description: "Timbers across the trusses, under the roofing. Tile battens are smaller and closer.",
    builtIn: () => ({ name: "Timber" }),
  }),
  field(["roof", "framing", "purlins", "centreSpacing"], "framing", "Purlin centres", {
    group: "Purlins",
    description: "The most they are apart down the slope; they're spaced evenly from the eaves to the ridge.",
    builtIn: () => ({ value: BUILT_IN_PURLINS.centreSpacing }),
  }),
  field(["roof", "framing", "purlins", "width"], "framing", "Purlin width", {
    group: "Purlins",
    description: "Down the slope.",
    builtIn: () => ({ value: BUILT_IN_PURLINS.width }),
  }),
  field(["roof", "framing", "purlins", "depth"], "framing", "Purlin depth", {
    group: "Purlins",
    builtIn: () => ({ value: BUILT_IN_PURLINS.depth }),
  }),
  // Without a ceiling height, what fits within the level's total height, or 2400, is used
  field(["ceiling", "height"], "ceiling", "Ceiling height", {
    room: true,
    description: "From the structural floor surface, before any floor covering, to the ceiling surface.",
    builtIn: () => ({ value: 2400, name: "what fits in the total height, or 2400" }),
  }),
  field(["ceiling", "lining", "type"], "ceiling", "Lining", {
    kind: "choice",
    options: ceilingLiningTypeOptions,
    room: true,
    overrideLabel: "Ceiling lining",
    builtIn: () => ({ name: "None" }),
  }),
  field(["ceiling", "lining", "plasterboard", "thickness"], "ceiling", "Plasterboard thickness", {
    room: true,
    overrideLabel: "Ceiling plasterboard thickness",
    builtIn: () => ({ value: BUILT_IN_CEILING_LINING_THICKNESS_MM.plasterboard }),
  }),
  field(["ceiling", "lining", "plasterboard", "colour"], "ceiling", "Plasterboard colour", {
    kind: "colour",
    room: true,
    overrideLabel: "Ceiling plasterboard colour",
    description: "Seen where the plasterboard isn't painted.",
    builtIn: () => ({ colour: BUILT_IN_CEILING_LINING_COLOUR.plasterboard }),
  }),
  {
    ...colour("ceiling", "Paint", true, "ceiling"),
    overrideLabel: "Ceiling colour",
    description: "The paint on the lining, or on the joists above where there's none.",
  },
  field(["floor", "offset"], "floor", "Lowered by", {
    group: "Room floor",
    minimum: "zero",
    room: true,
    roomOnly: true,
    overrideLabel: "Floor lowered by",
    description:
      "How far this room's floor is below the level's, as for a garage. Heights in the room are still measured from the level's floor.",
    builtIn: () => ({ value: 0 }),
  }),
  field(["floor", "covering", "type"], "floor", "Type", {
    group: "Covering",
    kind: "choice",
    options: floorCoveringTypeOptions,
    room: true,
    indoorRoom: true,
    overrideLabel: "Floor covering",
    description: "Laid on the floor of indoor rooms. It hides the foot of the skirting and moves nothing else.",
    builtIn: () => ({ name: "None" }),
  }),
  ...(["carpet", "vinyl"] as const).flatMap((type) => {
    const name = type === "carpet" ? "Carpet" : "Vinyl";
    return [
      field(["floor", "covering", type, "thickness"], "floor", `${name} thickness`, {
        group: "Covering",
        room: true,
        indoorRoom: true,
        description: "Up from the structural floor surface, including any underlay.",
        builtIn: () => ({ value: BUILT_IN_FLOOR_COVERING_THICKNESS_MM[type] }),
      }),
      field(["floor", "covering", type, "colour"], "floor", `${name} look`, {
        group: "Covering",
        kind: "colour" as const,
        materialType: type,
        description: "A plain colour, or a material made from a photo of it.",
        room: true,
        indoorRoom: true,
        builtIn: () => ({ colour: BUILT_IN_FLOOR_COVERING_COLOUR[type] }),
      }),
    ];
  }),
  field(["floor", "structure", "type"], "floor", "Type", {
    group: "Structure",
    kind: "choice",
    options: floorStructureTypeOptions,
    room: true,
    overrideLabel: "Floor structure",
    description: "What holds up the floor, below its surface, down to the ceiling of the level below or the ground.",
    builtIn: () => ({ name: "None" }),
  }),
  ...(
    [
      ["depth", "Depth", "Joist depth", undefined],
      ["width", "Width", "Joist width", undefined],
      ["centreSpacing", "Centre spacing", "Joist centre spacing", "From one joist's centre to the next."],
    ] as const
  ).map(([key, label, overrideLabel, description]) =>
    field(["floor", "structure", "joists", key], "floor", label, {
      group: "Joists",
      room: true,
      overrideLabel,
      ...(description ? { description } : {}),
      builtIn: () => ({ value: BUILT_IN_JOISTS[key] }),
    }),
  ),
  field(["floor", "structure", "joists", "direction"], "floor", "Direction", {
    group: "Joists",
    kind: "angle",
    minimum: "zero",
    room: true,
    overrideLabel: "Joist direction",
    description: "Degrees anticlockwise from the plan's x axis, which points right.",
    builtIn: () => ({ value: BUILT_IN_JOISTS.direction }),
  }),
  field(["floor", "structure", "joists", "colour"], "floor", "Colour", {
    group: "Joists",
    kind: "colour",
    room: true,
    overrideLabel: "Joist colour",
    builtIn: () => ({ colour: BUILT_IN_JOISTS.colour }),
  }),
  field(["floor", "structure", "joists", "decking", "type"], "floor", "Type", {
    group: "Decking",
    kind: "choice",
    options: deckingTypeOptions,
    room: true,
    overrideLabel: "Decking",
    description: "On the joists; its top is the floor surface. None leaves the joists bare, as in an attic.",
    builtIn: () => ({ name: "Particleboard" }),
  }),
  ...(["particleboard", "plywood"] as const).flatMap((type) => {
    const name = type === "particleboard" ? "Particleboard" : "Plywood";
    return [
      field(["floor", "structure", "joists", "decking", type, "thickness"], "floor", `${name} thickness`, {
        group: "Decking",
        room: true,
        builtIn: () => ({ value: BUILT_IN_DECKING_THICKNESS_MM[type] }),
      }),
      field(["floor", "structure", "joists", "decking", type, "colour"], "floor", `${name} colour`, {
        group: "Decking",
        kind: "colour" as const,
        room: true,
        builtIn: () => ({ colour: BUILT_IN_DECKING_COLOUR[type] }),
      }),
    ];
  }),
  field(["floor", "structure", "slab", "thickness"], "floor", "Thickness", {
    group: "Concrete slab",
    room: true,
    overrideLabel: "Slab thickness",
    description: "Down from the floor surface.",
    builtIn: () => ({ value: BUILT_IN_SLAB.thickness }),
  }),
  field(["floor", "structure", "slab", "colour"], "floor", "Colour", {
    group: "Concrete slab",
    kind: "colour",
    room: true,
    overrideLabel: "Slab colour",
    builtIn: () => ({ colour: BUILT_IN_SLAB.colour }),
  }),
  field(["floor", "structure", "slab", "footing", "width"], "floor", "Footing width", {
    group: "Concrete slab",
    room: true,
    overrideLabel: "Slab footing width",
    description: "Inwards from the slab's edge, under walls with no floor beyond them.",
    builtIn: () => ({ name: "no footing" }),
  }),
  field(["floor", "structure", "slab", "footing", "depth"], "floor", "Footing depth", {
    group: "Concrete slab",
    room: true,
    overrideLabel: "Slab footing depth",
    description: "Down from the floor surface. A footing needs a width and a depth more than the slab's thickness.",
    builtIn: () => ({ name: "no footing" }),
  }),
  {
    ...colour("interiorTrim", "Interior trim colour", true, "trim", WHITE),
    group: "Colours",
    overrideLabel: "Interior trim colour",
    description: "Skirting, cornices and opening linings inside, unless they set their own.",
  },
  {
    ...colour("exteriorTrim", "Exterior trim colour", false, "trim", WHITE),
    group: "Colours",
    overrideLabel: "Exterior trim colour",
    description: "Opening linings outside, fascias, soffits and gutters, unless they set their own.",
  },
  ...(
    [
      ["skirting", "Skirting", "thickness", "Thickness", "Up the wall from the floor.", "Out from the wall."],
      ["cornice", "Cornice", "depth", "Depth", "Down the wall from the ceiling.", "Out across the ceiling."],
    ] as const
  ).flatMap(([element, name, outKey, outLabel, heightDescription, outDescription]) => {
    const builtIn = element === "skirting" ? BUILT_IN_SKIRTING_MM : BUILT_IN_CORNICE_MM;
    const options = { group: name, room: true };
    return [
      field(["interiorTrim", element, "type"], "trim", "Type", {
        ...options,
        kind: "choice",
        options: trimProfileTypeOptions,
        overrideLabel: name,
        description: `The shape of its section. Bevelled is a rectangle with a bevel along its exposed edge. Only in rooms with ${element === "skirting" ? "a wall lining" : "wall and ceiling linings"}.`,
        builtIn: () => ({ name: "None" }),
      }),
      field(["interiorTrim", element, "height"], "trim", "Height", {
        ...options,
        overrideLabel: `${name} height`,
        description: heightDescription,
        builtIn: () => ({ value: builtIn.height }),
      }),
      field(["interiorTrim", element, outKey], "trim", outLabel, {
        ...options,
        overrideLabel: `${name} ${outLabel.toLowerCase()}`,
        description: outDescription,
        builtIn: () => ({ value: element === "skirting" ? BUILT_IN_SKIRTING_MM.thickness : BUILT_IN_CORNICE_MM.depth }),
      }),
      field(["interiorTrim", element, "bevelled", "bevelWidth"], "trim", "Bevel width", {
        ...options,
        minimum: "zero",
        overrideLabel: `${name} bevel width`,
        description:
          element === "skirting" ? "Down the front face from the top." : "Up the front face from the bottom.",
        builtIn: () => ({ value: 0 }),
      }),
      field(["interiorTrim", element, "bevelled", "bevelDepth"], "trim", "Bevel depth", {
        ...options,
        minimum: "zero",
        overrideLabel: `${name} bevel depth`,
        description:
          element === "skirting" ? "Back across the top towards the wall." : "Back across the bottom towards the wall.",
        builtIn: () => ({ value: 0 }),
      }),
      field(["interiorTrim", element, "colour"], "trim", "Colour", {
        ...options,
        kind: "colour",
        overrideLabel: `${name} colour`,
        allSides: ["interiorTrim", "colour"],
        allSidesName: "interior trim",
        description: "By default, the interior trim colour.",
        builtIn: () => ({ colour: WHITE, name: "interior trim colour" }),
      }),
    ];
  }),
  field(["door", "thickness"], "doors", "Door thickness", { builtIn: () => ({ value: DEFAULT_DOOR_THICKNESS_MM }) }),
  {
    ...colour("door", "Door", false, "doors", WHITE),
    label: "Colour",
    group: "Colours",
    description: "Both faces and the edges, except exterior faces when the exterior face colour is set.",
  },
  {
    ...colour("door.exterior", "Exterior door face", false, "doors", WHITE),
    label: "Exterior face colour",
    group: "Colours",
    path: ["door", "exterior", "colour"],
  },
  field(["door", "glazing", "type"], "doors", "Glass", {
    group: "Glazing",
    kind: "choice",
    options: doorGlazingTypeOptions,
    overrideLabel: "Door glazing",
    description: "Whether doors have glass in them, framed by their stiles and rails.",
    builtIn: () => ({ name: "None (solid)" }),
  }),
  ...doorGlazingSettings.filter((setting) => setting.storage.kind === "doorGlazing").map(windowField),
  ...doorGlazingSettings.filter((setting) => setting.storage.kind === "doorGlazingBevel").map(windowField),
  {
    ...colour("door.glazing.glazingBars", "Glazing bar", false, "doors"),
    label: "Colour",
    path: ["door", "glazing", "glazingBars", "colour"],
    group: "Glazing bars",
    overrideLabel: "Door glazing bar colour",
    builtIn: () => ({ name: "door face colour" }),
  },
  ...doorGlazingSettings.filter((setting) => setting.storage.kind === "doorGlazingBar").map(windowField),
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
  field(["light", "lumens"], "lights", "Brightness", {
    kind: "lumens",
    room: true,
    overrideLabel: "Light brightness",
    description: "How much light each light gives out.",
    builtIn: () => ({ value: BUILT_IN_LIGHT_LUMENS }),
  }),
  field(["light", "colourTemperature"], "lights", "Colour temperature", {
    kind: "kelvin",
    range: COLOUR_TEMPERATURE_RANGE,
    room: true,
    overrideLabel: "Light colour temperature",
    description: "From warm (low) to cool (high): 2700 K is warm white, 4000 K cool white.",
    builtIn: () => ({ value: BUILT_IN_COLOUR_TEMPERATURE }),
  }),
  field(["defaultLighting"], "lights", "Default lighting", {
    kind: "choice",
    options: booleanOptions,
    room: true,
    overrideLabel: "Default lighting",
    description: "Lights an indoor room that has no lights of its own as if it had one, for about 150 lux.",
    builtIn: () => ({ name: "On" }),
  }),
  { ...colour("fence", "Fence", false, "fences", BUILT_IN_FENCE_COLOUR), label: "Colour", planOnly: true },
  field(["measurement", "tape", "tolerance"], "measurements", "Tape tolerance", {
    minimum: "zero",
    description: "How far out measurements could be, either way, unless they set their own.",
    builtIn: () => ({ value: BUILT_IN_TOLERANCE_MM.tape }),
  }),
  field(["measurement", "laser", "tolerance"], "measurements", "Laser tolerance", {
    minimum: "zero",
    description: "How far out measurements could be, either way, unless they set their own.",
    builtIn: () => ({ value: BUILT_IN_TOLERANCE_MM.laser }),
  }),
];

export const defaultsFieldById = new Map(defaultsFields.map((candidate) => [candidate.id, candidate]));

export const isRoomOwner = (owner: DefaultsOwner): owner is Room => owner instanceof Room;

// The finishes and framing a roof can set for itself, as paths' starts
const ROOF_OWN_PATHS = [
  ["roof", "colour"],
  ["roof", "roofing"],
  ["roof", "fascia"],
  ["roof", "soffit"],
  ["roof", "gutter"],
  ["roof", "framing"],
];

/**
 * The fields a scope can hold: everything, or for a room only what can differ between rooms, with exterior wall
 * settings only in an outdoor room, and a floor covering only in an indoor one. An attic space doesn't hold them: a face against it is clad above the roof by its
 * level's settings, and bare below the roof.
 */
export const ownerFields = (owner: DefaultsOwner) =>
  owner instanceof Roof
    ? defaultsFields.filter((candidate) =>
        ROOF_OWN_PATHS.some((start) => start.every((key, index) => candidate.path[index] === key)),
      )
    : isRoomOwner(owner)
      ? defaultsFields.filter(
          (candidate) =>
            (candidate.room && !(candidate.indoorRoom && owner.makesFacesExterior)) ||
            (candidate.exteriorRoom === true && owner.outdoor === true),
        )
      : owner instanceof Plan
        ? defaultsFields.filter((candidate) => !candidate.roomOnly)
        : defaultsFields.filter((candidate) => !candidate.planOnly && !candidate.roomOnly);

/** The value at a path; true and false are read as strings, as the options of a choice. */
export const readDefault = (defaults: object | undefined, path: readonly string[]): string | number | undefined => {
  let value: unknown = defaults;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  if (typeof value === "boolean") return String(value);
  return typeof value === "string" || typeof value === "number" ? value : undefined;
};

/**
 * Sets or, given undefined, removes the value at a path, removing any objects left empty. Returns undefined when
 * nothing is left.
 */
export const writeDefault = <T extends object>(
  defaults: T | undefined,
  path: readonly string[],
  value: string | number | boolean | undefined,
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

const MATERIAL_PREFIX = "material:";

/** The value of a field for what a covering looks like when it is a material, rather than the id of a colour. */
export const materialValue = (id: string) => `${MATERIAL_PREFIX}${id}`;

/** The id of the material that a field's value names, if it names one. */
export const materialIdOf = (value: string | number | undefined) =>
  typeof value === "string" && value.startsWith(MATERIAL_PREFIX) ? value.slice(MATERIAL_PREFIX.length) : undefined;

const materialPath = ({ path }: DefaultsField) => [...path.slice(0, -1), "material"];

/** What a scope sets for a field, which for what a covering looks like can be a material. */
export const readField = (defaults: object | undefined, field: DefaultsField) => {
  const material = field.materialType && readDefault(defaults, materialPath(field));
  return material === undefined ? readDefault(defaults, field.path) : materialValue(String(material));
};

/** Sets or, given undefined, removes what a scope sets for a field. A colour and a material replace each other. */
export const writeField = <T extends object>(
  defaults: T | undefined,
  field: DefaultsField,
  value: string | number | boolean | undefined,
): T | undefined => {
  if (!field.materialType) return writeDefault(defaults, field.path, value);
  const material = typeof value === "string" ? materialIdOf(value) : undefined;
  const cleared = writeDefault(writeDefault(defaults, field.path, undefined), materialPath(field), undefined);
  return material === undefined
    ? writeDefault(cleared, field.path, value)
    : writeDefault(cleared, materialPath(field), material);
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
      const name = `${ownScope.name}, ${candidate.allSidesName ?? "all sides"}`;
      return { value: found, source: { kind: "defaults", name, owner: ownScope.owner } };
    }
  }
  for (const [index, scope] of scopes.entries()) {
    const found =
      readField(scope, candidate) ?? (candidate.allSides ? readDefault(scope, candidate.allSides) : undefined);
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
