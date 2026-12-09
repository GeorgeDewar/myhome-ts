import type { Building } from "./Building";
import { Distance } from "./geom/Distance";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import { resolveDefault } from "./defaults";
import type { JsonDefaults, JsonLevel } from "./json/Document";
import {
  aboveCeiling,
  BUILT_IN_CEILING_HEIGHT_MM,
  floorStructureDepth,
  resolveCeilingLining,
  resolveFloorStructure,
  type CeilingLining,
  type FloorStructure,
} from "./levelStructure";
import { polygonsOverlap, roomPolygon } from "./geom/roomPolygon";
import { Room } from "./Room";
import { Wall } from "./Wall";

export class Level {
  public walls: Wall[];
  public rooms: Room[];
  public building?: Building;
  public defaults?: JsonDefaults;

  constructor(
    public number: number,
    public name: string,
    public totalHeight?: Distance,
  ) {
    this.walls = [];
    this.rooms = [];
  }

  static fromJson(json: JsonLevel): Level {
    const level = new Level(
      json.number,
      json.name,
      json.totalHeight === undefined ? undefined : Distance.fromJson(json.totalHeight),
    );
    if (json.defaults) level.defaults = structuredClone(json.defaults);
    level.walls = (json.walls ?? []).map(Wall.fromJson);
    level.walls.forEach((wall) => (wall.level = level));
    const wallsById = new Map(level.walls.map((wall) => [wall.id, wall]));
    level.rooms = (json.rooms ?? []).map((room) => Room.fromJson(room, wallsById));
    level.rooms.forEach((room) => {
      room.level = level;
    });
    return level;
  }

  toJson(): JsonLevel {
    return {
      number: this.number,
      name: this.name,
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
      ...(this.totalHeight ? { totalHeight: this.totalHeight.toJson() } : {}),
      ...(this.walls.length > 0 ? { walls: this.walls.map((wall) => wall.toJson()) } : {}),
      ...(this.rooms.length > 0 ? { rooms: this.rooms.map((room) => room.toJson()) } : {}),
    };
  }

  defaultsScopes(): DefaultsScopes {
    return [this.defaults, ...(this.building?.defaultsScopes() ?? [])];
  }

  /** What holds each scope from `defaultsScopes`, in the same order. */
  defaultsOwners(): DefaultsOwner[] {
    return [this, ...(this.building?.defaultsOwners() ?? [])];
  }

  /** Names for the scopes from `defaultsScopes`, in the same order. */
  defaultsScopeNames(): string[] {
    return [`${this.name} defaults`, ...(this.building?.defaultsScopeNames() ?? [])];
  }

  /** The ceiling height the level's defaults set, if any; rooms can set their own. */
  get ceilingHeight() {
    const height = resolveDefault(this.defaultsScopes(), "ceiling", "height");
    return height === undefined ? undefined : Distance.fromJson(height);
  }

  get ceilingLining(): CeilingLining | undefined {
    return resolveCeilingLining(this.defaultsScopes());
  }

  /** The floor structure the level's defaults give, below its structural floor surface. Rooms can set their own. */
  get floorStructure(): FloorStructure | undefined {
    return resolveFloorStructure(this.defaultsScopes());
  }

  /** The next level up in the building, which stacks on this one. */
  get levelAbove(): Level | undefined {
    return this.building?.levels
      .filter((level) => level.number > this.number)
      .reduce<Level | undefined>(
        (nearest, level) => (!nearest || level.number < nearest.number ? level : nearest),
        undefined,
      );
  }

  /** The floor structure that the level above sets for itself, which decides this level's worked-out height. */
  get floorStructureAbove(): FloorStructure | undefined {
    return this.levelAbove?.floorStructure;
  }

  /**
   * The height from this level's structural floor surface to the next level's: the total height if set, or else the
   * ceiling height (2400 when not set) plus the ceiling lining and the floor structure of the level above.
   */
  get height(): Distance {
    return (
      this.totalHeight ??
      (this.ceilingHeight ?? Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM)).plus(
        aboveCeiling(this.ceilingLining, this.floorStructureAbove),
      )
    );
  }

  /** The level's ceiling height, or when none is set, as high as the total height allows, or 2400. */
  get effectiveCeilingHeight(): Distance {
    const set = this.ceilingHeight;
    if (set) return set;
    if (this.totalHeight) return this.totalHeight.minus(aboveCeiling(this.ceilingLining, this.floorStructureAbove));
    return Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM);
  }

  /** The highest ceiling that fits below the given lining and floor structure above, within the level's height. */
  highestCeiling(lining: CeilingLining | undefined, floorAbove: FloorStructure | undefined): Distance {
    return this.height.minus(aboveCeiling(lining, floorAbove));
  }

  /** The level's ceiling height as drawn: no higher than fits below its lining and the floor structure above. */
  get drawnCeilingHeight(): Distance {
    const highest = this.highestCeiling(this.ceilingLining, this.floorStructureAbove);
    const ceiling = this.effectiveCeilingHeight;
    return ceiling.metres > highest.metres ? highest : ceiling;
  }

  /** A room's ceiling height as drawn: no higher than fits below its lining and the floor structure over it. */
  drawnRoomCeilingHeight(room: Room): Distance {
    const highest = this.highestCeiling(room.ceilingLining, this.floorStructureOver(room));
    const ceiling = room.ceilingHeight;
    return ceiling.metres > highest.metres ? highest : ceiling;
  }

  /** How high the wall framing reaches: up to the underside of the floor structure the level above sets for itself. */
  get framingHeight(): Distance {
    return this.height.minus(floorStructureDepth(this.floorStructureAbove));
  }

  /**
   * The floor structure over a room: the deepest of those of the rooms above that overlap it, or where none do, the
   * one the level above sets for itself.
   */
  floorStructureOver(room: Room): FloorStructure | undefined {
    const above = this.levelAbove;
    if (!above) return undefined;
    const outline = roomPolygon(room);
    const structures = above.rooms
      .filter((candidate) => polygonsOverlap(outline, roomPolygon(candidate)))
      .map((candidate) => candidate.floorStructure);
    if (structures.length === 0) return above.floorStructure;
    return structures.reduce((deepest, structure) =>
      floorStructureDepth(structure).metres > floorStructureDepth(deepest).metres ? structure : deepest,
    );
  }

  /**
   * Ceilings that don't fit: where a ceiling, its lining and the floor structure above need more than the level's
   * height. The level's own values are checked against the level above's, and then each room against the rooms above
   * it, unless it needs no more than the level.
   */
  structureProblems(prefix: string): string[] {
    const problems: string[] = [];
    const needed = (ceiling: Distance, lining: CeilingLining | undefined, floorAbove: FloorStructure | undefined) =>
      ceiling.plus(aboveCeiling(lining, floorAbove));
    const report = (where: string, ceiling: Distance, highest: Distance) =>
      problems.push(
        `${where}: the ceiling height of ${millimetres(ceiling)} mm is more than the ${millimetres(highest)} mm that fits below the ceiling lining and the floor structure above, within the level's height of ${millimetres(this.height)} mm.`,
      );
    const height = millimetres(this.height);
    const levelNeeds = millimetres(needed(this.effectiveCeilingHeight, this.ceilingLining, this.floorStructureAbove));
    if (levelNeeds > height) {
      report(prefix, this.effectiveCeilingHeight, this.highestCeiling(this.ceilingLining, this.floorStructureAbove));
    }
    for (const room of this.rooms) {
      const floorAbove = this.floorStructureOver(room);
      const roomNeeds = millimetres(needed(room.ceilingHeight, room.ceilingLining, floorAbove));
      if (roomNeeds <= height || (levelNeeds > height && roomNeeds <= levelNeeds)) continue;
      report(`${prefix}, ${room.name}`, room.ceilingHeight, this.highestCeiling(room.ceilingLining, floorAbove));
    }
    return problems;
  }
}

const millimetres = (distance: Distance) => Math.round(distance.metres * 1000 * 10) / 10;
