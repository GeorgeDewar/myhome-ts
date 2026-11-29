import { Distance } from "./geom/Distance";
import { resolveDefault, resolveLiningProperty, resolveSashProperty } from "./defaults";
import type {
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

const DEFAULT_DOOR_THICKNESS_METRES = 0.035;
export const DEFAULT_OPENING_HEIGHT_METRES = 2.1;
export const DEFAULT_SASH_DIMENSION_MM = 35;
export const DEFAULT_LINING_THICKNESS_MM = 19;
export const liningSides = ["head", "left", "right", "bottom"] as const satisfies readonly LiningSide[];
export const sashFields = ["widthTop", "widthRight", "widthBottom", "widthLeft", "depth"] as const;
export type SashField = (typeof sashFields)[number];

class ItemGeometry {
  x?: Distance;
  y?: Distance;
  width?: Distance;
  height?: Distance;

  loadGeometry(json: JsonItemGeometry) {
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

export class StandardDoor extends ItemGeometry {
  readonly type = "StandardDoor" as const;
  colour?: string;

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

  static fromJson(json: Extract<JsonOpeningItem, { type: "StandardDoor" }>) {
    const item = new StandardDoor(
      json.hingeSide,
      json.swingDirection,
      json.thickness === undefined ? undefined : Distance.fromJson(json.thickness),
      json.openAngle,
    );
    item.colour = json.colour;
    item.loadGeometry(json);
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "StandardDoor" }> {
    return {
      type: this.type,
      ...this.geometryJson(),
      ...(this.openAngle === undefined ? {} : { openAngle: this.openAngle }),
      hingeSide: this.hingeSide,
      swingDirection: this.swingDirection,
      ...(this.colour === undefined ? {} : { colour: this.colour }),
      ...(this.thickness ? { thickness: this.thickness.toJson() } : {}),
    };
  }
}

export class Window extends ItemGeometry {
  readonly type = "Window" as const;
  sash?: Partial<Record<SashField, Distance>>;
  sashColour?: string;

  constructor(public windowType: WindowType) {
    super();
  }

  static fromJson(json: Extract<JsonOpeningItem, { type: "Window" }>) {
    const item = new Window(json.windowType);
    item.loadGeometry(json);
    item.sashColour = json.sash?.colour;
    if (json.sash !== undefined) {
      item.sash = {};
      for (const field of sashFields) {
        const value = json.sash[field];
        if (value !== undefined) item.sash[field] = Distance.fromJson(value);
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
    return {
      type: this.type,
      windowType: this.windowType,
      ...this.geometryJson(),
      ...(this.sash === undefined && this.sashColour === undefined ? {} : { sash }),
    };
  }
}

export class Post extends ItemGeometry {
  readonly type = "Post" as const;

  static fromJson(json: Extract<JsonOpeningItem, { type: "Post" }>) {
    const item = new Post();
    item.loadGeometry(json);
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "Post" }> {
    return { type: this.type, ...this.geometryJson() };
  }
}

export class SlidingDoor extends ItemGeometry {
  readonly type = "SlidingDoor" as const;
  colour?: string;

  constructor(public thickness?: Distance) {
    super();
  }

  static fromJson(json: Extract<JsonOpeningItem, { type: "SlidingDoor" }>) {
    const item = new SlidingDoor(json.thickness === undefined ? undefined : Distance.fromJson(json.thickness));
    item.colour = json.colour;
    item.loadGeometry(json);
    return item;
  }

  toJson(): Extract<JsonOpeningItem, { type: "SlidingDoor" }> {
    return {
      type: this.type,
      ...this.geometryJson(),
      ...(this.colour === undefined ? {} : { colour: this.colour }),
      ...(this.thickness ? { thickness: this.thickness.toJson() } : {}),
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
  public wall?: Wall;
  public contents: OpeningItem[];
  public faceA?: JsonOpeningFace;
  public faceB?: JsonOpeningFace;
  public lining?: JsonOpeningLining;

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
    if (json.faceA) opening.faceA = copyFace(json.faceA);
    if (json.faceB) opening.faceB = copyFace(json.faceB);
    if (json.lining) opening.lining = copyLining(json.lining);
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
      ...(this.shape === undefined || this.shape === "rectangle" ? {} : { shape: this.shape }),
      distanceAlongWall: this.distanceAlongWall.toPositionJson(),
      width: this.width.toJson(),
      ...(this.height ? { height: this.height.toJson() } : {}),
      ...(this.distanceFromFloor ? { distanceFromFloor: this.distanceFromFloor.toPositionJson() } : {}),
      ...(this.faceA ? { faceA: copyFace(this.faceA) } : {}),
      ...(this.faceB ? { faceB: copyFace(this.faceB) } : {}),
      ...(this.lining ? { lining: copyLining(this.lining) } : {}),
      ...(this.contents.length > 0
        ? {
            contents: this.contents
              .map((content) => content.toJson())
              .sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || (a.y ?? 0) - (b.y ?? 0)),
          }
        : {}),
    };
  }

  // Doors take the exterior defaults if either side of the wall is exterior. Room defaults don't apply, as a door
  // can be between two rooms.
  private doorElement() {
    return this.wall?.isExterior() ? "exteriorDoor" : "interiorDoor";
  }

  private levelScopes() {
    return this.wall?.level?.defaultsScopes() ?? [];
  }

  doorColour(door: StandardDoor | SlidingDoor) {
    return door.colour ?? resolveDefault(this.levelScopes(), this.doorElement(), "colour");
  }

  doorThickness(door: StandardDoor | SlidingDoor) {
    if (door.thickness) return door.thickness;
    const thickness = resolveDefault(this.levelScopes(), this.doorElement(), "thickness");
    return thickness === undefined ? new Distance(DEFAULT_DOOR_THICKNESS_METRES) : Distance.fromJson(thickness);
  }

  sashDimension(window: Window, field: SashField) {
    return (
      window.sash?.[field]?.toJson() ?? resolveSashProperty(this.levelScopes(), field) ?? DEFAULT_SASH_DIMENSION_MM
    );
  }

  sashColour(window: Window) {
    return window.sashColour ?? resolveSashProperty(this.levelScopes(), "colour");
  }

  // The colour's six-digit hex value (without #) if the colour id is defined in the plan
  colourValue(id: string | undefined) {
    const value =
      id === undefined ? undefined : this.wall?.level?.building?.plan?.colours.find((c) => c.id === id)?.value;
    return value !== undefined && /^[0-9a-fA-F]{6}$/.test(value) ? value : undefined;
  }

  trimColour(face: WallFace) {
    const element = this.wall?.isFaceExterior(face) ? "exteriorTrim" : "interiorTrim";
    const trim = (face === "A" ? this.faceA : this.faceB)?.trim;
    return trim?.colour ?? resolveDefault(this.wall?.faceDefaultsScopes(face) ?? [], element, "colour");
  }

  // Like doors, linings don't take room defaults, as an opening can be between two rooms
  private liningOverride<K extends keyof JsonOpeningLiningSide>(side: LiningSide, key: K) {
    return this.lining?.[side]?.[key] ?? this.lining?.[key];
  }

  liningColour(side: LiningSide) {
    return this.liningOverride(side, "colour") ?? resolveLiningProperty(this.levelScopes(), side, "colour");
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
        this.wall?.isFaceExterior(face) ? "exteriorProjection" : "interiorProjection",
      ) ??
      0
    );
  }
}
