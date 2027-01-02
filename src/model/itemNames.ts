import { Fence } from "./Fence";
import type { Level } from "./Level";
import { CeilingLight, WallLight, type FixedLight } from "./Light";
import {
  isFloor,
  isHeightSpan,
  isOpeningSide,
  isWallSpan,
  MeasurementRecord,
  type AnySpan,
  type MeasuredSpan,
  type Measurement,
  type PlanMeasurement,
} from "./Measurement";
import { Opening } from "./Opening";
import type { Room } from "./Room";
import { RoofEdgeWall } from "./RoofEdgeWall";
import { Wall, type WallFace } from "./Wall";

/*
 * What items are called: their names or, for those without one, where they are, such as "Wall between Lounge and
 * Hallway". Those are worked out when shown and never saved (docs/ids-and-names.md).
 */

/** An item that can go without a name; a measurement never has one. */
export type NameableItem = Wall | Opening | FixedLight | Fence;
type DescribedItem = NameableItem | PlanMeasurement;

const isMeasurement = (item: DescribedItem): item is PlanMeasurement => item instanceof MeasurementRecord;

const ownName = (item: DescribedItem) => (isMeasurement(item) ? undefined : item.name);

// Where along a wall to look for the rooms beside it, as a long one can pass several
const SAMPLES = [0.1, 0.3, 0.5, 0.7, 0.9];

/** The room beside most of a wall's face, if any. */
const roomBeside = (wall: Wall, face: WallFace): Room | undefined => {
  const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
  const counts = new Map<Room, number>();
  for (const sample of SAMPLES) {
    const room = wall.roomAgainst(face, length * sample);
    if (room) counts.set(room, (counts.get(room) ?? 0) + 1);
  }
  return [...counts].reduce<[Room, number] | undefined>(
    (most, entry) => (!most || entry[1] > most[1] ? entry : most),
    undefined,
  )?.[0];
};

const describeWall = (wall: Wall) => {
  const kind =
    wall instanceof RoofEdgeWall ? "Roof edge" : wall.virtual ? "Virtual wall" : wall.glazed ? "Glazed wall" : "Wall";
  const a = roomBeside(wall, "A");
  const b = roomBeside(wall, "B");
  if (a && b) return a === b ? `${kind} in ${a.name}` : `${kind} between ${a.name} and ${b.name}`;
  const room = a ?? b;
  if (!room) return kind;
  return kind === "Wall" ? `Outside wall of ${room.name}` : `${kind} beside ${room.name}`;
};

const describeOpening = (opening: Opening) => {
  const types = new Set(opening.contents.map((item) => item.type));
  const kind = types.has("StandardDoor")
    ? "Door"
    : types.has("SlidingDoor")
      ? "Sliding door"
      : types.has("Window")
        ? "Window"
        : "Opening";
  const along = opening.distanceAlongWall.metres;
  const a = opening.wall?.roomAgainst("A", along);
  const b = opening.wall?.roomAgainst("B", along);
  if (kind === "Window") {
    const inside = [a, b].filter((room) => room && !room.makesFacesExterior);
    if (inside.length === 2 && a !== b) return `${kind} between ${a!.name} and ${b!.name}`;
    const room = inside[0] ?? a ?? b;
    return room ? `${kind} in ${room.name}` : kind;
  }
  if (a && b) return a === b ? `${kind} in ${a.name}` : `${kind} from ${a.name} to ${b.name}`;
  const room = a ?? b;
  return room ? `${kind} from ${room.name} to outside` : kind;
};

const describeLight = (light: FixedLight) => {
  const kind = light instanceof CeilingLight ? "Ceiling light" : "Wall light";
  const room = light.room;
  return room ? `${kind} in ${room.name}` : kind;
};

/**
 * What a measurement is between: "Lounge: outside wall to Hallway wall", where walls without names are called after what
 * is on their other side, or for a wall's thickness, "Thickness of" and the wall. For an opening, "Width of" it,
 * "Kitchen door to Hallway wall" or "Height of Kitchen window above the floor".
 */
export const spanName = (span: AnySpan): string => {
  if (!isWallSpan(span)) {
    const ends = [span.from, span.to];
    const sides = ends.flatMap((end) => (isOpeningSide(end) ? [end] : []));
    if (isHeightSpan(span)) {
      const [first, second] = sides;
      if (!second)
        return `Height of ${first.side === "head" ? "the head of " : ""}${itemPhrase(first.opening)} above the floor`;
      if (first.opening === second.opening) return `Height of ${itemPhrase(first.opening)}`;
      return sides.map(({ opening, side }) => `${side} of ${itemPhrase(opening)}`).join(" to ");
    }
    const [from, to] = ends.flatMap((end): (Opening | Wall)[] =>
      isOpeningSide(end) ? [end.opening] : isFloor(end) ? [] : [end.wall],
    );
    return from === to ? `Width of ${itemPhrase(from)}` : `${itemPhrase(from)} to ${itemPhrase(to)}`;
  }
  const { from, to } = span;
  if (from.wall === to.wall) return `Thickness of ${itemPhrase(from.wall)}`;
  if (from.wall.level !== to.wall.level) {
    const [first, second] = [from, to].map(({ wall }) => `${itemPhrase(wall)} (${wall.level?.name})`);
    return `${first} to ${second}`;
  }
  const room = roomBeside(from.wall, from.face);
  const shared = room && room === roomBeside(to.wall, to.face) ? room : undefined;
  const wallName = ({ wall, face }: MeasuredSpan["from"]) => {
    if (wall.name !== undefined || !shared) return itemPhrase(wall);
    const beyond = roomBeside(wall, face === "A" ? "B" : "A");
    return beyond && beyond !== shared ? `${beyond.name} wall` : beyond ? "wall" : "outside wall";
  };
  return `${shared ? `${shared.name}: ` : ""}${wallName(from)} to ${wallName(to)}`;
};

const describe = (item: DescribedItem): string => {
  if (item instanceof Wall) return describeWall(item);
  if (item instanceof Opening) return describeOpening(item);
  if (item instanceof Fence) return "Fence";
  if (isMeasurement(item)) return capitalise(spanName(item));
  return describeLight(item);
};

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Items' names, numbering those without one that would be described the same. */
const namesOf = <T extends DescribedItem>(items: readonly T[]): Map<T, string> => {
  const names = new Map(items.map((item) => [item, ownName(item) ?? describe(item)]));
  const alike = new Map<string, T[]>();
  for (const item of items) {
    if (ownName(item) !== undefined) continue;
    const name = names.get(item)!;
    alike.set(name, [...(alike.get(name) ?? []), item]);
  }
  for (const [name, group] of alike) {
    if (group.length > 1) group.forEach((item, index) => names.set(item, `${name} ${index + 1}`));
  }
  return names;
};

/** The names of a level's walls, openings, lights and measurements. Work them out once to show several. */
export const levelItemNames = (level: Level): ReadonlyMap<object, string> =>
  new Map<object, string>([
    ...namesOf(level.walls),
    ...namesOf(level.walls.flatMap((wall) => wall.openings)),
    ...namesOf([...level.ceilingLights, ...level.walls.flatMap((wall) => wall.lights)]),
    ...namesOf(level.measurements),
    ...namesOf(level.openingMeasurements),
  ]);

/** The names of the measurements between a building's levels. */
export const measurementNames = (measurements: readonly Measurement[]): ReadonlyMap<object, string> =>
  namesOf(measurements);

export const fenceNames = (fences: readonly Fence[]): ReadonlyMap<object, string> => namesOf(fences);

// Those an item is numbered among
const siblingsOf = (item: DescribedItem): readonly DescribedItem[] => {
  if (item instanceof Fence) return item.plan?.fences ?? [];
  if (item instanceof Wall) return item.level?.walls ?? [];
  if (item instanceof Opening) return item.wall?.level?.walls.flatMap((wall) => wall.openings) ?? [];
  if (isMeasurement(item) && !isWallSpan(item)) return item.level?.openingMeasurements ?? [];
  if (isMeasurement(item))
    return item.level?.measurements ?? item.from.wall.level?.building?.measurementsBetweenLevels ?? [];
  const level = item instanceof WallLight ? item.wall?.level : item.level;
  return level ? [...level.ceilingLights, ...level.walls.flatMap((wall) => wall.lights)] : [];
};

/** What an item is called: its name or, without one, where it is, numbered if others on its level are described alike. */
export const itemName = (item: DescribedItem): string =>
  ownName(item) ?? namesOf(siblingsOf(item)).get(item) ?? describe(item);

/** What an item would be called without its name, to show where it can be given one. */
export const nameWithoutOwn = (item: NameableItem): string =>
  item.name === undefined ? itemName(item) : describe(item);

/** `itemName` for the middle of a sentence: "the wall between Lounge and Hallway" without "the". */
export const itemPhrase = (item: DescribedItem): string => {
  const name = itemName(item);
  return ownName(item) === undefined && !isMeasurement(item) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
};
