import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import { generatedId } from "./idText";
import { Distance } from "./geom/Distance";
import type { JsonBuilding, JsonDefaults } from "./json/Document";
import { Level } from "./Level";
import { Measurement } from "./Measurement";
import type { Plan } from "./Plan";
import { Roof } from "./Roof";

export class Building {
  public levels: Level[];
  public roofs: Roof[] = [];
  public defaults?: JsonDefaults;
  /** How far the lowest level's structural floor surface is above the ground; none means it is on the ground. */
  public heightAboveGround?: Distance;

  constructor(
    public name: string,
    public plan?: Plan,
    public id: string = generatedId("building"),
  ) {
    this.levels = [];
  }

  static fromJson(json: JsonBuilding): Building {
    const building = new Building(json.name, undefined, json.id);
    if (json.defaults) building.defaults = structuredClone(json.defaults);
    if (json.heightAboveGround) building.heightAboveGround = Distance.fromJson(json.heightAboveGround);
    building.levels = json.levels.map(Level.fromJson);
    building.levels.forEach((level) => (level.building = building));
    building.roofs = (json.roofs ?? []).map((roof) => Roof.fromJson(roof, building.levels));
    building.roofs.forEach((roof) => (roof.building = building));
    building.levels.forEach((level, index) => level.readRooms(json.levels[index]));
    return building;
  }

  toJson(): JsonBuilding {
    return {
      id: this.id,
      name: this.name,
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
      ...(this.heightAboveGround ? { heightAboveGround: this.heightAboveGround.toJson() } : {}),
      levels: this.levels.map((level) => level.toJson()),
      ...(this.roofs.length > 0 ? { roofs: this.roofs.map((roof) => roof.toJson()) } : {}),
    };
  }

  /** The level with the given number, or else the lowest level. */
  levelNumbered(number: number): Level | undefined {
    return (
      this.levels.find((level) => level.number === number) ??
      this.levels.reduce<Level | undefined>(
        (lowest, level) => (!lowest || level.number < lowest.number ? level : lowest),
        undefined,
      )
    );
  }

  /** The plan's measurements between walls on different levels of this building. */
  get measurementsBetweenLevels(): readonly Measurement[] {
    return (this.plan?.measurements ?? []).filter(
      (measurement): measurement is Measurement =>
        measurement instanceof Measurement &&
        !measurement.level &&
        measurement.from.wall.level?.building === this &&
        measurement.to.wall.level?.building === this,
    );
  }

  defaultsScopes(): DefaultsScopes {
    return [this.defaults, ...(this.plan?.defaultsScopes() ?? [])];
  }

  /** What holds each scope from `defaultsScopes`, in the same order. */
  defaultsOwners(): DefaultsOwner[] {
    return [this, ...(this.plan?.defaultsOwners() ?? [])];
  }

  /** Names for the scopes from `defaultsScopes`, in the same order. */
  defaultsScopeNames(): string[] {
    return [`${this.name} defaults`, ...(this.plan?.defaultsScopeNames() ?? [])];
  }
}
