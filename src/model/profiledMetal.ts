import { resolveDefaultPath, type DefaultsScopes } from "./defaults";
import { Distance } from "./geom/Distance";
import type { JsonProfiledMetalSheet, ProfiledMetalProfile } from "./json/Document";

/**
 * Profiled metal sheet, such as corrugated iron, as measured from outside. Its shape is the same wherever it is used,
 * on walls now and on roofs later, so it is resolved and drawn here rather than by each use.
 */

/** Sheet values when no scope of defaults sets them: standard New Zealand corrugate. */
export const BUILT_IN_PROFILED_METAL_SHEET = {
  profile: "corrugate" as ProfiledMetalProfile,
  pitch: 76,
  depth: 17,
} as const;

export type ProfiledMetalSheet = {
  profile: ProfiledMetalProfile;
  /** The spacing of the crests. */
  pitch: Distance;
  /** The height from the bottom of a trough to the top of a crest, on the outside of the sheet. */
  depth: Distance;
};

/** The sheet whose values the scopes of defaults give under `path`, nearest first, then the built-in values. */
export const resolveProfiledMetalSheet = (scopes: DefaultsScopes, path: readonly string[]): ProfiledMetalSheet => {
  const value = <K extends keyof JsonProfiledMetalSheet>(key: K) =>
    (resolveDefaultPath(scopes, [...path, key]) as JsonProfiledMetalSheet[K]) ?? BUILT_IN_PROFILED_METAL_SHEET[key];
  return {
    profile: value("profile"),
    pitch: Distance.fromJson(value("pitch")),
    depth: Distance.fromJson(value("depth")),
  };
};

// Points along each crest and trough: enough that the wave looks round with smooth normals, while keeping the
// triangles few, as a wall has many crests
const CORRUGATE_SEGMENTS = 8;

/**
 * One pitch of the sheet's outside face, in metres, as points [out, along]: `along` runs from 0 to the pitch, and
 * `out` from 0 at the bottom of a trough to the depth at a crest. It starts and ends at the bottom of a trough, so
 * that pitches join up. Corrugate is a sine wave.
 */
export const sheetWave = (sheet: ProfiledMetalSheet): [number, number][] => {
  const pitch = sheet.pitch.metres;
  const depth = sheet.depth.metres;
  return Array.from({ length: CORRUGATE_SEGMENTS + 1 }, (_, index) => {
    const along = (pitch * index) / CORRUGATE_SEGMENTS;
    return [(depth * (1 - Math.cos((2 * Math.PI * index) / CORRUGATE_SEGMENTS))) / 2, along];
  });
};
