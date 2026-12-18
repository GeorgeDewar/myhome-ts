import { describe, expect, it, vi } from "vitest";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";
import { areasWithin, enclosedSpaces, wallAreas } from "./geom/enclosedSpaces";
import { roomPolygon } from "./geom/roomPolygon";

const setup = () => {
  const plan = Plan.fromJson({ buildings: [{ name: "House", levels: [{ number: 0, name: "Ground" }] }] });
  const notify = vi.fn();
  return { plan, level: plan.buildings[0].levels[0], notify, editor: new PlanEditor(plan, notify) };
};

describe("creating plan objects", () => {
  it("adds walls, an opening, its contents and a fence that round-trip", () => {
    const { plan, level, editor, notify } = setup();
    const lines: [[number, number], [number, number]][] = [
      [
        [0, 0],
        [4000, 0],
      ],
      [
        [4000, 0],
        [4000, 3000],
      ],
      [
        [4000, 3000],
        [0, 3000],
      ],
      [
        [0, 3000],
        [0, 0],
      ],
    ];
    for (const [start, end] of lines) expect(editor.addWall(level, start, end).ok).toBe(true);
    const opening = editor.addOpening(level.walls[0], 900, 1000, 2100, 0);
    if (!opening.ok) throw new Error(opening.error);
    expect(editor.addOpeningItem(opening.item, "StandardDoor").ok).toBe(true);
    expect(editor.addOpeningItem(opening.item, "SlidingDoor").ok).toBe(true);
    expect(editor.addOpeningItem(opening.item, "Window").ok).toBe(true);
    const fence = editor.addFence([0, 5000], [4000, 5000]);
    if (!fence.ok) throw new Error(fence.error);
    expect(editor.updateFence(fence.item, { width: 75, height: 1800 }).ok).toBe(true);
    expect(notify).toHaveBeenCalledTimes(10);
    const json = plan.toJson();
    expect(json.fences![0]).toMatchObject({ width: 75, height: 1800 });
    const reloaded = Plan.fromJson(json);
    expect(reloaded.loadWarnings).toEqual([]);
    expect(reloaded.toJson()).toEqual(json);
  });

  it("rejects invalid geometry and foreign parents without changing or notifying", () => {
    const { plan, level, editor, notify } = setup();
    const foreign = setup();
    expect(editor.addWall(level, [0.5, 0], [1000, 0]).ok).toBe(false);
    expect(editor.addWall(level, [0, 0], [0, 0]).ok).toBe(false);
    expect(editor.addWall(foreign.level, [0, 0], [1000, 0]).ok).toBe(false);
    expect(editor.addFence([0, 0], [0, 0]).ok).toBe(false);
    expect(plan.toJson().buildings![0].levels[0].walls).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it("rejects bad openings atomically and deletes fences", () => {
    const { plan, level, editor, notify } = setup();
    const first = editor.addWall(level, [0, 0], [1000, 0]);
    if (!first.ok) throw new Error(first.error);
    const before = plan.toJson();
    expect(editor.addOpening(first.item, 0, 100).ok).toBe(false);
    expect(editor.addOpening(first.item, 500, 100.5).ok).toBe(false);
    expect(editor.addOpening(first.item, 500, 100, -1).ok).toBe(false);
    expect(plan.toJson()).toEqual(before);
    expect(notify).toHaveBeenCalledTimes(1);
    const fence = editor.addFence([0, 0], [1000, 0]);
    if (!fence.ok) throw new Error(fence.error);
    expect(editor.updateFence(fence.item, { width: 70, height: -1 }).ok).toBe(false);
    expect(fence.item.explicitWidth).toBeUndefined();
    expect(editor.deleteFence(fence.item).ok).toBe(true);
    expect(editor.deleteFence(fence.item).ok).toBe(false);
    expect(notify).toHaveBeenCalledTimes(3);
  });

  it("adds rooms in the spaces walls enclose, numbering their names", () => {
    const { plan, level, editor, notify } = setup();
    const corners: [number, number][] = [
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ];
    corners.forEach((corner, index) => editor.addWall(level, corner, corners[(index + 1) % corners.length]));
    editor.addWall(level, [2000, 0], [2000, 3000]);
    notify.mockClear();
    const spaces = enclosedSpaces(level);
    expect(spaces).toHaveLength(2);
    const first = editor.addRoom(level, spaces[0].walls);
    if (!first.ok) throw new Error(first.error);
    expect(first.item.name).toBe("Room 1");
    expect(enclosedSpaces(level)).toHaveLength(1);
    const second = editor.addRoom(level, enclosedSpaces(level)[0].walls);
    if (!second.ok) throw new Error(second.error);
    expect(second.item.name).toBe("Room 2");
    expect(enclosedSpaces(level)).toEqual([]);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(Plan.fromJson(plan.toJson()).buildings[0].levels[0].rooms.map(({ name }) => name)).toEqual([
      "Room 1",
      "Room 2",
    ]);
  });

  it("refuses a room whose walls aren't on its level or don't enclose it", () => {
    const { level, editor, notify } = setup();
    editor.addWall(level, [0, 0], [4000, 0]);
    editor.addWall(level, [4000, 0], [4000, 3000]);
    notify.mockClear();
    expect(editor.addRoom(level, level.walls).ok).toBe(false);
    const other = setup();
    other.editor.addWall(other.level, [0, 0], [0, 3000]);
    expect(editor.addRoom(level, [...level.walls, other.level.walls[0]]).ok).toBe(false);
    expect(level.rooms).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("changes a room's outline to the areas picked, keeping the room, and refuses overlapping another", () => {
    const { level, editor, notify } = setup();
    const corners: [number, number][] = [
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ];
    corners.forEach((corner, index) => editor.addWall(level, corner, corners[(index + 1) % corners.length]));
    editor.addWall(level, [2000, 0], [2000, 3000]);
    const { areas, outline } = wallAreas(level);
    const whole = editor.addRoom(level, outline(new Set(areas.map(({ id }) => id)))!.walls);
    if (!whole.ok) throw new Error(whole.error);
    const room = whole.item;
    room.name = "Attic";
    notify.mockClear();
    // Both halves to start with; then the west one only
    expect(areasWithin(areas, roomPolygon(room))).toHaveLength(2);
    const west = areas.find((area) => Math.min(...area.polygon.map(({ x }) => x)) === 0)!;
    expect(editor.setRoomOutline(room, outline(new Set([west.id]))!.walls)).toEqual({ ok: true });
    expect(level.rooms).toEqual([room]);
    expect(room.name).toBe("Attic");
    expect(Math.max(...roomPolygon(room).map(({ x }) => x))).toBeCloseTo(2);
    expect(notify).toHaveBeenLastCalledWith({
      summary: "Change Attic outline",
      detail: "Change the outline of room Attic on Ground",
    });
    // With a room in the east half, the room can't take it back
    const east = editor.addRoom(level, enclosedSpaces(level)[0].walls);
    if (!east.ok) throw new Error(east.error);
    const result = editor.setRoomOutline(room, outline(new Set(areas.map(({ id }) => id)))!.walls);
    expect(result).toEqual({ ok: false, error: `This outline would overlap ${east.item.name}.` });
    expect(Math.max(...roomPolygon(room).map(({ x }) => x))).toBeCloseTo(2);
  });
});
