import type { Plan } from "./Plan";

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
  for (const building of plan.buildings) {
    renameInJson(building.defaults, from, to);
    for (const level of building.levels) {
      renameInJson(level.defaults, from, to);
      for (const room of level.rooms) renameInJson(room.defaults, from, to);
      for (const wall of level.walls) {
        renameInJson(wall.faceA, from, to);
        renameInJson(wall.faceB, from, to);
        for (const opening of wall.openings) {
          renameInJson(opening.faceA, from, to);
          renameInJson(opening.faceB, from, to);
          renameInJson(opening.lining, from, to);
          for (const item of opening.contents) {
            if (item.type === "StandardDoor" || item.type === "SlidingDoor" || item.type === "Post") {
              item.colour = rename(item.colour);
            } else if (item.type === "Window") {
              item.sashColour = rename(item.sashColour);
              item.glazingBarColour = rename(item.glazingBarColour);
            }
          }
        }
      }
    }
  }
};
