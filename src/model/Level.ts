import type { Building } from "./Building";
import { Distance } from "./geom/Distance";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import { resolveDefault } from "./defaults";
import type { JsonDefaults, JsonLevel } from "./json/Document";
import {
  aboveCeiling,
  BUILT_IN_CEILING_HEIGHT_MM,
  resolveCeilingLining,
  resolveStructureAbove,
  type CeilingLining,
  type StructureAbove,
} from "./levelStructure";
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

  get structureAbove(): StructureAbove | undefined {
    return resolveStructureAbove(this.defaultsScopes());
  }

  /**
   * The height from this level's structural floor surface to the next level's: the total height if set, or else the
   * ceiling height (2400 when not set) plus the ceiling lining and the structure above.
   */
  get height(): Distance {
    return (
      this.totalHeight ??
      (this.ceilingHeight ?? Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM)).plus(
        aboveCeiling(this.ceilingLining, this.structureAbove),
      )
    );
  }

  /** The level's ceiling height, or when none is set, as high as the total height allows, or 2400. */
  get effectiveCeilingHeight(): Distance {
    const set = this.ceilingHeight;
    if (set) return set;
    if (this.totalHeight) return this.totalHeight.minus(aboveCeiling(this.ceilingLining, this.structureAbove));
    return Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM);
  }

  /** The highest ceiling that fits below the given lining and structure above, within the level's height. */
  highestCeiling(lining: CeilingLining | undefined, structure: StructureAbove | undefined): Distance {
    return this.height.minus(aboveCeiling(lining, structure));
  }

  /** The level's ceiling height as drawn: no higher than fits below its lining and the structure above. */
  get drawnCeilingHeight(): Distance {
    const highest = this.highestCeiling(this.ceilingLining, this.structureAbove);
    const ceiling = this.effectiveCeilingHeight;
    return ceiling.metres > highest.metres ? highest : ceiling;
  }

  /**
   * Ceilings that don't fit: where the ceiling height, its lining and the structure above need more than the level's
   * total height. The level's own values are checked, and then each room that sets any of them differently.
   */
  structureProblems(prefix: string): string[] {
    const problems: string[] = [];
    const check = (
      where: string,
      ceiling: Distance,
      lining: CeilingLining | undefined,
      structure: StructureAbove | undefined,
    ) => {
      const highest = this.highestCeiling(lining, structure);
      if (millimetres(ceiling) <= millimetres(highest)) return;
      problems.push(
        `${where}: the ceiling height of ${millimetres(ceiling)} mm is more than the ${millimetres(highest)} mm that fits below the ceiling lining and the structure above, within the level's height of ${millimetres(this.height)} mm.`,
      );
    };
    check(prefix, this.effectiveCeilingHeight, this.ceilingLining, this.structureAbove);
    for (const room of this.rooms) {
      const own = room.defaults;
      if (own?.ceiling?.height === undefined && own?.ceiling?.lining === undefined && !own?.structureAbove) continue;
      check(`${prefix}, ${room.name}`, room.ceilingHeight, room.ceilingLining, room.structureAbove);
    }
    return problems;
  }
}

const millimetres = (distance: Distance) => Math.round(distance.metres * 1000 * 10) / 10;
