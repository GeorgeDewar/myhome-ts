import { CeilingLight, type FixedLight } from "./Light";
import { Building } from "./Building";
import { itemPhrase, type NameableItem } from "./itemNames";
import type { Fence } from "./Fence";
import { Level } from "./Level";
import type { PlanMeasurement } from "./Measurement";
import type { Opening, OpeningItem } from "./Opening";
import type { Plan } from "./Plan";
import { Roof } from "./Roof";
import type { Room } from "./Room";
import type { Wall } from "./Wall";

/*
 * Short descriptions of edits, in the imperative as git messages are, such as "Move wall wall1 on
 * Floor 0", used as commit messages. Items are called what the plan tree calls them: their names, or where they are.
 */

const itemTypeNames: Record<OpeningItem["type"], string> = {
  StandardDoor: "door",
  SlidingDoor: "sliding door",
  Window: "window",
  Post: "post",
};

/** "Floor 0", naming the building too when the plan has more than one. */
export const levelName = (level: Level) => {
  const buildings = level.building?.plan?.buildings.length ?? 1;
  return buildings > 1 && level.building ? `${level.name} of ${level.building.name}` : level.name;
};

/** " on Floor 0", or nothing when the level isn't known. */
export const onLevel = (level: Level | undefined) => (level ? ` on ${levelName(level)}` : "");

/** "wall North wall", or for one without a name, "wall between Lounge and Hallway". */
const named = (kind: string, item: NameableItem) =>
  item.name === undefined ? itemPhrase(item) : `${kind} ${item.name}`;

export const buildingName = (building: Building) => `building ${building.name}`;
export const fenceName = (fence: Fence) => named("fence", fence);
export const wallName = (wall: Wall) => `${named("wall", wall)}${onLevel(wall.level)}`;
export const roomName = (room: Room) => `room ${room.name}${onLevel(room.level)}`;
export const roofName = (roof: Roof) =>
  `roof ${roof.name}${(roof.building?.plan?.buildings.length ?? 1) > 1 && roof.building ? ` of ${roof.building.name}` : ""}`;
export const lightName = (light: FixedLight) =>
  light instanceof CeilingLight
    ? `${named("ceiling light", light)}${onLevel(light.level)}`
    : `${named("wall light", light)}${light.wall ? ` on ${wallName(light.wall)}` : ""}`;
export const measurementName = (measurement: PlanMeasurement) =>
  `measurement of ${itemPhrase(measurement)}${onLevel(measurement.level)}`;
export const openingName = (opening: Opening) => `${named("opening", opening)}${onLevel(opening.wall?.level)}`;

/** "window in opening frontDoor on Floor 0", numbered when the opening has more than one window. */
export const openingItemName = (item: OpeningItem, opening: Opening | undefined) => {
  const type = itemTypeNames[item.type];
  if (!opening) return type;
  const same = opening.contents.filter((other) => other.type === item.type);
  const number = same.length > 1 && same.includes(item) ? ` ${same.indexOf(item) + 1}` : "";
  return `${type}${number} in ${openingName(opening)}`;
};

/** Names the plan, a building, a level or a room as the holder of defaults, briefly. */
export const defaultsOwnerShortName = (owner: Plan | Building | Level | Room | Roof, plan: Plan) =>
  owner === plan ? "the plan" : (owner as Building | Level | Room | Roof).name;

/** Names the plan, a building, a level, a room or a roof as the holder of defaults. */
export const defaultsOwnerName = (owner: Plan | Building | Level | Room | Roof, plan: Plan) => {
  if (owner === plan) return "the plan";
  if (owner instanceof Building) return buildingName(owner);
  if (owner instanceof Level) return levelName(owner);
  if (owner instanceof Roof) return `roof ${owner.name}${onLevel(owner.level)}`;
  return roomName(owner as Room);
};

/** A change of an item's name, for `describeEdit`; `from` is what it was called before, named or not. */
export type Rename = { from: string; to: string; suffix?: string };

/**
 * What a change did: a short summary as an undo menu would show it, such as "Move wall12", and the
 * detail, such as "Move the start of wall wall12 on Floor 0 of House".
 */
export type Change = { summary: string; detail: string };

export const change = (summary: string, detail = summary): Change => ({ summary, detail });

/** "A", "A and B", or "A, B, and C". */
export const listNames = (names: readonly string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;

/**
 * "Edit wall12", detailed as "Edit wall wall12 on Floor 0: width, attic"; or "Rename wall12 to north"
 * when only that changed. `shortName` is the item's name after the change.
 */
export const describeEdit = (
  kind: string,
  shortName: string,
  name: string,
  fields: readonly string[],
  rename?: Rename,
): Change => {
  if (rename && fields.length === 0) {
    return change(
      `Rename ${rename.from} to ${rename.to}`,
      `Rename ${rename.from.startsWith(kind) ? "" : `${kind} `}${rename.from} to ${rename.to}${rename.suffix ?? ""}`,
    );
  }
  const list = [...(rename ? [`name (was ${rename.from})`] : []), ...fields];
  return change(`Edit ${shortName}`, `Edit ${name}${list.length > 0 ? `: ${list.join(", ")}` : ""}`);
};

/** A change to something in an opening, summarised as an edit of the opening. */
export const inOpening = (opening: Opening | undefined, detail: string): Change =>
  change(opening ? `Edit ${itemPhrase(opening)}` : detail, detail);

const unique = (values: readonly string[]) => values.filter((value, index) => values.indexOf(value) === index);

/**
 * A commit message for one action's changes, which share a summary: the summary, followed by the
 * details, each once, unless they would only repeat it.
 */
export const commitMessage = (changes: readonly Change[]): string | undefined => {
  if (changes.length === 0) return undefined;
  const subject = changes[0].summary;
  const details = unique(changes.map((item) => item.detail));
  if (details.length === 1 && details[0] === subject) return subject;
  return `${subject}\n\n${details.map((detail) => `- ${detail}`).join("\n")}`;
};
