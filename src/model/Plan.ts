import { Building } from "./Building";
import { Fence } from "./Fence";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import type { JsonColour, JsonDefaults, JsonGeoreference, JsonPlan } from "./json/Document";
import { validatePlanJson } from "./json/validatePlan";

/**
 * The version of the plan file format this app reads and writes. Increase it only for changes that
 * older versions of the app would misread, not for new optional properties.
 */
export const PLAN_FORMAT_VERSION = 1;

export class Plan {
  public buildings: Building[];
  public fences: Fence[];
  public colours: JsonColour[];
  public defaults?: JsonDefaults;
  public georeference?: JsonGeoreference;

  constructor(
    public schema?: string,
    public readonly loadWarnings: readonly string[] = [],
  ) {
    this.buildings = [];
    this.fences = [];
    this.colours = [];
  }

  static fromJson(input: unknown): Plan {
    const { document, warnings } = validatePlanJson(input);
    const formatVersion = document.formatVersion ?? 1;
    if (formatVersion > PLAN_FORMAT_VERSION) {
      warnings.unshift(
        `This plan was saved by a newer version of MyHome (file format ${formatVersion}; this version reads format ${PLAN_FORMAT_VERSION}). Parts of it may be missing or wrong, and saving it here may lose data.`,
      );
    }
    const plan = new Plan(document.$schema, warnings);
    if (document.georeference) {
      const { latitude, longitude, bearing } = document.georeference;
      plan.georeference = { latitude, longitude, bearing };
    }
    plan.buildings = (document.buildings ?? []).map(Building.fromJson);
    plan.fences = (document.fences ?? []).map(Fence.fromJson);
    plan.colours = (document.colours ?? []).map((colour) => ({ ...colour }));
    if (document.defaults) plan.defaults = structuredClone(document.defaults);
    plan.buildings.forEach((building) => (building.plan = plan));
    return plan;
  }

  toJson(): JsonPlan {
    return {
      ...(this.schema === undefined ? {} : { $schema: this.schema }),
      formatVersion: PLAN_FORMAT_VERSION,
      ...(this.georeference === undefined ? {} : { georeference: { ...this.georeference } }),
      ...(this.colours.length > 0 ? { colours: this.colours.map((colour) => ({ ...colour })) } : {}),
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
      ...(this.fences.length > 0 ? { fences: this.fences.map((fence) => fence.toJson()) } : {}),
      ...(this.buildings.length > 0 ? { buildings: this.buildings.map((building) => building.toJson()) } : {}),
    };
  }

  defaultsScopes(): DefaultsScopes {
    return [this.defaults];
  }

  /** What holds each scope from `defaultsScopes`, in the same order. */
  defaultsOwners(): DefaultsOwner[] {
    return [this];
  }

  /** Names for the scopes from `defaultsScopes`, in the same order. */
  defaultsScopeNames(): string[] {
    return ["Plan defaults"];
  }

  getWallsOnLevel(level: number) {
    return this.buildings.flatMap((building) => building.levels.find((l) => l.number === level)?.walls ?? []);
  }

  getRoomsOnLevel(level: number) {
    return this.buildings.flatMap(
      (building) => building.levels.find((candidate) => candidate.number === level)?.rooms ?? [],
    );
  }
}
