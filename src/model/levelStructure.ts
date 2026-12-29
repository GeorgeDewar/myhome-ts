import { CONCRETE, GREY, PINE } from "./builtInColours";
import type { DefaultsScopes } from "./defaults";
import { resolveDefaultPath } from "./defaults";
import { Distance } from "./geom/Distance";
import type {
  CeilingLiningType,
  DeckingType,
  FloorCoveringType,
  FloorStructureType,
  JsonColourRef,
  JsonMaterialRef,
} from "./json/Document";

/*
 * A level's ceiling lining, and its floor structure, hanging below its structural floor surface: joists, and the
 * decking whose top is that surface, or a concrete slab whose top is that surface; and the covering on that surface. See
 * docs/floors.md.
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
/** Slab values when no scope of defaults sets them; a slab has no footing unless its width and depth are set. */
export const BUILT_IN_SLAB = { thickness: 100, colour: CONCRETE } as const;

/** A floor covering's thickness, including any underlay, and colour, for each type, when no scope sets them. */
export const BUILT_IN_FLOOR_COVERING_THICKNESS_MM: Record<Exclude<FloorCoveringType, "none">, number> = {
  carpet: 18,
  vinyl: 3,
};
export const BUILT_IN_FLOOR_COVERING_COLOUR: Record<Exclude<FloorCoveringType, "none">, string> = {
  carpet: GREY,
  vinyl: GREY,
};

export type CeilingLining = { type: Exclude<CeilingLiningType, "none">; thickness: Distance; colour: JsonColourRef };

export type Decking = { type: Exclude<DeckingType, "none">; thickness: Distance; colour: JsonColourRef };

export type Joists = {
  type: "joists";
  depth: Distance;
  width: Distance;
  centreSpacing: Distance;
  /** Degrees anticlockwise from the plan's x axis, from 0 up to 180. */
  direction: number;
  colour: JsonColourRef;
  decking?: Decking;
};

/** A thickening along a slab's edge, reaching `depth` down from the slab's top. */
export type Footing = { width: Distance; depth: Distance };

export type Slab = { type: "slab"; thickness: Distance; colour: JsonColourRef; footing?: Footing };

export type FloorStructure = Joists | Slab;

/** What is laid on a room's floor. Its thickness is up from the structural floor surface, and moves nothing else. */
export type FloorCovering = {
  type: Exclude<FloorCoveringType, "none">;
  thickness: Distance;
  /** What it looks like, unless there is a material. */
  colour: JsonColourRef;
  material?: JsonMaterialRef;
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

/** The floor covering that scopes of defaults give, nearest first, or undefined for none. */
export const resolveFloorCovering = (scopes: DefaultsScopes): FloorCovering | undefined => {
  const type = (read(scopes, ["floor", "covering", "type"]) as FloorCoveringType | undefined) ?? "none";
  if (type === "none") return undefined;
  const thickness = read(scopes, ["floor", "covering", type, "thickness"]) as number | undefined;
  // The nearest scope that sets a colour or a material decides both
  const looks = scopes
    .map((scope) => scope?.floor?.covering?.[type])
    .find((values) => values?.colour !== undefined || values?.material !== undefined);
  return {
    type,
    thickness: Distance.fromJson(thickness ?? BUILT_IN_FLOOR_COVERING_THICKNESS_MM[type]),
    colour: looks?.colour ?? BUILT_IN_FLOOR_COVERING_COLOUR[type],
    ...(looks?.material === undefined ? {} : { material: looks.material }),
  };
};

/** The floor structure that scopes of defaults give, nearest first, or undefined for none. */
export const resolveFloorStructure = (scopes: DefaultsScopes): FloorStructure | undefined => {
  const type = (read(scopes, ["floor", "structure", "type"]) as FloorStructureType | undefined) ?? "none";
  if (type === "none") return undefined;
  if (type === "slab") return resolveSlab(scopes);
  const joist = <K extends keyof typeof BUILT_IN_JOISTS>(key: K) =>
    (read(scopes, ["floor", "structure", "joists", key]) as (typeof BUILT_IN_JOISTS)[K] | undefined) ??
    BUILT_IN_JOISTS[key];
  const deckingPath = ["floor", "structure", "joists", "decking"];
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

const resolveSlab = (scopes: DefaultsScopes): Slab => {
  const slab = <K extends keyof typeof BUILT_IN_SLAB>(key: K) =>
    (read(scopes, ["floor", "structure", "slab", key]) as (typeof BUILT_IN_SLAB)[K] | undefined) ?? BUILT_IN_SLAB[key];
  const thickness = Distance.fromJson(slab("thickness"));
  const width = read(scopes, ["floor", "structure", "slab", "footing", "width"]) as number | undefined;
  const depth = read(scopes, ["floor", "structure", "slab", "footing", "depth"]) as number | undefined;
  // A footing no deeper than the slab adds nothing
  const footing =
    width !== undefined && depth !== undefined && Distance.fromJson(depth).metres > thickness.metres
      ? { width: Distance.fromJson(width), depth: Distance.fromJson(depth) }
      : undefined;
  return { type: "slab", thickness, colour: slab("colour"), ...(footing ? { footing } : {}) };
};

/**
 * How far a floor structure reaches below the floor surface: the joists and their decking, a slab's thickness, or
 * nothing. A slab's footing is along its edge, under the walls, so it doesn't count.
 */
export const floorStructureDepth = (structure: FloorStructure | undefined) =>
  structure === undefined
    ? new Distance(0)
    : structure.type === "slab"
      ? structure.thickness
      : structure.depth.plus(structure.decking?.thickness ?? new Distance(0));

/** The height above a ceiling surface taken by its lining and the floor structure above it. */
export const aboveCeiling = (lining: CeilingLining | undefined, floorAbove: FloorStructure | undefined) =>
  floorStructureDepth(floorAbove).plus(lining?.thickness ?? new Distance(0));
