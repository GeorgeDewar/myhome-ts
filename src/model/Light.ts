import { resolveDefault, resolveDefaultPath, type DefaultsScopes } from "./defaults";
import { Distance } from "./geom/Distance";
import { Point2D } from "./geom/Point2D";
import { pointInPolygon, roomPolygon } from "./geom/roomPolygon";
import type { CeilingLightMount, JsonCeilingLight, JsonWallLight } from "./json/Document";
import type { Level } from "./Level";
import type { Room } from "./Room";
import type { Wall, WallFace } from "./Wall";

/** A light's output, in lumens, when neither it nor any scope of defaults sets one. */
export const BUILT_IN_LIGHT_LUMENS = 800;
/** A light's colour temperature, in kelvin, when neither it nor any scope of defaults sets one. */
export const BUILT_IN_COLOUR_TEMPERATURE = 3000;
/** How far below its ceiling a pendant's light comes from, in millimetres, when it doesn't set its own. */
export const DEFAULT_PENDANT_DROP_MM = 500;
/** How high a wall light's centre is above the level's floor, in millimetres, when it doesn't set its own. */
export const DEFAULT_WALL_LIGHT_HEIGHT_MM = 1800;
/** Colour temperatures a light can have, in kelvin: the range of electric lights. */
export const COLOUR_TEMPERATURE_RANGE = { min: 1000, max: 10000 } as const;

/** Whether the scopes, nearest first, give a room with no lights of its own a light in their place. */
export const resolveDefaultLighting = (scopes: DefaultsScopes) =>
  (resolveDefaultPath(scopes, ["defaultLighting"]) as boolean | undefined) ?? true;

/** What a light has whether it is on a ceiling or a wall: its output and colour, its own or from the room it is in. */
abstract class Light {
  public name?: string;
  /** Its output in lumens, overriding the defaults. */
  public explicitLumens?: number;
  /** Its colour temperature in kelvin, overriding the defaults. */
  public explicitColourTemperature?: number;

  constructor(public id: string) {}

  /** The room it is in, if any. */
  abstract get room(): Room | undefined;

  /** The scopes of defaults it takes its values from: its room's, or where it is in none, its level's. */
  abstract defaultsScopes(): DefaultsScopes;

  get lumens(): number {
    return this.explicitLumens ?? resolveDefault(this.defaultsScopes(), "light", "lumens") ?? BUILT_IN_LIGHT_LUMENS;
  }

  get colourTemperature(): number {
    return (
      this.explicitColourTemperature ??
      resolveDefault(this.defaultsScopes(), "light", "colourTemperature") ??
      BUILT_IN_COLOUR_TEMPERATURE
    );
  }

  protected lightJson() {
    return {
      ...(this.explicitLumens === undefined ? {} : { lumens: this.explicitLumens }),
      ...(this.explicitColourTemperature === undefined ? {} : { colourTemperature: this.explicitColourTemperature }),
    };
  }

  protected readLight(json: { name?: string; lumens?: number; colourTemperature?: number }) {
    this.name = json.name;
    if (json.lumens !== undefined) this.explicitLumens = json.lumens;
    if (json.colourTemperature !== undefined) this.explicitColourTemperature = json.colourTemperature;
    return this;
  }
}

/** A light on a ceiling: set into it, on its surface, or hung below it. */
export class CeilingLight extends Light {
  public level?: Level;

  constructor(
    id: string,
    public position: Point2D,
    public mount: CeilingLightMount = "surface",
    /** For a pendant, how far below the ceiling its light comes from, overriding the default. */
    public explicitDrop?: Distance,
  ) {
    super(id);
  }

  /** The indoor room whose outline it is in, if any. */
  get room(): Room | undefined {
    const point = { x: this.position.x.metres, y: this.position.y.metres };
    return this.level?.rooms.find((room) => !room.makesFacesExterior && pointInPolygon(point, roomPolygon(room)));
  }

  defaultsScopes(): DefaultsScopes {
    return this.room?.defaultsScopes() ?? this.level?.defaultsScopes() ?? [];
  }

  /** How far below the ceiling its light comes from: a pendant's drop, or none. */
  get drop(): Distance {
    if (this.mount !== "pendant") return new Distance(0);
    return this.explicitDrop ?? Distance.fromJson(DEFAULT_PENDANT_DROP_MM);
  }

  static fromJson(json: JsonCeilingLight): CeilingLight {
    return new CeilingLight(
      json.id,
      Point2D.fromJson(json.position),
      json.mount ?? "surface",
      json.drop === undefined ? undefined : Distance.fromJson(json.drop),
    ).readLight(json);
  }

  toJson(): JsonCeilingLight {
    return {
      id: this.id,
      ...(this.name === undefined ? {} : { name: this.name }),
      position: this.position.toJson(),
      ...(this.mount === "surface" ? {} : { mount: this.mount }),
      ...(this.explicitDrop ? { drop: this.explicitDrop.toJson() } : {}),
      ...this.lightJson(),
    };
  }
}

/** A light mounted on a face of a wall. */
export class WallLight extends Light {
  public wall?: Wall;

  constructor(
    id: string,
    public face: WallFace,
    public distanceAlongWall: Distance,
    /** The height of its centre above the level's floor, overriding the default. */
    public explicitDistanceFromFloor?: Distance,
  ) {
    super(id);
  }

  /** The room against the face it is on, where it is. */
  get room(): Room | undefined {
    return this.wall?.roomAgainst(this.face, this.distanceAlongWall.metres);
  }

  defaultsScopes(): DefaultsScopes {
    return this.room?.defaultsScopes() ?? this.wall?.level?.defaultsScopes() ?? [];
  }

  get distanceFromFloor(): Distance {
    return this.explicitDistanceFromFloor ?? Distance.fromJson(DEFAULT_WALL_LIGHT_HEIGHT_MM);
  }

  static fromJson(json: JsonWallLight): WallLight {
    return new WallLight(
      json.id,
      json.face,
      Distance.fromJson(json.distanceAlongWall),
      json.distanceFromFloor === undefined ? undefined : Distance.fromJson(json.distanceFromFloor),
    ).readLight(json);
  }

  toJson(): JsonWallLight {
    return {
      id: this.id,
      ...(this.name === undefined ? {} : { name: this.name }),
      face: this.face,
      distanceAlongWall: this.distanceAlongWall.toPositionJson(),
      ...(this.explicitDistanceFromFloor ? { distanceFromFloor: this.explicitDistanceFromFloor.toPositionJson() } : {}),
      ...this.lightJson(),
    };
  }
}

export type FixedLight = CeilingLight | WallLight;
