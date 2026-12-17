import { GREY, PINE } from "./builtInColours";
import { resolveDefaultPath, type DefaultsScopes } from "./defaults";
import { Distance } from "./geom/Distance";
import type { JsonColourRef, WallCladdingType, WeatherboardProfile } from "./json/Document";
import { resolveProfiledMetalSheet, sheetWave, type ProfiledMetalSheet } from "./profiledMetal";

/** Weatherboard values when no scope of defaults sets them. */
export const BUILT_IN_WEATHERBOARD = {
  profile: "bevelBack" as WeatherboardProfile,
  cover: 150,
  thickness: 25,
  topThickness: 10,
  cavity: 0,
  colour: PINE,
} as const;

/** Horizontal weatherboards, as measured from outside. */
export type Weatherboard = {
  type: "weatherboard";
  profile: WeatherboardProfile;
  /** The height of each course. */
  cover: Distance;
  /** How far a board's bottom edge stands out from the back of the cladding. */
  thickness: Distance;
  /** How far a board's face stands out where it goes under the board above; never more than the thickness. */
  topThickness: Distance;
  /** The gap between the framing and the back of the cladding. */
  cavity: Distance;
  colour: JsonColourRef;
};

/** Profiled metal cladding values, beside the sheet's, when no scope of defaults sets them. */
export const BUILT_IN_PROFILED_METAL_CLADDING = {
  direction: "vertical" as "vertical" | "horizontal",
  cavity: 0,
  colour: GREY,
} as const;

/** Profiled metal sheet, such as corrugated iron, with its corrugations running up the wall or along it. */
export type ProfiledMetalCladding = ProfiledMetalSheet & {
  type: "profiledMetal";
  direction: "vertical" | "horizontal";
  /** The gap between the framing and the back of the sheet, where the bottoms of its troughs are. */
  cavity: Distance;
  colour: JsonColourRef;
};

/** The cladding of an exterior wall face. Later types (fibre-cement sheets, brick veneer) join this union. */
export type WallCladding = Weatherboard | ProfiledMetalCladding;

/**
 * The shape of a cladding, for drawing, without reference to its type. `profile` is an outline in metres, with x out
 * from the back of the cladding and y along the section, from 0 to `pitch`; it need not be convex. It is closed, for
 * a solid such as a board, unless the cladding is a thin `sheet`, when it is the sheet's face alone. `courses` repeat
 * it up the wall and run it along the wall, and `ribs` repeat it along the wall and run it up the wall. Where
 * `shaded`, each course is shaded by `courseShadingTexture`, for the shadow line under each weatherboard. Flat sheets
 * can be added as a further kind.
 */
export type CladdingSection = {
  kind: "courses" | "ribs";
  pitch: number;
  profile: readonly (readonly [number, number])[];
  sheet: boolean;
  shaded: boolean;
};

/** The cladding a scope of defaults gives exterior faces, nearest first, or undefined for none. */
export const resolveWallCladding = (scopes: DefaultsScopes): WallCladding | undefined => {
  const type =
    (resolveDefaultPath(scopes, ["exteriorWall", "cladding", "type"]) as WallCladdingType | undefined) ?? "none";
  if (type === "none") return undefined;
  if (type === "profiledMetal") {
    const path = ["exteriorWall", "cladding", "profiledMetal"];
    const value = <K extends keyof typeof BUILT_IN_PROFILED_METAL_CLADDING>(key: K) =>
      (resolveDefaultPath(scopes, [...path, key]) as (typeof BUILT_IN_PROFILED_METAL_CLADDING)[K] | undefined) ??
      BUILT_IN_PROFILED_METAL_CLADDING[key];
    return {
      type,
      ...resolveProfiledMetalSheet(scopes, path),
      direction: value("direction"),
      cavity: Distance.fromJson(value("cavity")),
      colour: value("colour"),
    };
  }
  const value = <K extends keyof typeof BUILT_IN_WEATHERBOARD>(key: K) =>
    (resolveDefaultPath(scopes, ["exteriorWall", "cladding", type, key]) as
      (typeof BUILT_IN_WEATHERBOARD)[K] | undefined) ?? BUILT_IN_WEATHERBOARD[key];
  const thickness = Distance.fromJson(value("thickness"));
  const topThickness = Distance.fromJson(Math.min(value("topThickness"), value("thickness")));
  return {
    type,
    profile: value("profile"),
    cover: Distance.fromJson(value("cover")),
    thickness,
    topThickness,
    cavity: Distance.fromJson(value("cavity")),
    colour: value("colour"),
  };
};

/** How far a cladding's outermost face is from the framing: its cavity and its own thickness. */
export const claddingDepth = (cladding: WallCladding) =>
  cladding.cavity.plus(cladding.type === "profiledMetal" ? cladding.depth : cladding.thickness);

/** The cladding's section, for drawing. */
export const claddingSection = (cladding: WallCladding): CladdingSection => {
  if (cladding.type === "profiledMetal") {
    // The sheet is thin, so only its face is drawn, seen from both sides
    return {
      kind: cladding.direction === "vertical" ? "ribs" : "courses",
      pitch: cladding.pitch.metres,
      profile: sheetWave(cladding),
      sheet: true,
      shaded: false,
    };
  }
  const cover = cladding.cover.metres;
  // A bevel-back board's face slopes back from its bottom edge to where the board above covers it
  return {
    kind: "courses",
    pitch: cover,
    profile: [
      [0, 0],
      [cladding.thickness.metres, 0],
      [cladding.topThickness.metres, cover],
      [0, cover],
    ],
    sheet: false,
    shaded: true,
  };
};
