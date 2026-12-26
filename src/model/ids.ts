import type { Plan } from "./Plan";
import { generatedId, nameId } from "./idText";

/** The types of item whose ids must differ from each other's, across the whole plan. */
export type IdType =
  "building" | "level" | "room" | "roof" | "wall" | "opening" | "item" | "fence" | "light" | "measurement";

/** Something with an id. */
export type Identified = { id: string };

/** Everything of a type in a plan. */
export const itemsOfType = (plan: Plan, type: IdType): Identified[] => {
  if (type === "building") return plan.buildings;
  if (type === "fence") return plan.fences;
  if (type === "roof") return plan.buildings.flatMap((building) => building.roofs);
  const levels = plan.buildings.flatMap((building) => building.levels);
  if (type === "level") return levels;
  if (type === "room") return levels.flatMap((level) => level.rooms);
  if (type === "measurement") return levels.flatMap((level) => level.measurements);
  const walls = levels.flatMap((level) => level.walls);
  if (type === "wall") return walls;
  if (type === "light")
    return [...levels.flatMap((level) => level.ceilingLights), ...walls.flatMap((wall) => wall.lights)];
  const openings = walls.flatMap((wall) => wall.openings);
  return type === "opening" ? openings : openings.flatMap((opening) => opening.contents);
};

const idsOfType = (plan: Plan, type: IdType) => itemsOfType(plan, type).map((item) => item.id);

/** An id made from a new item's name, or a generated one if the name has no letters or numbers to make it from. */
export const idForName = (plan: Plan, type: IdType, name: string) => {
  const taken = idsOfType(plan, type);
  return nameId(name, taken) || generatedId(type, taken);
};

/** An id for a new item without a name: its type, or another prefix, and random characters. */
export const idWithoutName = (plan: Plan, type: IdType, prefix: string = type) =>
  generatedId(prefix, idsOfType(plan, type));

export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Why an item can't take an id, or undefined if it can. `item` is the one taking it, if it is in the plan already. */
export const idError = (plan: Plan, type: IdType, id: string, item?: Identified): string | undefined => {
  if (id.trim() === "") return "Enter an ID.";
  if (id !== id.trim()) return "An ID can't start or end with a space.";
  if (!ID_PATTERN.test(id))
    return "Use only letters, numbers, hyphens and underscores, starting with a letter or number.";
  if (itemsOfType(plan, type).some((other) => other !== item && other.id === id))
    return `Another ${type === "item" ? "door, window or post" : type} already has this ID.`;
};
