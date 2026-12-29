// Upgrades plan files written in older formats to the current one. Each step works on the plain JSON, as it
// was written in its day, rather than on the model, so that it keeps working as the model changes. A step
// is never changed once released. Steps run before validation, so they assume nothing about the file and
// leave anything unexpected for validation to report.

import { giveIdsAndNames } from "./upgradeIds";

type JsonObject = Record<string, unknown>;

/** A step bringing a plan from format `to - 1` to format `to`. */
type Upgrade = { to: number; description: string; apply: (plan: JsonObject) => void };

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const objects = (value: unknown): JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** The defaults of the plan, its buildings and their levels. */
const defaultsScopes = (plan: JsonObject): JsonObject[] =>
  [
    plan.defaults,
    ...objects(plan.buildings).flatMap((building) => [
      building.defaults,
      ...objects(building.levels).map((level) => level.defaults),
    ]),
  ].filter(isObject);

/** Renames a property, unless the new name is already taken, in which case validation reports the old one. */
const rename = (object: JsonObject, from: string, to: string) => {
  if (!(from in object) || to in object) return;
  const entries = Object.entries(object).map(([key, value]): [string, unknown] => [key === from ? to : key, value]);
  for (const key of Object.keys(object)) delete object[key];
  Object.assign(object, Object.fromEntries(entries));
};

const UPGRADES: readonly Upgrade[] = [
  {
    to: 2,
    description: "Rename the opening lining defaults from lining to openingLining",
    apply: (plan) => defaultsScopes(plan).forEach((defaults) => rename(defaults, "lining", "openingLining")),
  },
  {
    to: 3,
    description: "Give every wall a type (timber framed), and keep wall widths under the type in the defaults",
    apply: (plan) => {
      for (const building of objects(plan.buildings)) {
        for (const level of objects(building.levels)) {
          for (const wall of objects(level.walls)) if (!("type" in wall)) wall.type = "timberFramed";
        }
      }
      for (const defaults of defaultsScopes(plan)) {
        const wall = defaults.wall;
        if (!isObject(wall) || !("width" in wall) || "timberFramed" in wall) continue;
        const { width, ...rest } = wall;
        defaults.wall = { ...rest, timberFramed: { width } };
      }
    },
  },
  {
    // Nothing to change: the new format only marks plans that may name built-in colours, which older versions drop
    to: 4,
    description: "Allow colours to refer to the built-in colours (white, grey and pine)",
    apply: () => {},
  },
  {
    to: 5,
    description: "Make the interior door colour the colour of all doors, with the exterior colour for exterior faces",
    apply: (plan) => {
      for (const defaults of defaultsScopes(plan)) {
        const door = defaults.door;
        if (!isObject(door) || !isObject(door.interior) || "colour" in door) continue;
        const { colour, ...rest } = door.interior;
        if (Object.keys(rest).length > 0) continue;
        const entries = Object.entries(door).flatMap(([key, value]): [string, unknown][] =>
          key === "interior" ? (colour === undefined ? [] : [["colour", colour]]) : [[key, value]],
        );
        for (const key of Object.keys(door)) delete door[key];
        Object.assign(door, Object.fromEntries(entries));
      }
    },
  },
  {
    to: 6,
    description: "Give everything an ID that is unique for its type, and names to items whose IDs were chosen",
    apply: giveIdsAndNames,
  },
  {
    to: 7,
    description: "Move measurements from levels to the plan, with where they were taken on the face they start from",
    apply: (plan) => {
      const moved: JsonObject[] = [];
      for (const building of objects(plan.buildings)) {
        for (const level of objects(building.levels)) {
          if (!Array.isArray(level.measurements)) continue;
          for (const { distanceAlongWall, ...measurement } of objects(level.measurements)) {
            if (distanceAlongWall !== undefined && isObject(measurement.from)) {
              measurement.from = { ...measurement.from, distanceAlong: distanceAlongWall };
            }
            moved.push(measurement);
          }
          delete level.measurements;
        }
      }
      if (moved.length > 0) plan.measurements = moved;
    },
  },
];

/**
 * The version of the plan file format this app reads and writes. It increases only for changes that older
 * versions of the app would misread, not for new optional properties, and each increase has an upgrade. An older
 * version that meets new optional properties sees that the plan doesn't survive being read and written back out
 * (`PlanFormat.incomplete`), and saves nothing.
 */
export const PLAN_FORMAT_VERSION = UPGRADES.at(-1)?.to ?? 1;

/** The format a plan file says it is in; files from before formats were numbered are format 1. */
export const formatVersionOf = (input: unknown): number => {
  const version = isObject(input) ? input.formatVersion : undefined;
  return typeof version === "number" && Number.isInteger(version) && version >= 1 ? version : 1;
};

export type UpgradeResult = {
  /** The plan, upgraded; the input itself if it needed nothing. */
  json: unknown;
  /** The format it was in. */
  from: number;
  /** What each step did, in order. */
  steps: string[];
};

/** Brings a plan file in an older format up to the current one. Newer formats are left as they are. */
export function upgradePlanJson(input: unknown): UpgradeResult {
  const from = formatVersionOf(input);
  const needed = UPGRADES.filter((upgrade) => upgrade.to > from);
  if (!isObject(input) || needed.length === 0) return { json: input, from, steps: [] };
  const json = structuredClone(input);
  for (const upgrade of needed) upgrade.apply(json);
  json.formatVersion = PLAN_FORMAT_VERSION;
  return { json, from, steps: needed.map((upgrade) => upgrade.description) };
}
