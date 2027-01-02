import { resolveDefaultPath, type DefaultsScope } from "./defaults";
import { wallAreas } from "./geom/enclosedSpaces";
import { frameItems } from "./glazedFrame";
import type { JsonSuggestion } from "./json/Document";
import type { Plan } from "./Plan";

/*
 * What to add to a plan next, for someone new to the app, and how complete that makes the plan. See Suggestions in
 * docs/as-built.md.
 */

/** In the order they are made: each after those it depends on, and then by how much it changes the look of the house. */
export const suggestionOrder: readonly JsonSuggestion[] = [
  "walls",
  "rooms",
  "openings",
  "roof",
  "cladding",
  "linings",
  "floorStructure",
  "floorCoverings",
  "lights",
  "location",
];

export const suggestionNames: Record<JsonSuggestion, string> = {
  walls: "Draw the walls",
  rooms: "Add rooms",
  openings: "Add doors and windows",
  roof: "Add a roof",
  cladding: "Choose the cladding",
  linings: "Line the walls and ceilings",
  floorStructure: "Choose the floor structure",
  floorCoverings: "Choose floor coverings",
  lights: "Add lights",
  location: "Place it on the map",
};

const levelsOf = (plan: Plan) => plan.buildings.flatMap((building) => building.levels);
const wallsOf = (plan: Plan) => levelsOf(plan).flatMap((level) => level.walls);

/** Whether the plan or anything in it chooses a type of finish, which can be to have none. */
const choosesType = (plan: Plan, path: readonly string[]) => {
  const levels = levelsOf(plan);
  const scopes: DefaultsScope[] = [plan, ...plan.buildings, ...levels, ...levels.flatMap((level) => level.rooms)].map(
    ({ defaults }) => defaults,
  );
  return resolveDefaultPath(scopes, [...path, "type"]) !== undefined;
};

export const hasWallLining = (plan: Plan) => choosesType(plan, ["interiorWall", "lining"]);

// One of something anywhere in the plan is enough, as what is left out of the rest, such as a shed's lights, may be
// meant
const isDone: Record<JsonSuggestion, (plan: Plan) => boolean> = {
  walls: (plan) => isDone.rooms(plan) || levelsOf(plan).some((level) => wallAreas(level).areas.length > 0),
  rooms: (plan) => levelsOf(plan).some((level) => level.rooms.length > 0),
  openings: (plan) =>
    wallsOf(plan).some(
      (wall) =>
        wall.openings.some((opening) => opening.contents.some((item) => item.type !== "Post")) ||
        frameItems(wall).length > 0,
    ),
  roof: (plan) => plan.buildings.some((building) => building.roofs.length > 0),
  cladding: (plan) => choosesType(plan, ["exteriorWall", "cladding"]),
  linings: (plan) => hasWallLining(plan) && choosesType(plan, ["ceiling", "lining"]),
  floorStructure: (plan) => choosesType(plan, ["floor", "structure"]),
  floorCoverings: (plan) => choosesType(plan, ["floor", "covering"]),
  lights: (plan) =>
    levelsOf(plan).some((level) => level.ceilingLights.length > 0) ||
    wallsOf(plan).some((wall) => wall.lights.length > 0),
  location: (plan) => plan.georeference !== undefined,
};

export type PlanCompleteness = {
  done: number;
  /** Without those skipped, unless they have been done anyway. */
  total: number;
  /** What to add next, or undefined when nothing is left. */
  next?: JsonSuggestion;
};

export const planCompleteness = (plan: Plan): PlanCompleteness => {
  const done = suggestionOrder.filter((id) => isDone[id](plan));
  const left = suggestionOrder.filter((id) => !done.includes(id) && !plan.skippedSuggestions.includes(id));
  return { done: done.length, total: done.length + left.length, next: left[0] };
};
