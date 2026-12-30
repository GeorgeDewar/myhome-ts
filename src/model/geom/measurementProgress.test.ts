import { describe, expect, it, vi } from "vitest";
import testPlan from "../../testData/McKeefry.json";
import type { JsonLevel, JsonPlan } from "../json/Document";
import { validatePlanJson } from "../json/validatePlan";
import type { Level } from "../Level";
import { Plan } from "../Plan";
import { PlanEditor } from "../PlanEditor";
import { measurementProgress } from "./measurementProgress";
import { planDistance, startCorner, startCorners } from "./measurements";

const wall = (id: string, start: [number, number], end: [number, number], more = {}) => ({
  id,
  type: "timberFramed" as const,
  width: 90,
  start,
  end,
  ...more,
});

// Two rooms side by side, 4m and 3m wide. The wall between them has a doorway halfway along.
const walls = [
  wall("north", [0, 0], [7000, 0]),
  wall("east", [7000, 0], [7000, 3000]),
  wall("south", [7000, 3000], [0, 3000]),
  wall("west", [0, 3000], [0, 0]),
  wall("middle", [4000, 0], [4000, 3000], { openings: [{ id: "door", width: 1000, distanceAlongWall: 1500 }] }),
];
const room = (name: string, ...ids: string[]) => ({ id: name.toLowerCase(), name, walls: ids.map((ref) => ({ ref })) });
const setup = (extra: Partial<JsonLevel> = {}) => {
  const json: JsonPlan = {
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            walls,
            rooms: [
              room("Lounge", "north", "middle", "south", "west"),
              room("Study", "north", "east", "south", "middle"),
            ],
            ...extra,
          },
        ],
      },
    ],
  };
  const { document, warnings } = validatePlanJson(json);
  const plan = Plan.fromJson(document);
  const level = plan.buildings[0].levels[0];
  return { plan, level, warnings, editor: new PlanEditor(plan, vi.fn()) };
};
const ids = (items: readonly { id: string }[]) => items.map(({ id }) => id).sort();

/** Takes each suggestion as the plan has it, until none is left, and says how many it took. */
const measureAll = (level: Level, editor: PlanEditor) => {
  for (let count = 0; ; count++) {
    const next = measurementProgress(level)?.next;
    // Checks are suggested once every line is placed
    if (!next || next.check) return count;
    const result = editor.addMeasurement(level, next.span, { distance: Math.round(planDistance(next.span)!) });
    if (!result.ok) throw new Error(result.error);
  }
};

describe("start corner", () => {
  it("is where the walls at the top left meet, until another is chosen", () => {
    const { level, editor, plan } = setup();
    expect(ids(startCorner(level)!.walls)).toEqual(["north", "west"]);
    const other = startCorners(level).find(({ point }) => point.x === 7 && point.y === 3)!;
    expect(editor.setMeasurementStart(level, other).ok).toBe(true);
    const again = Plan.fromJson(validatePlanJson(plan.toJson()).document).buildings[0].levels[0];
    expect(startCorner(again)!.point).toEqual({ x: 7, y: 3 });
  });

  it("stays when a wall is added further out, once something is measured", () => {
    const { level, editor } = setup();
    editor.addMeasurement(level, measurementProgress(level)!.next!.span, { distance: 2910 });
    editor.addWall(level, [-2000, -2000], [-2000, 0]);
    editor.addWall(level, [-2000, -2000], [0, -2000]);
    expect(startCorner(level)!.point).toEqual({ x: 0, y: 0 });
  });

  it("goes back to the top left when one of its walls is deleted", () => {
    const { level, editor } = setup();
    editor.setMeasurementStart(
      level,
      startCorners(level).find(({ point }) => point.x === 7 && point.y === 3)!,
    );
    editor.deleteWall(level.walls.find(({ id }) => id === "east")!);
    expect(startCorner(level)!.point).toEqual({ x: 0, y: 0 });
  });

  it("ignores a saved corner whose wall is missing, keeping the level", () => {
    const { level, warnings } = setup({ measurementStart: { walls: ["north", "gone"] } });
    expect(warnings).toHaveLength(1);
    expect(level.measurementStart).toBeUndefined();
    expect(level.walls).toHaveLength(5);
  });
});

describe("measuring progress", () => {
  it("counts the lines of walls that measurements link to the corner", () => {
    const { level, editor } = setup();
    const before = measurementProgress(level)!;
    expect(before).toMatchObject({ total: 3, done: 0 });
    expect(ids(before.confirmed)).toEqual(["north", "west"]);
    expect(measureAll(level, editor)).toBe(3);
    const after = measurementProgress(level)!;
    expect(after).toMatchObject({ total: 3, done: 3, remaining: [] });
  });

  it("counts a measurement away from the corner only once it is linked to it", () => {
    const { level, editor } = setup();
    const { next } = measurementProgress(level, [])!;
    const study = level.rooms[1];
    const [middle, east] = ["middle", "east"].map((id) => level.walls.find((candidate) => candidate.id === id)!);
    editor.addMeasurement(
      level,
      { from: { wall: middle, face: "A", surface: "core" }, to: { wall: east, face: "B", surface: "core" } },
      { distance: 3000 },
    );
    expect(study.walls).toContain(middle);
    expect(next).toBeDefined();
    expect(measurementProgress(level)!.done).toBe(0);
  });

  it("doesn't count a measurement that the plan disagrees with, or suggest it again", () => {
    const { level, editor } = setup();
    const { next } = measurementProgress(level)!;
    editor.addMeasurement(level, next!.span, { distance: 2000 });
    const after = measurementProgress(level)!;
    expect(after).toMatchObject({ done: 0, broken: 1 });
    expect(after.next?.key).not.toBe(next!.key);
  });

  it("measures clear of doorways", () => {
    const { level } = setup();
    const keys: string[] = [];
    for (let count = 0; count < 5; count++) {
      const next = measurementProgress(level, keys)!.next!;
      keys.push(next.key);
      const middle = [next.span.from, next.span.to].find(({ wall: candidate }) => candidate.id === "middle");
      if (!middle) continue;
      const { from, distanceAlongWall = 0 } = next.span;
      const y = from.wall.id === "west" ? 3000 - distanceAlongWall : distanceAlongWall;
      expect(Math.abs(y - 1500)).toBeGreaterThan(500);
      return;
    }
    expect.unreachable("The wall with the doorway was never suggested");
  });

  it("measures a little into a doorway rather than right beside a wall", () => {
    const door = { openings: [{ id: "door", width: 2500, distanceAlongWall: 1500 }] };
    const { level } = setup({ walls: walls.map((item) => (item.id === "middle" ? { ...item, ...door } : item)) });
    const keys: string[] = [];
    for (let count = 0; count < 5; count++) {
      const next = measurementProgress(level, keys)!.next!;
      keys.push(next.key);
      if (![next.span.from, next.span.to].some(({ wall: candidate }) => candidate.id === "middle")) continue;
      expect([500, 2500]).toContain(next.span.distanceAlongWall);
      return;
    }
    expect.unreachable("The wall with the doorway was never suggested");
  });

  it("puts off suggestions that are skipped, then comes back to them", () => {
    const { level } = setup();
    const skipped: string[] = [];
    const first = measurementProgress(level)!.next!.key;
    for (let key: string | undefined = first; key && !skipped.includes(key);) {
      skipped.push(key);
      key = measurementProgress(level, skipped)!.next?.key;
    }
    expect(skipped.length).toBeGreaterThan(1);
    expect(measurementProgress(level, skipped)!.next!.key).toBe(first);
  });

  it("can finish every level of the test plan from its suggestions", () => {
    const plan = Plan.fromJson(validatePlanJson({ ...structuredClone(testPlan), measurements: [] }).document);
    const editor = new PlanEditor(plan, vi.fn());
    const counts = plan.buildings
      .flatMap((building) => building.levels)
      .filter((level) => level.walls.length > 0)
      .map((level) => {
        const { total } = measurementProgress(level)!;
        expect(measureAll(level, editor)).toBe(total);
        expect(measurementProgress(level)!.done).toBe(total);
        return total;
      });
    expect(counts).toEqual([24, 21, 2]);
  });
});
