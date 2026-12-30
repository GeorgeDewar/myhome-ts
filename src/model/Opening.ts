import { colourHex, WHITE } from "./builtInColours";
import { generatedId } from "./idText";
import { Distance } from "./geom/Distance";
import { resolveDefault, resolveGlazingBarProperty, resolveLiningProperty, resolveSashProperty } from "./defaults";
import type { DefaultsOwner } from "./defaults";
import type {
  BevelFace,
  DoorGlazingType,
  DoorPart,
  JsonDoorGlazing,
  JsonDoorGlazingProperties,
  JsonDoorProperties,
  JsonFloorCoveringBoundary,
  JsonBevel,
  JsonGlazingBars,
  JsonItemGeometry,
  JsonOpening,
  JsonOpeningFace,
  JsonOpeningItem,
  JsonOpeningLining,
  JsonOpeningLiningSide,
  JsonSash,
  LiningSide,
} from "./json/Document";
import type { Wall, WallFace } from "./Wall";
import type { WindowType } from "./windowTypes";

export type OpeningItem = StandardDoor | SlidingDoor | Window | Post;

export const DEFAULT_DOOR_THICKNESS_MM = 35;
export const DEFAULT_OPENING_HEIGHT_METRES = 2.1;
export const DEFAULT_SASH_DIMENSION_MM = 35;
export const DEFAULT_LINING_THICKNESS_MM = 19;
export const DEFAULT_POST_DEPTH_MM = 90;
export const liningSides = ["head", "left", "right", "bottom"] as const satisfies readonly LiningSide[];
export const sashSizeFields = ["widthTop", "widthRight", "widthBottom", "widthLeft", "depth"] as const;
export type SashSizeField = (typeof sashSizeFields)[number];
/** Sash fields that must be positive distances. */
export const positiveSashFields = [...sashSizeFields, "glassInset"] as const;
export const sashFields = [...positiveSashFields, "setback"] as const;
export type SashField = (typeof sashFields)[number];
/** Thickness the glass is drawn at, in millimetres. */
export const GLASS_THICKNESS_MM = 4;
export const DEFAULT_GLAZING_BAR_WIDTH_MM = 20;
export const bevelFields = [
  "interiorBevelWidth",
  "interiorBevelDepth",
  "exteriorBevelWidth",
  "exteriorBevelDepth",
] as const;
/** A bevel dimension, on the interior or exterior face of a sash or glazing bar. */
export type BevelField = (typeof bevelFields)[number];
/** The names sash bevel fields go by where they sit alongside glazing bar fields, as in an editor. */
export const sashBevelFieldNames = {
  interiorBevelWidth: "sashInteriorBevelWidth",
  interiorBevelDepth: "sashInteriorBevelDepth",
  exteriorBevelWidth: "sashExteriorBevelWidth",
  exteriorBevelDepth: "sashExteriorBevelDepth",
} as const satisfies Record<BevelField, string>;
export type SashBevelFieldName = (typeof sashBevelFieldNames)[BevelField];
export const glazingBarFields = ["barWidth", "barDepth", ...bevelFields] as const;
export type GlazingBarField = (typeof glazingBarFields)[number];
/** The widths of a glazed door's stiles and rails, which frame its glass. */
export const doorFrameFields = ["widthTop", "widthRight", "widthBottom", "widthLeft"] as const;
export type DoorFrameField = (typeof doorFrameFields)[number];
/** A glazed door's lengths, which must all be positive distances. */
export const doorGlazingFields = [...doorFrameFields, "glassInset"] as const;
export type DoorGlazingField = (typeof doorGlazingFields)[number];
/** Built-in widths of a glazed door's stiles and rails, in millimetres. */
export const DEFAULT_DOOR_FRAME_MM: Record<DoorFrameField, number> = {
  widthTop: 120,
  widthRight: 120,
  widthBottom: 250,
  widthLeft: 120,
};

// Where each bevel field is found in the nested JSON
const bevelFieldPaths: Record<BevelField, [BevelFace, keyof JsonBevel]> = {
  interiorBevelWidth: ["interior", "bevelWidth"],
  interiorBevelDepth: ["interior", "bevelDepth"],
  exteriorBevelWidth: ["exterior", "bevelWidth"],
  exteriorBevelDepth: ["exterior", "bevelDepth"],
};
type Bevelled = { interior?: JsonBevel; exterior?: JsonBevel };

export const readBevelField = (json: Bevelled | undefined, field: BevelField) => {
  const [face, dimension] = bevelFieldPaths[field];
  return json?.[face]?.[dimension];
};

const writeBevelField = (json: Bevelled, field: BevelField, value: number) => {
  const [face, dimension] = bevelFieldPaths[field];
  (json[face] ??= {})[dimension] = value;
};

export const readGlazingBarField = (bars: JsonGlazingBars | undefined, field: GlazingBarField) => {
  if (field === "barWidth") return bars?.width;
  if (field === "barDepth") return bars?.depth;
  return readBevelField(bars, field);
};

const writeGlazingBarField = (bars: JsonGlazingBars, field: GlazingBarField, value: number) => {
  if (field === "barWidth") bars.width = value;
  else if (field === "barDepth") bars.depth = value;
  else writeBevelField(bars, field, value);
};

abstract class Item {
  id: string;
  x?: Distance;
  y?: Distance;
  width?: Distance;
  height?: Distance;

  constructor(idPrefix: "door" | "window" | "post") {
    this.id = generatedId(idPrefix);
  }

  /** Reads what all items share. An item in a glazed wall's frame has no id in the file. */
  loadItem(json: JsonItemGeometry & { id?: string }) {
    if (json.id !== undefined) this.id = json.id;
    this.x = json.x === undefined ? undefined : Distance.fromJson(json.x);
    this.y = json.y === undefined ? undefined : Distance.fromJson(json.y);
    this.width = json.width === undefined ? undefined : Distance.fromJson(json.width);
    this.height = json.height === undefined ? undefined : Distance.fromJson(json.height);
  }

  geometryJson(): JsonItemGeometry {
    return {
      ...(this.x === undefined ? {} : { x: this.x.toPositionJson() }),
      ...(this.y === undefined ? {} : { y: this.y.toPositionJson() }),
      ...(this.width === undefined ? {} : { width: this.width.toJson() }),
      ...(this.height === undefined ? {} : { height: this.height.toJson() }),
    };
  }
}

/** An item in a file; one in a glazed wall's frame has no id. */
type ItemJson<T extends OpeningItem["type"]> = Omit<Extract<JsonOpeningItem, { type: T }>, "id"> & { id?: string };

/** The parts of a door that can each have their own colour. */
export const doorParts = ["faceA", "faceB", "edges"] as const satisfies readonly DoorPart[];

const readDistances = <F extends string>(
  fields: readonly F[],
  read: (field: F) => number | undefined,
): Partial<Record<F, Distance>> | undefined => {
  let distances: Partial<Record<F, Distance>> | undefined;
  for (const field of fields) {
    const value = read(field);
    if (value !== undefined) (distances ??= {} as Partial<Record<F, Distance>>)[field] = Distance.fromJson(value);
  }
  return distances;
};

/** What doors of all kinds have: their colours, and any glass. */
abstract class Door extends Item {
  /** The colour of the whole door, except the parts with their own. */
  colour?: string;
  /** The colours of the door's faces and edges that differ from the rest of it. */
  partColours?: Partial<Record<DoorPart, string>>;
  /** Whether the door has glass; undefined takes it from the defaults. */
  glazingType?: DoorGlazingType;
  /** The widths of the stiles and rails around the glass, and the glass's inset. */
  glazing?: Partial<Record<DoorGlazingField, Distance>>;
  /** Bevels along the edges of the door around the glass. */
  glazingBevels?: Partial<Record<BevelField, Distance>>;
  /** Number of lites across and up the glass; one of each is a single pane. */
  liteColumns = 1;
  liteRows = 1;
  /**
   * A rail across the glass, with its underside at a height above the bottom of the door.
   * TODO: allow several rails, and solid panels between them (docs/todo.md, Doors).
   */
  midRail?: { height: Distance; width?: Distance };
  glazingBars?: Partial<Record<GlazingBarField, Distance>>;
  glazingBarColour?: string;

  constructor() {
    super("door");
  }

  protected loadDoor(json: JsonDoorProperties) {
    this.colour = json.colour;
    for (const part of doorParts) {
      const colour = json[part]?.colour;
      if (colour !== undefined) this.partColours = { ...this.partColours, [part]: colour };
    }
    const glazing = json.glazing;
    if (glazing === undefined) return;
    this.glazingType = glazing.type;
    this.glazing = readDistances(doorGlazingFields, (field) => glazing[field]);
    this.glazingBevels = readDistances(bevelFields, (field) => readBevelField(glazing, field));
    this.liteColumns = glazing.lites?.columns ?? 1;
    this.liteRows = glazing.lites?.rows ?? 1;
    if (glazing.midRail) {
      const { height, width } = glazing.midRail;
      this.midRail = {
        height: Distance.fromJson(height),
        ...(width === undefined ? {} : { width: Distance.fromJson(width) }),
      };
    }
    this.glazingBars = readDistances(glazingBarFields, (field) => readGlazingBarField(glazing.glazingBars, field));
    this.glazingBarColour = glazing.glazingBars?.colour;
  }

  protected coloursJson(): JsonDoorProperties {
    return {
      ...(this.colour === undefined ? {} : { colour: this.colour }),
      ...Object.fromEntries(
        doorParts.flatMap((part) => {
          const colour = this.partColours?.[part];
          return colour === undefined ? [] : [[part, { colour }]];
        }),
      ),
    };
  }

  protected glazingJson(): { glazing?: JsonDoorGlazing } {
    const glazing: JsonDoorGlazing = this.glazingType === undefined ? {} : { type: this.glazingType };
    const lites = {
      ...(this.liteColumns === 1 ? {} : { columns: this.liteColumns }),
      ...(this.liteRows === 1 ? {} : { rows: this.liteRows }),
    };
    if (Object.keys(lites).length > 0) glazing.lites = lites;
    if (this.midRail) {
      const { height, width } = this.midRail;
      glazing.midRail = { height: height.toJson(), ...(width === undefined ? {} : { width: width.toJson() }) };
    }
    for (const field of doorGlazingFields) {
      const value = this.glazing?.[field];
      if (value !== undefined) glazing[field] = value.toJson();
    }
    for (const field of bevelFields) {
      const value = this.glazingBevels?.[field];
      if (value !== undefined) writeBevelField(glazing, field, value.toJson());
    }
    const bars: JsonGlazingBars = this.glazingBarColour === undefined ? {} : { colour: this.glazingBarColour };
    for (const field of glazingBarFields) {
      const value = this.glazingBars?.[field];
      if (value !== undefined) writeGlazingBarField(bars, field, value.toJson());
    }
    if (Object.keys(bars).length > 0) glazing.glazingBars = bars;
    return Object.keys(glazing).length === 0 ? {} : { glazing };
  }
}

export class StandardDoor extends Door {
  readonly type = "StandardDoor" as const;

  constructor(
    public hingeSide: "left" | "right",
    public swingDirection: "in" | "out",
    public thickness?: Distance,
    public openAngle?: number,
  ) {
    super();
  }

  get effectiveOpenAngle() {
    return this.openAngle ?? 90;
  }

  static fromJson(json: ItemJson<"StandardDoor">) {
    const item = new StandardDoor(
      json.hingeSide,
      json.swingDirection,
      json.thickness === undefined ? undefined : Distance.fromJson(json.thickness),
      json.openAngle,
    );
    item.loadDoor(json);
    item.loadItem(json);
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "StandardDoor" }> {
    return {
      id: this.id,
      type: this.type,
      ...this.geometryJson(),
      ...(this.openAngle === undefined ? {} : { openAngle: this.openAngle }),
      hingeSide: this.hingeSide,
      swingDirection: this.swingDirection,
      ...this.coloursJson(),
      ...(this.thickness ? { thickness: this.thickness.toJson() } : {}),
      ...this.glazingJson(),
    };
  }
}

export class Window extends Item {
  readonly type = "Window" as const;
  sash?: Partial<Record<SashField, Distance>>;
  sashColour?: string;
  sashBevels?: Partial<Record<BevelField, Distance>>;
  /** Number of lites across and up the window; one of each is a single pane. */
  liteColumns = 1;
  liteRows = 1;
  glazingBars?: Partial<Record<GlazingBarField, Distance>>;
  glazingBarColour?: string;

  constructor(public windowType: WindowType) {
    super("window");
  }

  static fromJson(json: ItemJson<"Window">) {
    const item = new Window(json.windowType);
    item.loadItem(json);
    item.sashColour = json.sash?.colour;
    if (json.sash !== undefined) {
      item.sash = {};
      for (const field of sashFields) {
        const value = json.sash[field];
        if (value !== undefined) item.sash[field] = Distance.fromJson(value);
      }
      for (const field of bevelFields) {
        const value = readBevelField(json.sash, field);
        if (value !== undefined) (item.sashBevels ??= {})[field] = Distance.fromJson(value);
      }
    }
    item.liteColumns = json.lites?.columns ?? 1;
    item.liteRows = json.lites?.rows ?? 1;
    item.glazingBarColour = json.glazingBars?.colour;
    if (json.glazingBars !== undefined) {
      item.glazingBars = {};
      for (const field of glazingBarFields) {
        const value = readGlazingBarField(json.glazingBars, field);
        if (value !== undefined) item.glazingBars[field] = Distance.fromJson(value);
      }
    }
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "Window" }> {
    const sash: JsonSash = this.sashColour === undefined ? {} : { colour: this.sashColour };
    for (const field of sashFields) {
      const value = this.sash?.[field];
      if (value !== undefined) sash[field] = value.toJson();
    }
    for (const field of bevelFields) {
      const value = this.sashBevels?.[field];
      if (value !== undefined) writeBevelField(sash, field, value.toJson());
    }
    const bars: JsonGlazingBars = this.glazingBarColour === undefined ? {} : { colour: this.glazingBarColour };
    for (const field of glazingBarFields) {
      const value = this.glazingBars?.[field];
      if (value !== undefined) writeGlazingBarField(bars, field, value.toJson());
    }
    const lites = {
      ...(this.liteColumns === 1 ? {} : { columns: this.liteColumns }),
      ...(this.liteRows === 1 ? {} : { rows: this.liteRows }),
    };
    return {
      id: this.id,
      type: this.type,
      windowType: this.windowType,
      ...this.geometryJson(),
      ...(Object.keys(lites).length === 0 ? {} : { lites }),
      ...(this.sash === undefined && this.sashColour === undefined && this.sashBevels === undefined ? {} : { sash }),
      ...(this.glazingBars === undefined && this.glazingBarColour === undefined ? {} : { glazingBars: bars }),
    };
  }
}

/** A post between an opening's items, which windows and doors are hung from and close against. */
export class Post extends Item {
  readonly type = "Post" as const;
  colour?: string;
  depth?: Distance;
  setback?: Distance;

  constructor() {
    super("post");
  }

  static fromJson(json: ItemJson<"Post">) {
    const item = new Post();
    item.loadItem(json);
    if (json.colour !== undefined) item.colour = json.colour;
    if (json.depth !== undefined) item.depth = Distance.fromJson(json.depth);
    if (json.setback !== undefined) item.setback = Distance.fromJson(json.setback);
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "Post" }> {
    return {
      id: this.id,
      type: this.type,
      ...this.geometryJson(),
      ...(this.colour === undefined ? {} : { colour: this.colour }),
      ...(this.depth === undefined ? {} : { depth: this.depth.toJson() }),
      ...(this.setback === undefined ? {} : { setback: this.setback.toJson() }),
    };
  }
}

export class SlidingDoor extends Door {
  readonly type = "SlidingDoor" as const;

  constructor(public thickness?: Distance) {
    super();
  }

  static fromJson(json: ItemJson<"SlidingDoor">) {
    const item = new SlidingDoor(json.thickness === undefined ? undefined : Distance.fromJson(json.thickness));
    item.loadDoor(json);
    item.loadItem(json);
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "SlidingDoor" }> {
    return {
      id: this.id,
      type: this.type,
      ...this.geometryJson(),
      ...this.coloursJson(),
      ...(this.thickness ? { thickness: this.thickness.toJson() } : {}),
      ...this.glazingJson(),
    };
  }
}

// Copies only known properties, so that unexpected ones aren't saved
const copyFace = ({ trim }: JsonOpeningFace): JsonOpeningFace => ({
  ...(trim === undefined ? {} : { trim: { ...(trim.colour === undefined ? {} : { colour: trim.colour }) } }),
});

const liningSideKeys = ["colour", "thickness", "projectionA", "projectionB"] as const;
const copyLiningSide = (side: JsonOpeningLiningSide) => {
  const copy: JsonOpeningLiningSide = {};
  for (const key of liningSideKeys) if (side[key] !== undefined) Object.assign(copy, { [key]: side[key] });
  return copy;
};
const copyLining = (lining: JsonOpeningLining): JsonOpeningLining => {
  const copy: JsonOpeningLining = copyLiningSide(lining);
  for (const side of liningSides) if (lining[side] !== undefined) copy[side] = copyLiningSide(lining[side]);
  return copy;
};

export class Opening {
  public name?: string;
  public wall?: Wall;
  public contents: OpeningItem[];
  public faceA?: JsonOpeningFace;
  public faceB?: JsonOpeningFace;
  public lining?: JsonOpeningLining;
  public floorCoveringBoundary?: JsonFloorCoveringBoundary;
  /**
   * For an opening standing in for a part of a glazed wall's frame, the frame's colour, which its doors and sashes take
   * unless they set their own.
   */
  public frameColour?: string;

  constructor(
    public id: string,
    public width: Distance,
    public distanceAlongWall: Distance,
    public height?: Distance,
    public distanceFromFloor?: Distance,
    public shape?: JsonOpening["shape"],
  ) {
    this.contents = [];
  }

  static fromJson(json: JsonOpening) {
    const opening = new Opening(
      json.id,
      Distance.fromJson(json.width),
      Distance.fromJson(json.distanceAlongWall),
      json.height === undefined ? undefined : Distance.fromJson(json.height),
      json.distanceFromFloor === undefined ? undefined : Distance.fromJson(json.distanceFromFloor),
      json.shape === "rectangle" ? undefined : json.shape,
    );
    opening.name = json.name;
    if (json.faceA) opening.faceA = copyFace(json.faceA);
    if (json.faceB) opening.faceB = copyFace(json.faceB);
    if (json.lining) opening.lining = copyLining(json.lining);
    if (json.floorCoveringBoundary) opening.floorCoveringBoundary = { ...json.floorCoveringBoundary };
    opening.contents = (json.contents ?? []).map((content) => {
      switch (content.type) {
        case "StandardDoor":
          return StandardDoor.fromJson(content);
        case "SlidingDoor":
          return SlidingDoor.fromJson(content);
        case "Window":
          return Window.fromJson(content);
        case "Post":
          return Post.fromJson(content);
        default:
          throw new Error(`Unknown opening item type: ${JSON.stringify(content)}`);
      }
    });
    return opening;
  }

  toJson(): JsonOpening {
    return {
      id: this.id,
      ...(this.name === undefined ? {} : { name: this.name }),
      ...(this.shape === undefined || this.shape === "rectangle" ? {} : { shape: this.shape }),
      distanceAlongWall: this.distanceAlongWall.toPositionJson(),
      width: this.width.toJson(),
      ...(this.height ? { height: this.height.toJson() } : {}),
      ...(this.distanceFromFloor ? { distanceFromFloor: this.distanceFromFloor.toPositionJson() } : {}),
      ...(this.faceA ? { faceA: copyFace(this.faceA) } : {}),
      ...(this.faceB ? { faceB: copyFace(this.faceB) } : {}),
      ...(this.lining ? { lining: copyLining(this.lining) } : {}),
      ...(this.floorCoveringBoundary ? { floorCoveringBoundary: { ...this.floorCoveringBoundary } } : {}),
      ...(this.contents.length > 0
        ? {
            contents: this.contents
              .map((content) => content.toJson())
              .sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || (a.y ?? 0) - (b.y ?? 0)),
          }
        : {}),
    };
  }

  /** The defaults that apply to the opening and its items, nearest first. */
  levelScopes() {
    return this.wall?.level?.defaultsScopes() ?? [];
  }

  /** Names for the scopes from `levelScopes`, in the same order. */
  levelScopeNames() {
    return this.wall?.level?.defaultsScopeNames() ?? [];
  }

  /** Whether a face of the wall is exterior where the opening is, as a long wall can pass several rooms. */
  isFaceExterior(face: WallFace) {
    return this.wall?.isFaceExterior(face, this.distanceAlongWall.metres) ?? false;
  }

  /** What holds each scope from `levelScopes`, in the same order. */
  levelScopeOwners(): DefaultsOwner[] {
    return this.wall?.level?.defaultsOwners() ?? [];
  }

  /**
   * The colour of the face of a door that is on the given face of the wall when the door is closed: the face's own
   * colour, or the door's; or else, on an exterior face, the exterior door colour from the defaults, and then the door
   * colour from the defaults. Room defaults don't apply.
   */
  doorColour(door: StandardDoor | SlidingDoor, face: WallFace) {
    const own = door.partColours?.[face === "A" ? "faceA" : "faceB"] ?? door.colour ?? this.frameColour;
    if (own !== undefined) return own;
    const scopes = this.levelScopes();
    const find = (read: (scope: NonNullable<(typeof scopes)[number]>) => string | undefined) => {
      for (const scope of scopes) {
        const colour = scope ? read(scope) : undefined;
        if (colour !== undefined) return colour;
      }
      return undefined;
    };
    const exterior = this.isFaceExterior(face) ? find((scope) => scope.door?.exterior?.colour) : undefined;
    return exterior ?? find((scope) => scope.door?.colour) ?? WHITE;
  }

  /** The face of the wall taken as the inside for a door's edges: B, unless only B is exterior. */
  doorInteriorFace(): WallFace {
    return this.isFaceExterior("B") && !this.isFaceExterior("A") ? "A" : "B";
  }

  /** The colour of a door's edges: their own, or the door's, or else that of its face on the inside. */
  doorEdgeColour(door: StandardDoor | SlidingDoor) {
    return door.partColours?.edges ?? door.colour ?? this.doorColour(door, this.doorInteriorFace());
  }

  // The first value a scope's door glazing defaults give
  private doorGlazingDefault<T>(read: (glazing: JsonDoorGlazingProperties) => T | undefined) {
    for (const scope of this.levelScopes()) {
      const glazing = scope?.door?.glazing;
      const value = glazing === undefined ? undefined : read(glazing);
      if (value !== undefined) return value;
    }
    return undefined;
  }

  /**
   * Whether a door has glass: its own glazing type, or else the defaults'. Solid unless one says otherwise, but in a
   * glazed wall's frame, glazed unless the door itself is solid, as the defaults are for doors in other walls.
   */
  doorGlazed(door: StandardDoor | SlidingDoor) {
    if (this.frameColour !== undefined) return door.glazingType !== "none";
    return (door.glazingType ?? this.doorGlazingDefault((glazing) => glazing.type)) === "glazed";
  }

  /** The width of a glazed door's stile or rail in millimetres: its own, or else from the defaults. */
  doorFrameWidth(door: StandardDoor | SlidingDoor, field: DoorFrameField) {
    return (
      door.glazing?.[field]?.toJson() ??
      this.doorGlazingDefault((glazing) => glazing[field]) ??
      DEFAULT_DOOR_FRAME_MM[field]
    );
  }

  /** The width of a glazed door's middle rail in millimetres: its own, or else the top rail's. */
  doorMidRailWidth(door: StandardDoor | SlidingDoor) {
    return door.midRail?.width?.toJson() ?? this.doorFrameWidth(door, "widthTop");
  }

  /**
   * Distance from the interior face of a door to the interior surface of its glass, in millimetres, or undefined if
   * the glass is centred in the door.
   */
  doorGlassInset(door: StandardDoor | SlidingDoor) {
    return door.glazing?.glassInset?.toJson() ?? this.doorGlazingDefault((glazing) => glazing.glassInset);
  }

  /** A bevel dimension of a door's edges around its glass, in millimetres; square unless set. */
  doorGlazingBevel(door: StandardDoor | SlidingDoor, field: BevelField) {
    return (
      door.glazingBevels?.[field]?.toJson() ?? this.doorGlazingDefault((glazing) => readBevelField(glazing, field)) ?? 0
    );
  }

  /**
   * A dimension of a door's glazing bars in millimetres: its own, or else from the door glazing defaults. Bars are
   * as thick as the door unless set, and have square edges unless a bevel is set.
   */
  doorGlazingBarDimension(door: StandardDoor | SlidingDoor, field: GlazingBarField) {
    const value =
      door.glazingBars?.[field]?.toJson() ??
      this.doorGlazingDefault((glazing) => readGlazingBarField(glazing.glazingBars, field));
    if (value !== undefined) return value;
    if (field === "barWidth") return DEFAULT_GLAZING_BAR_WIDTH_MM;
    if (field === "barDepth") return this.doorThickness(door).toJson();
    return 0;
  }

  /** The colour of a door's glazing bars on the given face of the wall: their own, or else the door's face's. */
  doorGlazingBarColour(door: StandardDoor | SlidingDoor, face: WallFace) {
    return (
      door.glazingBarColour ??
      this.doorGlazingDefault((glazing) => glazing.glazingBars?.colour) ??
      this.doorColour(door, face)
    );
  }

  doorThickness(door: StandardDoor | SlidingDoor) {
    if (door.thickness) return door.thickness;
    const thickness = resolveDefault(this.levelScopes(), "door", "thickness");
    return Distance.fromJson(thickness ?? DEFAULT_DOOR_THICKNESS_MM);
  }

  sashDimension(window: Window, field: SashSizeField) {
    return (
      window.sash?.[field]?.toJson() ?? resolveSashProperty(this.levelScopes(), field) ?? DEFAULT_SASH_DIMENSION_MM
    );
  }

  /**
   * Distance from the interior face of the sash to the interior surface of the glass, in millimetres, or undefined
   * if the glass is centred in the sash.
   */
  glassInset(window: Window) {
    return window.sash?.glassInset?.toJson() ?? this.inheritedGlassInset();
  }

  /** The glass inset a window would have without its own override, in millimetres. */
  inheritedGlassInset() {
    return resolveSashProperty(this.levelScopes(), "glassInset");
  }

  /** A sash bevel dimension in millimetres: the window's own, or else from the defaults, or else square. */
  sashBevelDimension(window: Window, field: BevelField) {
    return window.sashBevels?.[field]?.toJson() ?? this.inheritedSashBevelDimension(field);
  }

  /** The sash bevel dimension a window would have without its own override, in millimetres. */
  inheritedSashBevelDimension(field: BevelField) {
    for (const scope of this.levelScopes()) {
      const value = readBevelField(scope?.window?.sash, field);
      if (value !== undefined) return value;
    }
    return 0;
  }

  /** Distance from the wall's exterior face to the sash's exterior face, in millimetres. */
  /** A post's colour: its own, then the defaults, then the opening's lining colour for all sides. */
  postColour(post: Post) {
    return (
      post.colour ??
      resolveDefault(this.levelScopes(), "post", "colour") ??
      this.lining?.colour ??
      resolveDefault(this.levelScopes(), "openingLining", "colour") ??
      WHITE
    );
  }

  /** A post's depth through the wall, in millimetres. */
  postDepth(post: Post) {
    return post.depth?.toJson() ?? resolveDefault(this.levelScopes(), "post", "depth") ?? DEFAULT_POST_DEPTH_MM;
  }

  /** Distance from the wall's exterior face to a post's exterior face, in millimetres. */
  postSetback(post: Post) {
    return post.setback?.toJson() ?? resolveDefault(this.levelScopes(), "post", "setback") ?? 0;
  }

  sashSetback(window: Window) {
    return window.sash?.setback?.toJson() ?? this.inheritedSashSetback();
  }

  /** The sash setback a window would have without its own override, in millimetres. */
  inheritedSashSetback() {
    return resolveSashProperty(this.levelScopes(), "setback") ?? 0;
  }

  sashColour(window: Window) {
    return window.sashColour ?? this.frameColour ?? resolveSashProperty(this.levelScopes(), "colour") ?? WHITE;
  }

  /**
   * A glazing bar dimension in millimetres: the window's own, or else from the defaults. Bars are as deep as the
   * sash unless set, and have square edges unless a bevel is set.
   */
  glazingBarDimension(window: Window, field: GlazingBarField) {
    return window.glazingBars?.[field]?.toJson() ?? this.inheritedGlazingBarDimension(window, field);
  }

  /** The glazing bar dimension the window would have without its own override, in millimetres. */
  inheritedGlazingBarDimension(window: Window, field: GlazingBarField) {
    const value = resolveGlazingBarProperty(this.levelScopes(), (bars) => readGlazingBarField(bars, field));
    if (value !== undefined) return value;
    if (field === "barWidth") return DEFAULT_GLAZING_BAR_WIDTH_MM;
    if (field === "barDepth") return this.sashDimension(window, "depth");
    return 0;
  }

  glazingBarColour(window: Window) {
    return (
      window.glazingBarColour ??
      resolveGlazingBarProperty(this.levelScopes(), (bars) => bars.colour) ??
      this.sashColour(window)
    );
  }

  /**
   * The face of the wall that a window's exterior faces: the wall's exterior face, or face A if neither or both
   * faces are exterior.
   */
  windowExteriorFace(): WallFace {
    return this.isFaceExterior("B") && !this.isFaceExterior("A") ? "B" : "A";
  }

  /**
   * How far a face's finished surface is from the wall's line at the opening, in metres: half the framing plus that
   * face's wall lining, which the opening's reveal and contents span.
   */
  faceOffset(face: WallFace) {
    return this.wall?.finishedOffset(face, this.distanceAlongWall.metres) ?? 0;
  }

  /**
   * Whether the opening is a doorway between two indoor rooms whose floors meet in it, so that it has a floor covering
   * boundary: it comes down to the floor, or below the top of a covering there. A door to outside has none, as the
   * covering ends at its sill.
   */
  get joinsFloors() {
    const rooms = (["A", "B"] as const).map((face) => this.wall?.roomAgainst(face, this.distanceAlongWall.metres));
    const [a, b] = rooms;
    if (!a || !b || a === b || a.makesFacesExterior || b.makesFacesExterior) return false;
    const tops = [a, b].map((room) => (room.floorCovering?.thickness.metres ?? 0) - room.floorOffset.metres);
    const bottom = this.distanceFromFloor?.metres ?? 0;
    return bottom <= 0 || bottom < Math.max(...tops);
  }

  /** The face that the opening's closed hinged doors are flush with, if they all swing to the same side, or the middle. */
  automaticFloorBoundary(): NonNullable<JsonFloorCoveringBoundary["position"]> {
    const swings = new Set(
      this.contents.flatMap((item) => (item.type === "StandardDoor" ? [item.swingDirection] : [])),
    );
    if (swings.size !== 1) return "middle";
    return swings.has("in") ? "faceA" : "faceB";
  }

  /**
   * How far from the wall's line the floor covering changes in a doorway between two rooms, in metres, positive towards
   * face A. It is no further than the wall's finished faces.
   */
  floorBoundaryOffset() {
    const position = this.floorCoveringBoundary?.position ?? this.automaticFloorBoundary();
    if (position === "middle" || !this.joinsFloors) return 0;
    const [faceA, faceB] = [this.faceOffset("A"), this.faceOffset("B")];
    const setback = (this.floorCoveringBoundary?.setback ?? 0) / 1000;
    return position === "faceA" ? Math.max(faceA - setback, -faceB) : Math.min(setback - faceB, faceA);
  }

  // The colour's six-digit hex value (without #) if the id names a plan or built-in colour
  colourValue(id: string | undefined) {
    return colourHex(this.wall?.level?.building?.plan?.colours ?? [], id);
  }

  trimColour(face: WallFace) {
    const element = this.isFaceExterior(face) ? "exteriorTrim" : "interiorTrim";
    const trim = (face === "A" ? this.faceA : this.faceB)?.trim;
    // The room against the face where the opening is, as a long wall can have several
    const scopes = this.wall?.faceDefaultsScopes(face, this.distanceAlongWall.metres) ?? [];
    return trim?.colour ?? resolveDefault(scopes, element, "colour") ?? WHITE;
  }

  // Like doors, linings don't take room defaults, as an opening can be between two rooms
  private liningOverride<K extends keyof JsonOpeningLiningSide>(side: LiningSide, key: K) {
    return this.lining?.[side]?.[key] ?? this.lining?.[key];
  }

  liningColour(side: LiningSide) {
    return this.liningOverride(side, "colour") ?? resolveLiningProperty(this.levelScopes(), side, "colour") ?? WHITE;
  }

  /** Thickness in millimetres; zero means there is no lining on that side. */
  liningThickness(side: LiningSide) {
    return (
      this.liningOverride(side, "thickness") ??
      resolveLiningProperty(this.levelScopes(), side, "thickness") ??
      DEFAULT_LINING_THICKNESS_MM
    );
  }

  /** How far the lining stands out from the given wall face, in millimetres. */
  liningProjection(side: LiningSide, face: WallFace) {
    return (
      this.liningOverride(side, face === "A" ? "projectionA" : "projectionB") ??
      resolveLiningProperty(
        this.levelScopes(),
        side,
        this.isFaceExterior(face) ? "exteriorProjection" : "interiorProjection",
      ) ??
      0
    );
  }
}
