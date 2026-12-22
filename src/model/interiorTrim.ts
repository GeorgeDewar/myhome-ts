import { WHITE } from "./builtInColours";
import type { DefaultsScopes } from "./defaults";
import type { JsonColourRef, TrimProfileType } from "./json/Document";
import { resolveCeilingLining } from "./levelStructure";
import { resolveWallLining } from "./Wall";

/*
 * Skirting and cornices: interior trim along the foot and the top of interior wall faces. Their sizes are in metres.
 */

/** Sizes in millimetres when no scope of defaults sets them. */
export const BUILT_IN_SKIRTING_MM = { height: 60, thickness: 10 } as const;
export const BUILT_IN_CORNICE_MM = { height: 55, depth: 55 } as const;

/** A bevel along a trim element's exposed edge, in metres; zero in either dimension leaves the edge square. */
export type TrimBevel = { width: number; depth: number };

/**
 * A trim element's section, in metres: how far it reaches along the wall (up for skirting, down for a cornice), how
 * far out from the wall, and the bevel along its exposed edge.
 */
export type TrimElement = {
  type: Exclude<TrimProfileType, "none">;
  /** Along the wall: up from the floor for skirting, down from the ceiling for a cornice. */
  height: number;
  /** Out from the wall: the skirting's thickness, or the cornice's depth across the ceiling. */
  out: number;
  bevel: TrimBevel;
  colour: JsonColourRef;
};

export type TrimElementName = "skirting" | "cornice";
type Element = TrimElementName;

// Within each scope, the element's own value, or for its colour, then the colour for all interior trim
const read = (scopes: DefaultsScopes, element: Element, path: readonly string[]) => {
  for (const scope of scopes) {
    let value: unknown = scope?.interiorTrim?.[element];
    for (const key of path)
      value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
    if (value === undefined && path.length === 1 && path[0] === "colour") value = scope?.interiorTrim?.colour;
    if (value !== undefined) return value;
  }
  return undefined;
};

const resolve = (scopes: DefaultsScopes, element: Element): TrimElement | undefined => {
  const type = (read(scopes, element, ["type"]) as TrimProfileType | undefined) ?? "none";
  if (type === "none") return undefined;
  const number = (path: string[], builtIn: number) => (read(scopes, element, path) as number | undefined) ?? builtIn;
  const height = number(["height"], element === "skirting" ? BUILT_IN_SKIRTING_MM.height : BUILT_IN_CORNICE_MM.height);
  const out =
    element === "skirting"
      ? number(["thickness"], BUILT_IN_SKIRTING_MM.thickness)
      : number(["depth"], BUILT_IN_CORNICE_MM.depth);
  return {
    type,
    height: height / 1000,
    out: out / 1000,
    bevel: { width: number([type, "bevelWidth"], 0) / 1000, depth: number([type, "bevelDepth"], 0) / 1000 },
    colour: (read(scopes, element, ["colour"]) as JsonColourRef | undefined) ?? WHITE,
  };
};

/** Whether scopes of defaults give the linings an element needs: a wall lining, and for a cornice, a ceiling lining. */
export const trimHasLinings = (scopes: DefaultsScopes, element: Element) =>
  resolveWallLining(scopes) !== undefined && (element === "skirting" || resolveCeilingLining(scopes) !== undefined);

/** The skirting that scopes of defaults give, nearest first, or undefined for none, as without a wall lining. */
export const resolveSkirting = (scopes: DefaultsScopes) =>
  trimHasLinings(scopes, "skirting") ? resolve(scopes, "skirting") : undefined;

/**
 * The cornice that scopes of defaults give, nearest first, or undefined for none, as without both a wall lining and a
 * ceiling lining.
 */
export const resolveCornice = (scopes: DefaultsScopes) =>
  trimHasLinings(scopes, "cornice") ? resolve(scopes, "cornice") : undefined;

/**
 * The cornice that scopes of defaults give along an eaves soffit, which stands in for the ceiling lining, so only a
 * wall lining is needed; or undefined for none.
 */
export const resolveCorniceUnderSoffit = (scopes: DefaultsScopes) =>
  trimHasLinings(scopes, "skirting") ? resolve(scopes, "cornice") : undefined;

/**
 * A trim element's section as [out, along] points in metres, anticlockwise, with the wall at out = 0. For skirting,
 * along is up from the floor; for a cornice, it is up towards the ceiling, which is at along = 0, so the cornice is
 * below it. The bevel is cut along the front face's exposed edge, and scaled down, keeping its angle, if it is bigger
 * than the section.
 */
export const trimProfile = (element: Element, trim: TrimElement): [number, number][] => {
  const { height, out } = trim;
  let { width, depth } = trim.bevel;
  if (width <= 0 || depth <= 0) [width, depth] = [0, 0];
  const scale = Math.min(1, width > 0 ? height / width : 1, depth > 0 ? out / depth : 1);
  [width, depth] = [width * scale, depth * scale];
  const corner = (points: [number, number][]) =>
    points.filter(
      (point, index) =>
        index === 0 ||
        Math.abs(point[0] - points[index - 1][0]) > 1e-12 ||
        Math.abs(point[1] - points[index - 1][1]) > 1e-12,
    );
  if (element === "skirting") {
    // Up the wall, across the top, down the bevel and the front face
    return corner([
      [0, 0],
      [out, 0],
      [out, height - width],
      [out - depth, height],
      [0, height],
    ]).filter(
      (point, index, points) => index < points.length - 1 || point[0] !== points[0][0] || point[1] !== points[0][1],
    );
  }
  // Along the ceiling from the wall, down the front face, across the bevel and the bottom, up the wall
  return corner([
    [0, -height],
    [out - depth, -height],
    [out, -height + width],
    [out, 0],
    [0, 0],
  ]).filter(
    (point, index, points) => index < points.length - 1 || point[0] !== points[0][0] || point[1] !== points[0][1],
  );
};
