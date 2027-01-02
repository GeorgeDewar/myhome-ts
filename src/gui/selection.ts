import type { Building } from "../model/Building";
import type { Opening, OpeningItem, Post, SlidingDoor, StandardDoor, Window } from "../model/Opening";
import type { Fence } from "../model/Fence";
import type { Point2D } from "../model/geom/Point2D";
import { roomPolygon } from "../model/geom/roomPolygon";
import { CeilingLight, type FixedLight } from "../model/Light";
import type { Level } from "../model/Level";
import type { PlanMeasurement } from "../model/Measurement";
import { drawnEnds } from "../model/geom/openingMeasurements";
import type { Roof } from "../model/Roof";
import type { RoofEdgeWall } from "../model/RoofEdgeWall";
import type { Room } from "../model/Room";
import type { Wall } from "../model/Wall";

export type SelectionTarget =
  | { kind: "building"; item: Building }
  | { kind: "level"; item: Level }
  | { kind: "room"; item: Room }
  | { kind: "roomLabel"; item: Room }
  | { kind: "wall"; item: Wall }
  | { kind: "fence"; item: Fence }
  | { kind: "roof"; item: Roof }
  | { kind: "roofEdge"; item: RoofEdgeWall }
  | { kind: "light"; item: FixedLight }
  | { kind: "measurement"; item: PlanMeasurement }
  | { kind: "opening"; item: Opening }
  | { kind: "door"; item: StandardDoor; opening: Opening }
  | { kind: "slidingDoor"; item: SlidingDoor; opening: Opening }
  | { kind: "window"; item: Window; opening: Opening }
  | { kind: "post"; item: Post; opening: Opening };

export type SelectionState = { targets: SelectionTarget[]; activeIndex: number; rooms?: Room[]; openings?: Opening[] };

export const selectionTargetNames: Record<SelectionTarget["kind"], string> = {
  building: "Building",
  level: "Level",
  room: "Room",
  roomLabel: "Room Label",
  wall: "Wall",
  fence: "Fence",
  roof: "Roof",
  roofEdge: "Roof Edge",
  light: "Light",
  measurement: "Measurement",
  opening: "Opening",
  door: "Standard Door",
  slidingDoor: "Sliding Door",
  window: "Window",
  post: "Post",
};

export const selectionTargetForOpeningItem = (item: OpeningItem, opening: Opening): SelectionTarget => {
  switch (item.type) {
    case "StandardDoor":
      return { kind: "door", item, opening };
    case "SlidingDoor":
      return { kind: "slidingDoor", item, opening };
    case "Window":
      return { kind: "window", item, opening };
    case "Post":
      return { kind: "post", item, opening };
  }
};

/** Points around where an item is in the plan, in metres, or none for one that is all over it. */
export const targetPoints = (target: SelectionTarget): { x: number; y: number }[] => {
  const metres = (point: Point2D) => ({ x: point.x.metres, y: point.y.metres });
  switch (target.kind) {
    case "room":
    case "roomLabel":
      return roomPolygon(target.item);
    case "wall":
    case "roofEdge":
    case "fence":
      return [metres(target.item.from), metres(target.item.to)];
    case "roof":
      return target.item.edges.flatMap(({ wall }) => [metres(wall.from), metres(wall.to)]);
    case "measurement": {
      const { start, end } = drawnEnds(target.item);
      return [start, end];
    }
    case "light":
      return target.item instanceof CeilingLight
        ? [metres(target.item.position)]
        : target.item.wall
          ? [metres(target.item.wall.from), metres(target.item.wall.to)]
          : [];
    case "building":
    case "level":
      return [];
    default: {
      const { wall, distanceAlongWall, width } = target.kind === "opening" ? target.item : target.opening;
      if (!wall) return [];
      const from = metres(wall.from);
      const to = metres(wall.to);
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      return [-0.5, 0.5].map((side) => {
        const fraction = (distanceAlongWall.metres + side * width.metres) / length;
        return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
      });
    }
  }
};

export const isSelectionTarget = (target: SelectionTarget, candidate: SelectionTarget) =>
  target.kind === candidate.kind && target.item === candidate.item;

export const noSelection: SelectionState = { targets: [], activeIndex: -1 };

/**
 * The selection after a tap or click picks `next`: tapping the one selected item again deselects it, as in 3D almost
 * anywhere selects something, and in 2D a hold inside a selected room opens its menu rather than placing the camera.
 */
export const tapSelection = (current: SelectionState, next: SelectionState): SelectionState => {
  const active = current.targets[current.activeIndex];
  const tapped = next.targets[next.activeIndex];
  return active && tapped && !current.rooms && !current.openings && isSelectionTarget(active, tapped)
    ? noSelection
    : next;
};

export const selectedTargets = (selection: SelectionState): SelectionTarget[] =>
  selection.rooms
    ? selection.rooms.map((item) => ({ kind: "room", item }))
    : selection.openings
      ? selection.openings.map((item) => ({ kind: "opening", item }))
      : selection.targets;

export const toggleRoomSelection = (selection: SelectionState, room: Room): SelectionState => {
  const active = selection.targets[selection.activeIndex];
  const rooms = selection.rooms ?? (active?.kind === "room" ? [active.item] : []);
  const next = rooms.includes(room) ? rooms.filter((item) => item !== room) : [...rooms, room];
  const selected = next.at(-1);
  if (!selected) return { targets: [], activeIndex: -1 };
  return { targets: [{ kind: "room", item: selected }], activeIndex: 0, ...(next.length > 1 ? { rooms: next } : {}) };
};

export const toggleOpeningSelection = (selection: SelectionState, opening: Opening): SelectionState => {
  const active = selection.targets[selection.activeIndex];
  const openings = selection.openings ?? (active?.kind === "opening" ? [active.item] : []);
  const next = openings.includes(opening) ? openings.filter((item) => item !== opening) : [...openings, opening];
  const selected = next.at(-1);
  if (!selected) return { targets: [], activeIndex: -1 };
  return {
    targets: [{ kind: "opening", item: selected }],
    activeIndex: 0,
    ...(next.length > 1 ? { openings: next } : {}),
  };
};
