import { GREY, PINE } from "./builtInColours";
import type { DefaultsScopes } from "./defaults";
import { resolveDefaultPath } from "./defaults";
import { Distance } from "./geom/Distance";
import type { CeilingLiningType, DeckingType, JsonColourRef, StructureAboveType } from "./json/Document";

/*
 * What a level holds above its walls: the ceiling lining, and the structure above it up to the next level's structural
 * floor surface (joists, and the decking that is that level's floor). See docs/floors.md.
 */

/** The ceiling height when nothing sets it or the level's total height. */
export const BUILT_IN_CEILING_HEIGHT_MM = 2400;
/** A ceiling lining's thickness and bare colour, for each type, when no scope of defaults sets them. */
export const BUILT_IN_CEILING_LINING_THICKNESS_MM: Record<Exclude<CeilingLiningType, "none">, number> = {
  plasterboard: 10,
};
export const BUILT_IN_CEILING_LINING_COLOUR: Record<Exclude<CeilingLiningType, "none">, string> = {
  plasterboard: GREY,
};
/** Joist values when no scope of defaults sets them. */
export const BUILT_IN_JOISTS = { depth: 240, width: 45, centreSpacing: 400, direction: 0, colour: PINE } as const;
/** The decking on joists when no scope of defaults sets its type. */
export const BUILT_IN_DECKING_TYPE: DeckingType = "particleboard";
/** Decking thickness and colour, for each type, when no scope of defaults sets them. */
export const BUILT_IN_DECKING_THICKNESS_MM: Record<Exclude<DeckingType, "none">, number> = {
  particleboard: 20,
  plywood: 19,
};
export const BUILT_IN_DECKING_COLOUR: Record<Exclude<DeckingType, "none">, string> = {
  particleboard: PINE,
  plywood: PINE,
};

export type CeilingLining = { type: Exclude<CeilingLiningType, "none">; thickness: Distance; colour: JsonColourRef };

export type Decking = { type: Exclude<DeckingType, "none">; thickness: Distance; colour: JsonColourRef };

export type StructureAbove = {
  type: Exclude<StructureAboveType, "none">;
  depth: Distance;
  width: Distance;
  centreSpacing: Distance;
  /** Degrees anticlockwise from the plan's x axis, from 0 up to 180. */
  direction: number;
  colour: JsonColourRef;
  decking?: Decking;
};

const read = (scopes: DefaultsScopes, path: string[]) => resolveDefaultPath(scopes, path);

/** The ceiling lining that scopes of defaults give, nearest first, or undefined for none. */
export const resolveCeilingLining = (scopes: DefaultsScopes): CeilingLining | undefined => {
  const type = (read(scopes, ["ceiling", "lining", "type"]) as CeilingLiningType | undefined) ?? "none";
  if (type === "none") return undefined;
  const thickness = read(scopes, ["ceiling", "lining", type, "thickness"]) as number | undefined;
  const colour = read(scopes, ["ceiling", "lining", type, "colour"]) as JsonColourRef | undefined;
  return {
    type,
    thickness: Distance.fromJson(thickness ?? BUILT_IN_CEILING_LINING_THICKNESS_MM[type]),
    colour: colour ?? BUILT_IN_CEILING_LINING_COLOUR[type],
  };
};

/** The structure above the ceiling that scopes of defaults give, nearest first, or undefined for none. */
export const resolveStructureAbove = (scopes: DefaultsScopes): StructureAbove | undefined => {
  const type = (read(scopes, ["structureAbove", "type"]) as StructureAboveType | undefined) ?? "none";
  if (type === "none") return undefined;
  const joist = <K extends keyof typeof BUILT_IN_JOISTS>(key: K) =>
    (read(scopes, ["structureAbove", "joists", key]) as (typeof BUILT_IN_JOISTS)[K] | undefined) ??
    BUILT_IN_JOISTS[key];
  const deckingPath = ["structureAbove", "joists", "decking"];
  const deckingType = (read(scopes, [...deckingPath, "type"]) as DeckingType | undefined) ?? BUILT_IN_DECKING_TYPE;
  const decking: Decking | undefined =
    deckingType === "none"
      ? undefined
      : {
          type: deckingType,
          thickness: Distance.fromJson(
            (read(scopes, [...deckingPath, deckingType, "thickness"]) as number | undefined) ??
              BUILT_IN_DECKING_THICKNESS_MM[deckingType],
          ),
          colour:
            (read(scopes, [...deckingPath, deckingType, "colour"]) as JsonColourRef | undefined) ??
            BUILT_IN_DECKING_COLOUR[deckingType],
        };
  return {
    type,
    depth: Distance.fromJson(joist("depth")),
    width: Distance.fromJson(joist("width")),
    centreSpacing: Distance.fromJson(joist("centreSpacing")),
    direction: joist("direction"),
    colour: joist("colour"),
    ...(decking ? { decking } : {}),
  };
};

/** How much height the structure above takes: the joists and their decking, or nothing. */
export const structureAboveDepth = (structure: StructureAbove | undefined) =>
  structure === undefined ? new Distance(0) : structure.depth.plus(structure.decking?.thickness ?? new Distance(0));

/** The height above the ceiling surface taken by a ceiling lining and the structure above it. */
export const aboveCeiling = (lining: CeilingLining | undefined, structure: StructureAbove | undefined) =>
  structureAboveDepth(structure).plus(lining?.thickness ?? new Distance(0));
