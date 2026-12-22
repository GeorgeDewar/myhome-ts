import { frameItems } from "./glazedFrame";
import type { Plan } from "./Plan";
import { defaultsFields } from "./defaultsFields";

// Replaces every `colour` property with the old id in a fragment of plan JSON, such as defaults or a face; in these
// fragments every `colour` is a reference to a colour definition.
const renameInJson = (value: unknown, from: string, to: string) => {
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "colour" && child === from) (value as Record<string, unknown>)[key] = to;
    else renameInJson(child, from, to);
  }
};

/** Points every reference to the colour id `from` at `to` instead. */
export const renameColourReferences = (plan: Plan, from: string, to: string) => {
  const rename = (value: string | undefined) => (value === from ? to : value);
  renameInJson(plan.defaults, from, to);
  for (const fence of plan.fences) fence.explicitColour = rename(fence.explicitColour);
  for (const building of plan.buildings) {
    renameInJson(building.defaults, from, to);
    for (const roof of building.roofs) renameInJson(roof.defaults, from, to);
    for (const level of building.levels) {
      renameInJson(level.defaults, from, to);
      for (const room of level.rooms) renameInJson(room.defaults, from, to);
      for (const wall of level.walls) {
        wall.explicitColour = rename(wall.explicitColour);
        for (const opening of wall.openings) {
          renameInJson(opening.faceA, from, to);
          renameInJson(opening.faceB, from, to);
          renameInJson(opening.lining, from, to);
        }
        // The items in openings, and in a glazed wall's frame
        for (const item of [...wall.openings.flatMap((opening) => opening.contents), ...frameItems(wall)]) {
          if (item.type === "StandardDoor" || item.type === "SlidingDoor" || item.type === "Post") {
            item.colour = rename(item.colour);
            if (item.type !== "Post") {
              if (item.partColours) {
                item.partColours = Object.fromEntries(
                  Object.entries(item.partColours).map(([part, colour]) => [part, rename(colour)]),
                );
              }
              item.glazingBarColour = rename(item.glazingBarColour);
            }
          } else if (item.type === "Window") {
            item.sashColour = rename(item.sashColour);
            item.glazingBarColour = rename(item.glazingBarColour);
          }
        }
      }
    }
  }
};

// The paths below `path` in a fragment of plan JSON whose `colour` is the id
const colourPaths = (value: unknown, id: string, path: string[] = []): string[][] => {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === "colour" && child === id ? [[...path, key]] : colourPaths(child, id, [...path, key]),
  );
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * Where the colour `id` is used, one line for each scope of defaults that uses it, naming the settings, then one for
 * each kind of item, counting them, and last the settings it is the built-in default for.
 */
export const colourUses = (plan: Plan, id: string): string[] => {
  const lines: string[] = [];
  const defaultsUse = (scope: string, defaults: unknown) => {
    const settings = colourPaths(defaults, id).map((path) => {
      const joined = path.join(".");
      return defaultsFields.find((field) => field.path.join(".") === joined)?.overrideLabel ?? joined;
    });
    if (settings.length > 0) lines.push(`${scope} defaults: ${settings.join(", ")}`);
  };
  const counts = { walls: 0, doors: 0, posts: 0, sashes: 0, glazingBars: 0, openings: 0 };
  defaultsUse("Plan", plan.defaults);
  for (const building of plan.buildings) {
    defaultsUse(building.name, building.defaults);
    for (const roof of building.roofs) defaultsUse(roof.name, roof.defaults);
    for (const level of building.levels) {
      defaultsUse(`${building.name} ${level.name}`, level.defaults);
      for (const room of level.rooms) defaultsUse(room.name, room.defaults);
      for (const wall of level.walls) {
        if (wall.explicitColour === id) counts.walls++;
        for (const opening of wall.openings) {
          if ([opening.faceA, opening.faceB, opening.lining].some((part) => colourPaths(part, id).length > 0)) {
            counts.openings++;
          }
        }
        for (const item of [...wall.openings.flatMap((opening) => opening.contents), ...frameItems(wall)]) {
          if (item.type === "StandardDoor" || item.type === "SlidingDoor") {
            const colours = [item.colour, item.glazingBarColour, ...Object.values(item.partColours ?? {})];
            if (colours.includes(id)) counts.doors++;
          } else if (item.type === "Post") {
            if (item.colour === id) counts.posts++;
          } else if (item.type === "Window") {
            if (item.sashColour === id) counts.sashes++;
            if (item.glazingBarColour === id) counts.glazingBars++;
          }
        }
      }
    }
  }
  if (counts.walls > 0) lines.push(plural(counts.walls, "wall"));
  if (counts.openings > 0) lines.push(`The trim or lining of ${plural(counts.openings, "opening")}`);
  if (counts.doors > 0) lines.push(plural(counts.doors, "door"));
  if (counts.sashes > 0) lines.push(`The sash of ${plural(counts.sashes, "window")}`);
  if (counts.glazingBars > 0) lines.push(`The glazing bars of ${plural(counts.glazingBars, "window")}`);
  if (counts.posts > 0) lines.push(plural(counts.posts, "post"));
  const fences = plan.fences.filter((fence) => fence.explicitColour === id).length;
  if (fences > 0) lines.push(plural(fences, "fence"));
  // Sides of the opening lining fall back to all sides, so only the all-sides setting is named
  const builtInDefaults = defaultsFields
    .filter((field) => !field.allSides && field.builtIn(() => undefined).colour === id)
    .map((field) => field.overrideLabel);
  if (builtInDefaults.length > 0) lines.push(`Built-in default for: ${builtInDefaults.join(", ")}`);
  return lines;
};
