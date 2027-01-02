import { GREY, PINE, WHITE } from "./builtInColours";
import { claddingDepth, resolveWallCladding } from "./cladding";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import { resolveDefault, resolveDefaultPath } from "./defaults";
import { Distance } from "./geom/Distance";
import { SOFFIT_THICKNESS_METRES } from "./geom/roofFinishes";
import type {
  GutterType,
  JsonColourRef,
  JsonRoof,
  JsonRoofDefaults,
  JsonRoofEdge,
  PurlinType,
  RoofEdgeType,
  RoofFramingType,
  RoofingType,
  SoffitType,
} from "./json/Document";
import type { Building } from "./Building";
import type { Level } from "./Level";
import { resolveProfiledMetalSheet, type ProfiledMetalSheet } from "./profiledMetal";
import type { RoofEdgeWall } from "./RoofEdgeWall";
import type { Wall } from "./Wall";

/** Roof values when no scope of defaults sets them. */
export const BUILT_IN_ROOF_PITCH_DEGREES = 25;
export const BUILT_IN_EAVES_OVERHANG_MM = 600;
export const BUILT_IN_GABLE_OVERHANG_MM = 300;
export const BUILT_IN_ROOFING_TYPE: RoofingType = "profiledMetal";
export const BUILT_IN_ROOFING_COLOUR = GREY;
export const BUILT_IN_FASCIA_DEPTH_MM = 200;
export const BUILT_IN_FASCIA_THICKNESS_MM = 25;
export const BUILT_IN_SOFFIT_TYPE: SoffitType = "level";
export const BUILT_IN_SOFFIT_LIP_MM = 20;
export const BUILT_IN_GUTTER_TYPE: GutterType = "ogee";
export const BUILT_IN_GUTTER_WIDTH_MM = 125;
export const BUILT_IN_GUTTER_HEIGHT_MM = 90;
export const BUILT_IN_POLYCARBONATE_THICKNESS_MM = 10;
export const BUILT_IN_POLYCARBONATE_COLOUR = WHITE;
export const BUILT_IN_GLAZING_BAR_CENTRES_MM = 600;
export const BUILT_IN_GLAZING_BAR_WIDTH_MM = 50;
export const BUILT_IN_GLAZING_BAR_DEPTH_MM = 60;
export const BUILT_IN_GLAZING_BAR_COLOUR = WHITE;
export const BUILT_IN_FRAMING_TYPE: RoofFramingType = "none";
export const BUILT_IN_FRAMING_COLOUR = PINE;
/** The sizes of trusses when no scope of defaults sets them, in millimetres. */
export const BUILT_IN_TRUSSES = {
  centreSpacing: 900,
  thickness: 45,
  chordDepth: 90,
  webDepth: 70,
  hipGirderDistance: 2400,
} as const;
export const BUILT_IN_PURLIN_TYPE: PurlinType = "timber";
/** The sizes of purlins when no scope of defaults sets them, in millimetres. */
export const BUILT_IN_PURLINS = { centreSpacing: 900, width: 70, depth: 45 } as const;
/** Fascia, soffits and gutters fall back to the exterior trim colour, and then to this. */
export const BUILT_IN_ROOF_TRIM_COLOUR = WHITE;

/** The fascia along the eaves, and the barge boards along the verges, which take the same board. */
export type Fascia = { depth: Distance; thickness: Distance; colour: JsonColourRef };
/** The level lining under the eaves, and along the rake under the verges. */
export type Soffit = {
  /** Of the eaves soffit's underside above the floor of the roof's level, if set. */
  height?: Distance;
  lip: Distance;
  colour: JsonColourRef;
};
/** The gutters along the eaves, hung on the fascia: how far out from it they reach, and their height up to the rim. */
export type Gutter = { type: Exclude<GutterType, "none">; width: Distance; height: Distance; colour: JsonColourRef };

// Within each scope, the element's own colour, or else the exterior trim's, as for a side of an opening's lining
const trimColour = (scopes: DefaultsScopes, element: "fascia" | "soffit" | "gutter"): JsonColourRef => {
  for (const scope of scopes) {
    const colour = scope?.roof?.[element]?.colour ?? scope?.exteriorTrim?.colour;
    if (colour !== undefined) return colour;
  }
  return BUILT_IN_ROOF_TRIM_COLOUR;
};

/** The fascia that scopes of defaults give, nearest first. */
export const resolveFascia = (scopes: DefaultsScopes): Fascia => ({
  depth: Distance.fromJson(
    (resolveDefaultPath(scopes, ["roof", "fascia", "depth"]) as number | undefined) ?? BUILT_IN_FASCIA_DEPTH_MM,
  ),
  thickness: Distance.fromJson(
    (resolveDefaultPath(scopes, ["roof", "fascia", "thickness"]) as number | undefined) ?? BUILT_IN_FASCIA_THICKNESS_MM,
  ),
  colour: trimColour(scopes, "fascia"),
});

const millimetres = (distance: Distance) => Math.round(distance.metres * 1000);
const soffitTooHigh = (height: Distance, highest: Distance) =>
  `The soffit's height of ${millimetres(height)} mm is more than the ${millimetres(highest)} mm that fits below the trusses.`;

/** A roof's own defaults with its soffit's height set, in millimetres. */
export const withSoffitHeight = (defaults: JsonRoofDefaults | undefined, height: number): JsonRoofDefaults => ({
  ...defaults,
  roof: { ...defaults?.roof, soffit: { ...defaults?.roof?.soffit, height } },
});

/** The soffit that scopes of defaults give, nearest first, or undefined where the eaves are left open. */
export const resolveSoffit = (scopes: DefaultsScopes): Soffit | undefined => {
  const type =
    (resolveDefaultPath(scopes, ["roof", "soffit", "type"]) as SoffitType | undefined) ?? BUILT_IN_SOFFIT_TYPE;
  if (type === "none") return undefined;
  const height = resolveDefaultPath(scopes, ["roof", "soffit", "height"]) as number | undefined;
  return {
    ...(height === undefined ? {} : { height: Distance.fromJson(height) }),
    lip: Distance.fromJson(
      (resolveDefaultPath(scopes, ["roof", "soffit", "lip"]) as number | undefined) ?? BUILT_IN_SOFFIT_LIP_MM,
    ),
    colour: trimColour(scopes, "soffit"),
  };
};

/** The gutters that scopes of defaults give, nearest first, or undefined for none. */
export const resolveGutter = (scopes: DefaultsScopes): Gutter | undefined => {
  const type =
    (resolveDefaultPath(scopes, ["roof", "gutter", "type"]) as GutterType | undefined) ?? BUILT_IN_GUTTER_TYPE;
  if (type === "none") return undefined;
  const size = (key: "width" | "height", builtIn: number) =>
    Distance.fromJson((resolveDefaultPath(scopes, ["roof", "gutter", key]) as number | undefined) ?? builtIn);
  return {
    type,
    width: size("width", BUILT_IN_GUTTER_WIDTH_MM),
    height: size("height", BUILT_IN_GUTTER_HEIGHT_MM),
    colour: trimColour(scopes, "gutter"),
  };
};

/** Trusses' sizes; without a `direction`, in degrees, they run across the roof's longest ridge. */
export type RoofTrusses = Record<keyof typeof BUILT_IN_TRUSSES, Distance> & { direction?: number };
/** The timber that holds a roof up, under its planes, and the purlins between it and the roofing, if any. */
export type RoofFraming = {
  type: Exclude<RoofFramingType, "none">;
  colour: JsonColourRef;
  trusses: RoofTrusses;
  purlins?: Record<keyof typeof BUILT_IN_PURLINS, Distance>;
};

/** The framing that scopes of defaults give, nearest first, or undefined where none is drawn. */
export const resolveFraming = (scopes: DefaultsScopes): RoofFraming | undefined => {
  const value = (...keys: string[]) => resolveDefaultPath(scopes, ["roof", "framing", ...keys]);
  const type = (value("type") as RoofFramingType | undefined) ?? BUILT_IN_FRAMING_TYPE;
  if (type === "none") return undefined;
  const lengths = <K extends string>(group: string, builtIn: Readonly<Record<K, number>>) =>
    Object.fromEntries(
      (Object.keys(builtIn) as K[]).map((key) => [
        key,
        Distance.fromJson((value(group, key) as number | undefined) ?? builtIn[key]),
      ]),
    ) as Record<K, Distance>;
  const purlins = (value("purlins", "type") as PurlinType | undefined) ?? BUILT_IN_PURLIN_TYPE;
  return {
    type,
    colour: (value("colour") as JsonColourRef | undefined) ?? BUILT_IN_FRAMING_COLOUR,
    trusses: {
      ...lengths("trusses", BUILT_IN_TRUSSES),
      direction: value("trusses", "direction") as number | undefined,
    },
    ...(purlins === "none" ? {} : { purlins: lengths("purlins", BUILT_IN_PURLINS) }),
  };
};

/** Profiled metal roofing, with its corrugations running down the slope. */
export type ProfiledMetalRoofing = ProfiledMetalSheet & { type: "profiledMetal"; colour: JsonColourRef };

/** The aluminium glazing bars under polycarbonate roofing, running down the slope, with caps over the sheet's joints. */
export type GlazingBars = { centreSpacing: Distance; width: Distance; depth: Distance; colour: JsonColourRef };

/**
 * Twin-wall polycarbonate sheet, flat on the roof's planes, on glazing bars. `depth` is how far it stands above the
 * planes, its thickness, as profiled metal's is its crests'.
 */
export type PolycarbonateRoofing = {
  type: "polycarbonate";
  thickness: Distance;
  depth: Distance;
  colour: JsonColourRef;
  bars: GlazingBars;
};

export type Roofing = ProfiledMetalRoofing | PolycarbonateRoofing;

/** The roofing that scopes of defaults give, nearest first, or undefined for none. */
export const resolveRoofing = (scopes: DefaultsScopes): Roofing | undefined => {
  const type =
    (resolveDefaultPath(scopes, ["roof", "roofing", "type"]) as RoofingType | undefined) ?? BUILT_IN_ROOFING_TYPE;
  if (type === "none") return undefined;
  if (type === "polycarbonate") {
    const path = ["roof", "roofing", "polycarbonate"];
    const value = (keys: string[]) => resolveDefaultPath(scopes, [...path, ...keys]);
    const length = (keys: string[], builtIn: number) =>
      Distance.fromJson((value(keys) as number | undefined) ?? builtIn);
    const thickness = length(["thickness"], BUILT_IN_POLYCARBONATE_THICKNESS_MM);
    return {
      type,
      thickness,
      depth: thickness,
      colour: (value(["colour"]) as JsonColourRef | undefined) ?? BUILT_IN_POLYCARBONATE_COLOUR,
      bars: {
        centreSpacing: length(["bars", "centreSpacing"], BUILT_IN_GLAZING_BAR_CENTRES_MM),
        width: length(["bars", "width"], BUILT_IN_GLAZING_BAR_WIDTH_MM),
        depth: length(["bars", "depth"], BUILT_IN_GLAZING_BAR_DEPTH_MM),
        colour: (value(["bars", "colour"]) as JsonColourRef | undefined) ?? BUILT_IN_GLAZING_BAR_COLOUR,
      },
    };
  }
  const path = ["roof", "roofing", "profiledMetal"];
  const colour = resolveDefaultPath(scopes, [...path, "colour"]) as JsonColourRef | undefined;
  return { type, ...resolveProfiledMetalSheet(scopes, path), colour: colour ?? BUILT_IN_ROOFING_COLOUR };
};

/** One edge of a roof's outline, over a wall of the roof's level. */
export class RoofEdge {
  /** The edge as a wall on the levels above, once something has asked for it (`roofEdgeWall`). */
  public wallAbove?: RoofEdgeWall;

  constructor(
    public wall: Wall,
    public type: RoofEdgeType = "sloped",
    /** Degrees, for a sloped edge. */
    public explicitPitch?: number,
    public explicitOverhang?: Distance,
  ) {}

  static fromJson(json: JsonRoofEdge, wallsById: ReadonlyMap<string, Wall>): RoofEdge {
    const wall = wallsById.get(json.ref);
    if (!wall) throw new Error(`Roof edge references unknown wall '${json.ref}'`);
    return new RoofEdge(
      wall,
      json.type ?? "sloped",
      json.pitch,
      json.overhang === undefined ? undefined : Distance.fromJson(json.overhang),
    );
  }

  toJson(): JsonRoofEdge {
    return {
      ref: this.wall.id,
      ...(this.type === "gable" ? { type: this.type } : {}),
      ...(this.explicitPitch === undefined ? {} : { pitch: this.explicitPitch }),
      ...(this.explicitOverhang === undefined ? {} : { overhang: this.explicitOverhang.toJson() }),
    };
  }
}

/**
 * A roof, described by its outline: the walls of its level it sits on, in order round it, each giving one edge. Its
 * planes are worked out from the edges (`roofGeometry`).
 */
export class Roof {
  public building?: Building;

  constructor(
    public id: string,
    public name: string,
    public level: Level,
    public edges: RoofEdge[],
    /** Degrees, for the sloped edges that don't set their own. */
    public explicitPitch?: number,
    public explicitOverhang?: Distance,
    /** Above the level's floor, in place of the level above's floor. */
    public eavesHeight?: Distance,
    /** The roof's own scope of defaults, nearest of all: only its finishes and framing. */
    public defaults?: JsonRoofDefaults,
  ) {}

  static fromJson(json: JsonRoof, levels: readonly Level[]): Roof {
    const level = levels.find((candidate) => candidate.id === json.level);
    if (!level) throw new Error(`Roof '${json.name}' references unknown level '${json.level}'`);
    const walls = new Map(level.walls.map((wall) => [wall.id, wall]));
    return new Roof(
      json.id,
      json.name,
      level,
      json.edges.map((edge) => RoofEdge.fromJson(edge, walls)),
      json.pitch,
      json.overhang === undefined ? undefined : Distance.fromJson(json.overhang),
      json.eavesHeight === undefined ? undefined : Distance.fromJson(json.eavesHeight),
      json.defaults === undefined ? undefined : structuredClone(json.defaults),
    );
  }

  toJson(): JsonRoof {
    return {
      id: this.id,
      name: this.name,
      level: this.level.id,
      ...(this.explicitPitch === undefined ? {} : { pitch: this.explicitPitch }),
      ...(this.explicitOverhang === undefined ? {} : { overhang: this.explicitOverhang.toJson() }),
      ...(this.eavesHeight === undefined ? {} : { eavesHeight: this.eavesHeight.toJson() }),
      edges: this.edges.map((edge) => edge.toJson()),
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
    };
  }

  /** The roof's own scope, then its level's. */
  defaultsScopes(): DefaultsScopes {
    return [this.defaults, ...this.level.defaultsScopes()];
  }

  /** Names for the scopes from `defaultsScopes`, in the same order. */
  defaultsScopeNames(): string[] {
    return [this.name, ...this.level.defaultsScopeNames()];
  }

  /** What holds each scope from `defaultsScopes`, in the same order. */
  defaultsOwners(): DefaultsOwner[] {
    return [this, ...this.level.defaultsOwners()];
  }

  /**
   * The height of the eaves above the level's floor without one of its own: worked out up from the soffit's height, if
   * that is set, or else `placedEavesHeight`.
   */
  get inheritedEavesHeight(): Distance {
    const soffit = this.soffit();
    return soffit?.height ? soffit.height.minus(soffit.lip).plus(this.fascia().depth) : this.placedEavesHeight;
  }

  /**
   * The height of the eaves when neither they nor the soffit have a height set: the level above's floor, or lower where
   * the soffit has to fit under trusses.
   */
  get placedEavesHeight(): Distance {
    const highest = this.highestEavesOverSoffit;
    return highest && highest.metres < this.level.height.metres ? highest : this.level.height;
  }

  /** The highest the eaves can be with the soffit placed down from them fitting under the trusses, if it has to. */
  get highestEavesOverSoffit(): Distance | undefined {
    const [soffit, highest] = [this.soffit(), this.highestSoffit];
    return soffit && highest && Distance.fromJson(millimetres(highest.minus(soffit.lip).plus(this.fascia().depth)));
  }

  /** The height of the eaves above the level's floor: its own, or what it is without one. */
  get effectiveEavesHeight(): Distance {
    return this.eavesHeight ?? this.inheritedEavesHeight;
  }

  /** Whether the eaves height is worked out from the soffit's height. */
  get eavesFollowSoffit(): boolean {
    return this.eavesHeight === undefined && this.soffit()?.height !== undefined;
  }

  /** The height of the eaves soffit's underside above the level's floor, or undefined without a soffit. */
  get soffitHeight(): Distance | undefined {
    const soffit = this.soffit();
    return soffit && (soffit.height ?? this.effectiveEavesHeight.minus(this.fascia().depth).plus(soffit.lip));
  }

  /** How far the fascia comes down below the eaves soffit's underside, which is negative where it doesn't reach it. */
  get eavesLip(): Distance | undefined {
    return this.soffitHeight?.minus(this.effectiveEavesHeight.minus(this.fascia().depth));
  }

  /** The highest the eaves soffit's underside fits: its lining is under the trusses' bottom chords, on the plates. */
  get highestSoffit(): Distance | undefined {
    if (!this.framing()) return undefined;
    return Distance.fromJson(Math.round((this.level.framingHeight.metres - SOFFIT_THICKNESS_METRES) * 1000));
  }

  /** The highest the eaves can be moved to with the soffit's height set, or undefined for no limit. */
  get highestEaves(): Distance | undefined {
    const soffit = this.soffit();
    if (!soffit?.height) return undefined;
    return this.eavesHeight ? soffit.height.plus(this.fascia().depth) : this.highestEavesOverSoffit;
  }

  /** What is wrong with a soffit height that is set: too high for the trusses, or not reached by the fascia. */
  soffitProblems(): string[] {
    const height = this.soffit()?.height;
    if (!height) return [];
    const highest = this.highestSoffit;
    const lip = this.eavesLip!;
    return [
      ...(highest && millimetres(height) > millimetres(highest) ? [soffitTooHigh(height, highest)] : []),
      ...(millimetres(lip) < 0
        ? [
            `The fascia stops ${-millimetres(lip)} mm above the soffit: lower the eaves height to ${millimetres(height.plus(this.fascia().depth))} mm or less, or clear it to have it worked out from the soffit's height.`,
          ]
        : []),
    ];
  }

  /** What to say of a soffit placed down from an eaves height that is set, where that is too high for the trusses. */
  get placedSoffitProblem(): string | undefined {
    if (this.soffit()?.height) return undefined;
    const [height, highest] = [this.soffitHeight, this.highestSoffit];
    return height && highest && millimetres(height) > millimetres(highest)
      ? `${soffitTooHigh(height, highest)} It is placed down from the eaves height, which is set: lower that to ${millimetres(this.highestEavesOverSoffit!)} mm or less, or clear it to have it worked out.`
      : undefined;
  }

  /** The pitch of a sloped edge, in degrees. */
  pitch(edge: RoofEdge): number {
    return (
      edge.explicitPitch ??
      this.explicitPitch ??
      resolveDefault(this.defaultsScopes(), "roof", "pitch") ??
      BUILT_IN_ROOF_PITCH_DEGREES
    );
  }

  /** How far the roof reaches past the outside face of the cladding of an edge's wall. */
  overhang(edge: RoofEdge): Distance {
    const explicit = edge.explicitOverhang ?? this.explicitOverhang;
    if (explicit) return explicit;
    const scopes = this.defaultsScopes();
    return Distance.fromJson(
      edge.type === "gable"
        ? (resolveDefault(scopes, "roof", "gableOverhang") ?? BUILT_IN_GABLE_OVERHANG_MM)
        : (resolveDefault(scopes, "roof", "eavesOverhang") ?? BUILT_IN_EAVES_OVERHANG_MM),
    );
  }

  /**
   * How far the outside face of the cladding is from the outside face of an edge's framing. It is the cladding the
   * level's scopes give, the same for every edge, so that virtual walls, which have none, line up with clad walls.
   */
  claddingDepth(): Distance {
    const cladding = resolveWallCladding(this.defaultsScopes());
    return cladding ? claddingDepth(cladding) : Distance.fromJson(0);
  }

  roofing(): Roofing | undefined {
    return resolveRoofing(this.defaultsScopes());
  }

  /** How far below its planes the roof reaches over the walls under it: its glazing bars, under polycarbonate. */
  undersideDepth(): Distance {
    const roofing = this.roofing();
    return roofing?.type === "polycarbonate" ? roofing.bars.depth : Distance.fromJson(0);
  }

  fascia(): Fascia {
    return resolveFascia(this.defaultsScopes());
  }

  soffit(): Soffit | undefined {
    return resolveSoffit(this.defaultsScopes());
  }

  gutter(): Gutter | undefined {
    return resolveGutter(this.defaultsScopes());
  }

  framing(): RoofFraming | undefined {
    return resolveFraming(this.defaultsScopes());
  }

  /** The colour of the finish (paint) on the roofing. */
  paint(): JsonColourRef | undefined {
    return resolveDefault(this.defaultsScopes(), "roof", "colour");
  }
}
