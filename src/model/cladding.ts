import { PINE } from "./builtInColours";
import { resolveDefaultPath, type DefaultsScopes } from "./defaults";
import { Distance } from "./geom/Distance";
import type { JsonColourRef, WallCladdingType, WeatherboardProfile } from "./json/Document";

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

/** The cladding of an exterior wall face. Later types (sheets, profiled metal) join this union. */
export type WallCladding = Weatherboard;

/**
 * The shape of a cladding, for drawing, without reference to its type. `courses` is a section repeated up the wall
 * every `pitch` metres and run along it: `profile` is a closed outline in metres, with x out from the back of the
 * cladding and y up from the bottom of the course. Ribs (a section repeated along the wall and run up it, as for
 * corrugated iron) and flat sheets can be added as further kinds.
 */
export type CladdingSection = { kind: "courses"; pitch: number; profile: readonly (readonly [number, number])[] };

/** The cladding a scope of defaults gives exterior faces, nearest first, or undefined for none. */
export const resolveWallCladding = (scopes: DefaultsScopes): WallCladding | undefined => {
  const type =
    (resolveDefaultPath(scopes, ["exteriorWall", "cladding", "type"]) as WallCladdingType | undefined) ?? "none";
  if (type === "none") return undefined;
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
export const claddingDepth = (cladding: WallCladding) => cladding.cavity.plus(cladding.thickness);

/** The cladding's section, for drawing. */
export const claddingSection = (cladding: WallCladding): CladdingSection => {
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
  };
};
