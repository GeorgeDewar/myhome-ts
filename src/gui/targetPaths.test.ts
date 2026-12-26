import { describe, expect, it } from "vitest";
import testPlan from "../testData/McKeefry.json";
import { Plan } from "../model/Plan";
import { selectionTargetForOpeningItem, type SelectionTarget } from "./selection";
import { findLevel, retarget, retargetOwner, retargetSelection, targetPath } from "./targetPaths";

const load = () => Plan.fromJson(testPlan);
// A replacement plan with the same content and all new objects, as after an undo
const copy = (plan: Plan) => Plan.fromJson(structuredClone(plan.toJson()));

function samples(plan: Plan) {
  const building = plan.buildings[0];
  const level = building.levels[0];
  const wall = level.walls.find((candidate) => candidate.openings.some((opening) => opening.contents.length > 1))!;
  const opening = wall.openings.find((candidate) => candidate.contents.length > 1)!;
  const room = level.rooms[2];
  const item = opening.contents[1];
  const targets: SelectionTarget[] = [
    { kind: "building", item: building },
    { kind: "room", item: room },
    { kind: "roomLabel", item: room },
    { kind: "wall", item: wall },
    { kind: "fence", item: plan.fences[1] },
    { kind: "opening", item: opening },
    selectionTargetForOpeningItem(item, opening),
    { kind: "level", item: level },
  ];
  return { building, level, wall, opening, room, item, targets };
}

describe("target paths", () => {
  it("find every kind of target again in a replacement plan", () => {
    const plan = load();
    const replacement = copy(plan);
    for (const target of samples(plan).targets) {
      const found = retarget(replacement, target);
      expect(found, target.kind).toBeDefined();
      expect(found!.kind).toBe(target.kind);
      // Compared by identity, as `not.toBe` compares the plans' objects deeply to explain itself, which is slow
      expect(found!.item === target.item).toBe(false);
      expect(targetPath(found!)).toEqual(targetPath(target));
    }
  });

  it("find the same items in the same plan", () => {
    const plan = load();
    for (const target of samples(plan).targets) expect(retarget(plan, target)?.item).toBe(target.item);
  });

  it("drop items that are no longer there", () => {
    const plan = load();
    const { wall, opening } = samples(plan);
    const replacement = copy(plan);
    const replacementWall = replacement.buildings[0].levels[0].walls.find((candidate) => candidate.id === wall.id)!;
    replacementWall.openings = replacementWall.openings.filter((candidate) => candidate.id !== opening.id);
    replacement.fences = [];
    expect(retarget(replacement, { kind: "opening", item: opening })).toBeUndefined();
    expect(retarget(replacement, { kind: "fence", item: plan.fences[0] })).toBeUndefined();
    expect(retarget(replacement, { kind: "wall", item: wall })?.item).toBe(replacementWall);
  });

  it("don't take an item of another kind in the same place", () => {
    const plan = load();
    const { opening, item } = samples(plan);
    const replacement = copy(plan);
    const target = retarget(replacement, selectionTargetForOpeningItem(item, opening))!;
    if (target.kind !== "door" && target.kind !== "slidingDoor" && target.kind !== "window" && target.kind !== "post") {
      throw new Error("expected an opening item");
    }
    const other = target.opening.contents.find((candidate) => candidate.type !== item.type);
    if (!other) return;
    target.opening.contents[target.opening.contents.indexOf(target.item)] = other;
    expect(retarget(replacement, selectionTargetForOpeningItem(item, opening))).toBeUndefined();
  });

  it("follow items by ID, whatever they are now called", () => {
    const plan = load();
    const replacement = copy(plan);
    replacement.buildings[0].name = "Renamed";
    expect(retarget(replacement, { kind: "building", item: plan.buildings[0] })?.item).toBe(replacement.buildings[0]);
  });
});

describe("findLevel", () => {
  it("finds a level by its ID, or as older links give it", () => {
    const plan = load();
    const [house] = plan.buildings;
    house.name = "House: old & new";
    expect(findLevel(plan, house.levels[1].id)).toBe(house.levels[1]);
    expect(findLevel(plan, "House: old & new:1")).toBe(house.levelNumbered(1));
    expect(findLevel(plan, "House:1")).toBeUndefined();
    expect(findLevel(plan, undefined)).toBeUndefined();
  });
});

describe("retargetSelection", () => {
  it("keeps the active item, and drops what has gone", () => {
    const plan = load();
    const { wall, room, targets } = samples(plan);
    const replacement = copy(plan);
    replacement.fences = [];
    const selection = retargetSelection(replacement, { targets: [targets[4], targets[3]], activeIndex: 1 });
    expect(selection.targets).toHaveLength(1);
    expect(selection.activeIndex).toBe(0);
    expect(selection.targets[0].item).not.toBe(wall);
    expect(targetPath(selection.targets[0])).toEqual(targetPath(targets[3]));

    const rooms = retargetSelection(replacement, {
      targets: [{ kind: "room", item: room }],
      activeIndex: 0,
      rooms: [room, room.level!.rooms[0]],
    });
    expect(rooms.rooms).toHaveLength(2);
    expect(rooms.rooms![0].name).toBe(room.name);
    expect(rooms.rooms![0]).not.toBe(room);
  });

  it("leaves nothing active when everything has gone", () => {
    const plan = load();
    const replacement = copy(plan);
    replacement.fences = [];
    expect(
      retargetSelection(replacement, { targets: [{ kind: "fence", item: plan.fences[0] }], activeIndex: 0 }),
    ).toEqual({ targets: [], activeIndex: -1 });
  });
});

describe("retargetOwner", () => {
  it("finds the plan, buildings, levels and rooms again", () => {
    const plan = load();
    const { building, level, room } = samples(plan);
    const replacement = copy(plan);
    expect(retargetOwner(replacement, plan)).toBe(replacement);
    expect(retargetOwner(replacement, building)).toBe(replacement.buildings[0]);
    expect(retargetOwner(replacement, level)).toBe(replacement.buildings[0].levels[0]);
    expect(retargetOwner(replacement, room)).toBe(replacement.buildings[0].levels[0].rooms[2]);
  });
});
