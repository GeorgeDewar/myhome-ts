import { Building } from "./Building";
import { Fence } from "./Fence";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import type {
  JsonColour,
  JsonDefaults,
  JsonGeoreference,
  JsonMaterial,
  JsonPlan,
  JsonSuggestion,
} from "./json/Document";
import { PLAN_FORMAT_VERSION, upgradePlanJson } from "./json/upgrades";
import { Measurement, OpeningMeasurement, type PlanMeasurement } from "./Measurement";
import { validatePlanJson } from "./json/validatePlan";

export { PLAN_FORMAT_VERSION };

/** How a plan's file format compared with this app's when it was opened. */
export type PlanFormat = {
  /** The format the file was in. */
  from: number;
  /** What upgrading it to the current format did, if it was older. */
  upgrades: readonly string[];
  /** Whether the file was written by a newer version of the app, which this one may misread. */
  newer: boolean;
  /**
   * Whether the file has data that this app doesn't read, and so wouldn't write back: probably settings from a newer
   * version of the app, if the format wasn't changed for them, or else data that isn't valid.
   */
  incomplete: boolean;
};

/** Whether a plan can't be saved without losing data that the app didn't read. */
export const losesDataOnSaving = (plan: Plan) =>
  plan.format !== undefined && (plan.format.newer || plan.format.incomplete);

// JSON with its objects' keys in order and undefined properties left out, for comparing
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : typeof value === "object" && value !== null
      ? Object.fromEntries(
          Object.keys(value)
            .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value;

/** Whether two plan files say the same, whatever format version they give. */
const samePlanJson = (a: unknown, b: unknown) => {
  const withoutVersion = (value: unknown) => {
    const result = canonical(value);
    if (typeof result === "object" && result !== null) delete (result as Record<string, unknown>).formatVersion;
    return JSON.stringify(result);
  };
  return withoutVersion(a) === withoutVersion(b);
};

export class Plan {
  public buildings: Building[];
  public fences: Fence[];
  /** Of walls and openings together, in the order they are saved. */
  public measurements: PlanMeasurement[] = [];
  public colours: JsonColour[];
  public materials: JsonMaterial[];
  public defaults?: JsonDefaults;
  public georeference?: JsonGeoreference;
  /** Suggestions of what to add next that aren't to be made again. */
  public skippedSuggestions: JsonSuggestion[] = [];
  /** Set for a plan read from a file. */
  public format?: PlanFormat;

  constructor(
    public schema?: string,
    public readonly loadWarnings: readonly string[] = [],
  ) {
    this.buildings = [];
    this.fences = [];
    this.colours = [];
    this.materials = [];
  }

  static fromJson(input: unknown): Plan {
    const upgraded = upgradePlanJson(input);
    const { document, warnings } = validatePlanJson(upgraded.json);
    const newer = upgraded.from > PLAN_FORMAT_VERSION;
    if (newer) {
      warnings.unshift(
        `This plan was saved by a newer version of MyHome (file format ${upgraded.from}; this version reads format ${PLAN_FORMAT_VERSION}). Parts of it may be missing or wrong, and saving it here may lose data.`,
      );
    }
    const plan = new Plan(document.$schema, warnings);
    plan.format = { from: upgraded.from, upgrades: upgraded.steps, newer, incomplete: false };
    if (document.georeference) {
      const { latitude, longitude, bearing } = document.georeference;
      plan.georeference = { latitude, longitude, bearing };
    }
    plan.buildings = (document.buildings ?? []).map(Building.fromJson);
    plan.fences = (document.fences ?? []).map(Fence.fromJson);
    const walls = plan.buildings.flatMap((building) => building.levels.flatMap((level) => level.walls));
    const wallsById = new Map(walls.map((wall) => [wall.id, wall]));
    const openingsById = new Map(
      walls.flatMap((wall) => wall.openings.map((opening) => [opening.id, opening] as const)),
    );
    plan.measurements = (document.measurements ?? []).map((item) =>
      "opening" in item.from || "opening" in item.to
        ? OpeningMeasurement.fromJson(item, wallsById, openingsById)
        : Measurement.fromJson(item, wallsById),
    );
    plan.colours = (document.colours ?? []).map((colour) => ({ ...colour }));
    plan.materials = structuredClone(document.materials ?? []);
    plan.skippedSuggestions = [...(document.skippedSuggestions ?? [])];
    if (document.defaults) plan.defaults = structuredClone(document.defaults);
    plan.buildings.forEach((building) => (building.plan = plan));
    plan.fences.forEach((fence) => (fence.plan = plan));
    warnings.push(
      ...plan.ceilingProblems().map((problem) => `${problem} The ceiling is drawn as high as fits.`),
      ...plan.roofs().flatMap(({ roof, name }) => {
        const placed = roof.placedSoffitProblem;
        return [...roof.soffitProblems(), ...(placed ? [placed] : [])].map((problem) => `${name}: ${problem}`);
      }),
    );
    // Validation reports and leaves out what it doesn't know, such as properties added by a newer version of the app
    // without changing the format, and writing the plan back out shows whether anything was left out
    plan.format.incomplete = !newer && !samePlanJson(upgraded.json, plan.toJson());
    return plan;
  }

  private roofs() {
    return this.buildings.flatMap((building) =>
      building.roofs.map((roof) => ({ roof, name: `${building.name}, ${roof.name}` })),
    );
  }

  /** Heights that are set but don't fit, which the editors refuse: ceilings', and soffits' (`Roof.soffitProblems`). */
  structureProblems(): string[] {
    return [
      ...this.ceilingProblems(),
      ...this.roofs().flatMap(({ roof, name }) => roof.soffitProblems().map((problem) => `${name}: ${problem}`)),
    ];
  }

  /** Ceilings that don't fit below the floor structure above within their level's height (`Level.structureProblems`). */
  private ceilingProblems(): string[] {
    return this.buildings.flatMap((building) =>
      building.levels.flatMap((level) => level.structureProblems(`${building.name}, ${level.name}`)),
    );
  }

  toJson(): JsonPlan {
    return {
      ...(this.schema === undefined ? {} : { $schema: this.schema }),
      formatVersion: PLAN_FORMAT_VERSION,
      ...(this.georeference === undefined ? {} : { georeference: { ...this.georeference } }),
      ...(this.colours.length > 0 ? { colours: this.colours.map((colour) => ({ ...colour })) } : {}),
      ...(this.materials.length > 0 ? { materials: structuredClone(this.materials) } : {}),
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
      ...(this.skippedSuggestions.length > 0 ? { skippedSuggestions: [...this.skippedSuggestions] } : {}),
      ...(this.fences.length > 0 ? { fences: this.fences.map((fence) => fence.toJson()) } : {}),
      ...(this.measurements.length > 0 ? { measurements: this.measurements.map((item) => item.toJson()) } : {}),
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
