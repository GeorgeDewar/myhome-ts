import { Building } from "../model/Building";
import type { DefaultsOwner } from "../model/defaults";
import { Level } from "../model/Level";
import { Plan } from "../model/Plan";
import type { Roof } from "../model/Roof";
import { Room } from "../model/Room";
import { placeRoofEdgeWalls, roofEdgeWall } from "../model/RoofEdgeWall";
import { selectionTargetForOpeningItem, type SelectionState, type SelectionTarget } from "./selection";

// Paths find a plan's objects again in a replacement plan, such as the result of an undo, by their type and ID.

export type TargetPath = { kind: SelectionTarget["kind"]; id: string };

export type OwnerPath = { kind: "plan" } | { kind: "building" | "level" | "room" | "roof"; id: string };

export function targetPath(target: SelectionTarget): TargetPath {
  return { kind: target.kind, id: target.item.id };
}

const levelsOf = (plan: Plan) => plan.buildings.flatMap((building) => building.levels);
const withId = <T extends { id: string }>(items: readonly T[], id: string) => items.find((item) => item.id === id);

/**
 * The level with an ID, as links give it. Links made before levels had IDs give the building's name and the level's
 * number, as in "House:0"; the name may contain colons, but IDs can't.
 */
export function findLevel(plan: Plan, link: string | undefined): Level | undefined {
  if (link === undefined) return undefined;
  const colon = link.lastIndexOf(":");
  if (colon < 0) return withId(levelsOf(plan), link);
  const number = Number(link.slice(colon + 1));
  return plan.buildings
    .find((building) => building.name === link.slice(0, colon))
    ?.levels.find((level) => level.number === number);
}

const itemKinds = { door: "StandardDoor", slidingDoor: "SlidingDoor", window: "Window", post: "Post" } as const;

export function findTarget(plan: Plan, { kind, id }: TargetPath): SelectionTarget | undefined {
  const levels = levelsOf(plan);
  const walls = levels.flatMap((level) => level.walls);
  switch (kind) {
    case "building": {
      const item = withId(plan.buildings, id);
      return item && { kind, item };
    }
    case "level": {
      const item = withId(levels, id);
      return item && { kind, item };
    }
    case "room":
    case "roomLabel": {
      const item = withId(
        levels.flatMap((level) => level.rooms),
        id,
      );
      return item && { kind, item };
    }
    case "wall": {
      const item = withId(walls, id);
      return item && { kind, item };
    }
    case "fence": {
      const item = withId(plan.fences, id);
      return item && { kind, item };
    }
    case "roof": {
      const item = findRoof(plan, id);
      return item && { kind, item };
    }
    case "roofEdge": {
      const edges = plan.buildings.flatMap(({ roofs }) =>
        roofs.flatMap((roof) => roof.edges.map((edge) => roofEdgeWall(roof, edge))),
      );
      placeRoofEdgeWalls(edges);
      const item = withId(edges, id);
      return item && { kind, item };
    }
    case "opening": {
      const item = withId(
        walls.flatMap((wall) => wall.openings),
        id,
      );
      return item && { kind, item };
    }
    case "measurement": {
      const item = withId(plan.measurements, id);
      return item && { kind, item };
    }
    case "light": {
      const item =
        withId(
          levels.flatMap((level) => level.ceilingLights),
          id,
        ) ??
        withId(
          walls.flatMap((wall) => wall.lights),
          id,
        );
      return item && { kind, item };
    }
    default: {
      for (const opening of walls.flatMap((wall) => wall.openings)) {
        const item = withId(opening.contents, id);
        // One that has become another kind of item isn't the same item
        if (item) return item.type === itemKinds[kind] ? selectionTargetForOpeningItem(item, opening) : undefined;
      }
    }
  }
}

const findRoof = (plan: Plan, id: string): Roof | undefined =>
  withId(
    plan.buildings.flatMap((building) => building.roofs),
    id,
  );

/** The same target in another plan, if it is still there. */
export function retarget(plan: Plan, target: SelectionTarget | undefined): SelectionTarget | undefined {
  return target && findTarget(plan, targetPath(target));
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

export function ownerPath(owner: DefaultsOwner): OwnerPath {
  if (owner instanceof Plan) return { kind: "plan" };
  const kind =
    owner instanceof Building ? "building" : owner instanceof Level ? "level" : owner instanceof Room ? "room" : "roof";
  return { kind, id: (owner as Building | Level | Room | Roof).id };
}

export function findOwner(plan: Plan, path: OwnerPath): DefaultsOwner | undefined {
  switch (path.kind) {
    case "plan":
      return plan;
    case "roof":
      return findRoof(plan, path.id);
    default:
      return findTarget(plan, path)?.item as Building | Level | Room | undefined;
  }
}

/** The same defaults owner in another plan, if it is still there. */
export function retargetOwner(plan: Plan, owner: DefaultsOwner): DefaultsOwner | undefined {
  return findOwner(plan, ownerPath(owner));
}
