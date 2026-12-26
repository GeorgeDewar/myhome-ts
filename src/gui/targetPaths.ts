import { Building } from "../model/Building";
import type { DefaultsOwner } from "../model/defaults";
import { Level } from "../model/Level";
import { CeilingLight } from "../model/Light";
import type { Opening } from "../model/Opening";
import { Plan } from "../model/Plan";
import type { Room } from "../model/Room";
import type { Wall } from "../model/Wall";
import { selectionTargetForOpeningItem, type SelectionState, type SelectionTarget } from "./selection";

// Paths find a plan's objects again in a replacement plan, such as the result of an undo. They use IDs
// where objects have them: building names, level numbers, and wall, fence, opening, light and measurement IDs. Rooms and
// an opening's items have no IDs, so they go by their position in their level or opening.

export type LevelPath = { building: string; level: number };
type WallPath = LevelPath & { wall: string };
type OpeningPath = WallPath & { opening: string };

export type TargetPath =
  | { kind: "building"; building: string }
  | { kind: "level"; level: LevelPath }
  | { kind: "room" | "roomLabel"; level: LevelPath; index: number }
  | { kind: "wall"; wall: WallPath }
  | { kind: "fence"; id: string }
  | { kind: "roof"; building: string; id: string }
  | { kind: "ceilingLight" | "measurement"; level: LevelPath; id: string }
  | { kind: "wallLight"; wall: WallPath; id: string }
  | { kind: "opening"; opening: OpeningPath }
  | { kind: "door" | "slidingDoor" | "window" | "post"; opening: OpeningPath; index: number };

export type OwnerPath =
  | { kind: "plan" }
  | { kind: "building"; building: string }
  | { kind: "level"; level: LevelPath }
  | { kind: "room"; level: LevelPath; index: number };

export function levelPath(level: Level | undefined): LevelPath | undefined {
  const building = level?.building;
  return level && building ? { building: building.name, level: level.number } : undefined;
}

function wallPath(wall: Wall | undefined): WallPath | undefined {
  const level = levelPath(wall?.level);
  return wall && level ? { ...level, wall: wall.id } : undefined;
}

function openingPath(opening: Opening): OpeningPath | undefined {
  const wall = wallPath(opening.wall);
  return wall && { ...wall, opening: opening.id };
}

function roomIndex(room: Room) {
  return room.level ? room.level.rooms.indexOf(room) : -1;
}

export function targetPath(target: SelectionTarget): TargetPath | undefined {
  switch (target.kind) {
    case "building":
      return { kind: "building", building: target.item.name };
    case "level": {
      const level = levelPath(target.item);
      return level && { kind: "level", level };
    }
    case "room":
    case "roomLabel": {
      const level = levelPath(target.item.level);
      const index = roomIndex(target.item);
      return level && index >= 0 ? { kind: target.kind, level, index } : undefined;
    }
    case "wall": {
      const wall = wallPath(target.item);
      return wall && { kind: "wall", wall };
    }
    case "fence":
      return { kind: "fence", id: target.item.id };
    case "roof": {
      const building = target.item.building;
      return building && { kind: "roof", building: building.name, id: target.item.id };
    }
    case "measurement": {
      const level = levelPath(target.item.level);
      return level && { kind: "measurement", level, id: target.item.id };
    }
    case "opening": {
      const opening = openingPath(target.item);
      return opening && { kind: "opening", opening };
    }
    case "light": {
      const light = target.item;
      if (light instanceof CeilingLight) {
        const level = levelPath(light.level);
        return level && { kind: "ceilingLight", level, id: light.id };
      }
      const wall = wallPath(light.wall);
      return wall && { kind: "wallLight", wall, id: light.id };
    }
    default: {
      const opening = openingPath(target.opening);
      const index = target.opening.contents.indexOf(target.item);
      return opening && index >= 0 ? { kind: target.kind, opening, index } : undefined;
    }
  }
}

export function findBuilding(plan: Plan, name: string): Building | undefined {
  return plan.buildings.find((building) => building.name === name);
}

export function findLevel(plan: Plan, path: LevelPath | undefined): Level | undefined {
  return path && findBuilding(plan, path.building)?.levels.find((level) => level.number === path.level);
}

function findWall(plan: Plan, path: WallPath): Wall | undefined {
  return findLevel(plan, path)?.walls.find((wall) => wall.id === path.wall);
}

function findOpening(plan: Plan, path: OpeningPath): Opening | undefined {
  return findWall(plan, path)?.openings.find((opening) => opening.id === path.opening);
}

const itemKinds = { door: "StandardDoor", slidingDoor: "SlidingDoor", window: "Window", post: "Post" } as const;

export function findTarget(plan: Plan, path: TargetPath): SelectionTarget | undefined {
  switch (path.kind) {
    case "building": {
      const item = findBuilding(plan, path.building);
      return item && { kind: "building", item };
    }
    case "level": {
      const item = findLevel(plan, path.level);
      return item && { kind: "level", item };
    }
    case "room":
    case "roomLabel": {
      const item = findLevel(plan, path.level)?.rooms[path.index];
      return item && { kind: path.kind, item };
    }
    case "wall": {
      const item = findWall(plan, path.wall);
      return item && { kind: "wall", item };
    }
    case "fence": {
      const item = plan.fences.find((fence) => fence.id === path.id);
      return item && { kind: "fence", item };
    }
    case "roof": {
      const item = findBuilding(plan, path.building)?.roofs.find((roof) => roof.id === path.id);
      return item && { kind: "roof", item };
    }
    case "opening": {
      const item = findOpening(plan, path.opening);
      return item && { kind: "opening", item };
    }
    case "measurement": {
      const item = findLevel(plan, path.level)?.measurements.find((measurement) => measurement.id === path.id);
      return item && { kind: "measurement", item };
    }
    case "ceilingLight": {
      const item = findLevel(plan, path.level)?.ceilingLights.find((light) => light.id === path.id);
      return item && { kind: "light", item };
    }
    case "wallLight": {
      const item = findWall(plan, path.wall)?.lights.find((light) => light.id === path.id);
      return item && { kind: "light", item };
    }
    default: {
      const opening = findOpening(plan, path.opening);
      const item = opening?.contents[path.index];
      // An item of a different kind in the same place is not the same item
      return opening && item?.type === itemKinds[path.kind] ? selectionTargetForOpeningItem(item, opening) : undefined;
    }
  }
}

/** The same target in another plan, if it is still there. */
export function retarget(plan: Plan, target: SelectionTarget | undefined): SelectionTarget | undefined {
  const path = target && targetPath(target);
  return path && findTarget(plan, path);
}

/** The selection with each item found again in another plan; items no longer there are dropped. */
export function retargetSelection(plan: Plan, selection: SelectionState): SelectionState {
  const active = selection.targets[selection.activeIndex];
  const targets = selection.targets.flatMap((target) => retarget(plan, target) ?? []);
  const activeTarget = retarget(plan, active);
  const activeIndex = activeTarget
    ? targets.findIndex((target) => target.item === activeTarget.item)
    : targets.length
      ? 0
      : -1;
  const rooms = selection.rooms?.flatMap((room) => {
    const found = retarget(plan, { kind: "room", item: room });
    return found?.kind === "room" ? [found.item] : [];
  });
  const openings = selection.openings?.flatMap((opening) => {
    const found = retarget(plan, { kind: "opening", item: opening });
    return found?.kind === "opening" ? [found.item] : [];
  });
  return { targets, activeIndex, ...(rooms ? { rooms } : {}), ...(openings ? { openings } : {}) };
}

export function ownerPath(owner: DefaultsOwner): OwnerPath | undefined {
  if (owner instanceof Plan) return { kind: "plan" };
  if (owner instanceof Building) return { kind: "building", building: owner.name };
  if (owner instanceof Level) {
    const level = levelPath(owner);
    return level && { kind: "level", level };
  }
  const room = owner as Room;
  const level = levelPath(room.level);
  const index = roomIndex(room);
  return level && index >= 0 ? { kind: "room", level, index } : undefined;
}

export function findOwner(plan: Plan, path: OwnerPath): DefaultsOwner | undefined {
  switch (path.kind) {
    case "plan":
      return plan;
    case "building":
      return findBuilding(plan, path.building);
    case "level":
      return findLevel(plan, path.level);
    case "room":
      return findLevel(plan, path.level)?.rooms[path.index];
  }
}

/** The same defaults owner in another plan, if it is still there. */
export function retargetOwner(plan: Plan, owner: DefaultsOwner): DefaultsOwner | undefined {
  const path = ownerPath(owner);
  return path && findOwner(plan, path);
}
