import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import { resolveDefault } from "./defaults";
import { generatedId } from "./idText";
import { Distance } from "./geom/Distance";
import {
  BUILT_IN_CEILING_HEIGHT_MM,
  resolveCeilingLining,
  resolveFloorCovering,
  resolveFloorStructure,
} from "./levelStructure";
import type { JsonRoom, JsonRoomDefaults, JsonRoomLabel } from "./json/Document";
import type { Level } from "./Level";
import { resolveDefaultLighting, type FixedLight } from "./Light";
import { placeRoofEdgeWalls } from "./RoofEdgeWall";
import type { Wall } from "./Wall";

export class Room {
  public level?: Level;
  public defaults?: JsonRoomDefaults;
  /** An outdoor room, such as a verandah, makes the faces of walls against it exterior. */
  public outdoor?: boolean;
  /**
   * An attic space, inside the roof. Until roofs are modelled, it makes the faces of walls against it exterior, as a
   * window in such a wall looks out above the roof.
   */
  public attic?: boolean;
  #walls: readonly Wall[];

  constructor(
    public name: string,
    walls: readonly Wall[],
    public label?: JsonRoomLabel,
    public id: string = generatedId("room"),
  ) {
    this.#walls = walls;
  }

  /** The walls round the room, in order, which can include edges of roofs below (`RoofEdgeWall`), placed by them. */
  get walls(): readonly Wall[] {
    placeRoofEdgeWalls(this.#walls);
    return this.#walls;
  }

  set walls(walls: readonly Wall[]) {
    this.#walls = walls;
  }

  /** `wallsById` has the walls of the room's level, and the edges of roofs below it. */
  static fromJson(json: JsonRoom, wallsById: ReadonlyMap<string, Wall>): Room {
    if (json.walls === undefined) throw new Error(`Room '${json.name}' requires a walls array`);
    const walls = json.walls.map(({ ref }) => {
      if (typeof ref !== "string") throw new Error(`Room '${json.name}' requires a ref for each wall`);
      const wall = wallsById.get(ref);
      if (!wall) throw new Error(`Room '${json.name}' references unknown wall '${ref}'`);
      return wall;
    });
    const label = json.label;
    const room = new Room(
      json.name,
      walls,
      label === undefined
        ? undefined
        : {
            ...(label.text !== undefined ? { text: label.text } : {}),
            ...(label.position !== undefined ? { position: [...label.position] } : {}),
            ...(label.rotation !== undefined ? { rotation: label.rotation } : {}),
            ...(label.fontSize !== undefined ? { fontSize: label.fontSize } : {}),
          },
      json.id,
    );
    if (json.defaults) room.defaults = structuredClone(json.defaults);
    if (json.outdoor) room.outdoor = true;
    if (json.attic) room.attic = true;
    return room;
  }

  toJson(): JsonRoom {
    return {
      id: this.id,
      name: this.name,
      ...(this.outdoor ? { outdoor: true } : {}),
      ...(this.attic ? { attic: true } : {}),
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
      walls: this.walls.map((wall) => ({ ref: wall.id })),
      ...(this.label !== undefined
        ? {
            label: {
              ...this.label,
              ...(this.label.position !== undefined ? { position: [...this.label.position] as [number, number] } : {}),
            },
          }
        : {}),
    };
  }

  defaultsScopes(): DefaultsScopes {
    return [this.defaults, ...(this.level?.defaultsScopes() ?? [])];
  }

  /** Names for the scopes from `defaultsScopes`, in the same order. */
  defaultsScopeNames(): string[] {
    return [this.name, ...(this.level?.defaultsScopeNames() ?? [])];
  }

  /** What holds each scope from `defaultsScopes`, in the same order. */
  defaultsOwners(): DefaultsOwner[] {
    return [this, ...(this.level?.defaultsOwners() ?? [])];
  }

  /** Whether the faces of walls against the room are exterior: it is outdoors, or an attic space. */
  get makesFacesExterior() {
    return this.outdoor === true || this.attic === true;
  }

  /** The room's ceiling height: its own, or its level's. */
  get ceilingHeight(): Distance {
    const own = resolveDefault([this.defaults], "ceiling", "height");
    if (own !== undefined) return Distance.fromJson(own);
    return this.level?.effectiveCeilingHeight ?? Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM);
  }

  get ceilingLining() {
    return resolveCeilingLining(this.defaultsScopes());
  }

  /** Whether the room, with no lights of its own, is lit as if it had one. */
  get defaultLighting(): boolean {
    return resolveDefaultLighting(this.defaultsScopes());
  }

  /** The lights in the room: those on its ceiling and on the faces of walls against it. */
  get lights(): FixedLight[] {
    const level = this.level;
    if (!level) return [];
    return [
      ...level.ceilingLights.filter((light) => light.room === this),
      ...level.walls.flatMap((wall) => wall.lights.filter((light) => light.room === this)),
    ];
  }

  /** The room's floor structure, below its structural floor surface: its own, or its level's. */
  get floorStructure() {
    return resolveFloorStructure(this.defaultsScopes());
  }

  /** What is laid on the room's floor; an outdoor room or an attic space has none, whatever its level sets. */
  get floorCovering() {
    return this.makesFacesExterior ? undefined : resolveFloorCovering(this.defaultsScopes());
  }

  /**
   * How far the room's structural floor surface is below its level's, as for a garage a step down. Only a room sets
   * it. Heights in the room are still measured from the level's surface.
   */
  get floorOffset(): Distance {
    return Distance.fromJson(this.defaults?.floor?.offset ?? 0);
  }
}
