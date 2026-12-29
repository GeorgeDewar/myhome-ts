import { describe, expect, it, vi } from "vitest";
import { Distance } from "./Distance";
import type { JsonLevel } from "../json/Document";
import { Plan } from "../Plan";
import { PlanEditor } from "../PlanEditor";
import { fitWalls, spreadDifference } from "./crossChecks";
import { measurementAccuracy } from "./measurementNetwork";
import { measurementProgress } from "./measurementProgress";
import { measurementHolds, planDistance, spanAlongSwipe } from "./measurements";

const wall = (id: string, start: [number, number], end: [number, number], more = {}) => ({
  id,
  type: "timberFramed" as const,
  width: 100,
  start,
  end,
  ...more,
});
const room = (id: string, ...ids: string[]) => ({ id, name: id, walls: ids.map((ref) => ({ ref })) });
const door = (id: string, distanceAlongWall = 1500) => ({ openings: [{ id, width: 1000, distanceAlongWall }] });

// Three rooms in a row, 3m apart, with doorways in line between them. Walls are 100mm thick, without linings.
const level = (doors = [1500, 1500]): JsonLevel => ({
  id: "ground",
  number: 0,
  name: "Ground",
  walls: [
    wall("north", [0, 0], [9000, 0]),
    wall("east", [9000, 0], [9000, 3000]),
    wall("south", [9000, 3000], [0, 3000]),
    wall("west", [0, 3000], [0, 0]),
    wall("first", [3000, 0], [3000, 3000], door("door1", doors[0])),
    wall("second", [6000, 0], [6000, 3000], door("door2", doors[1])),
  ],
  rooms: [
    room("a", "north", "first", "south", "west"),
    room("b", "north", "second", "south", "first"),
    room("c", "north", "east", "south", "second"),
  ],
});
const setup = (doors?: number[]) => {
  const plan = Plan.fromJson({ buildings: [{ id: "house", name: "House", levels: [level(doors)] }] });
  const [ground] = plan.buildings[0].levels;
  const x = (id: string) => ground.walls.find((item) => item.id === id)!.from.x.toJson();
  return { ground, x, editor: new PlanEditor(plan, vi.fn()) };
};
const faces = (ground: ReturnType<typeof setup>["ground"], from: string, to: string) => {
  const [a, b] = [from, to].map((id) => ground.walls.find((item) => item.id === id)!);
  // Whichever faces look at each other
  const span = spanAlongSwipe(ground.walls, { x: a.from.x.metres + 1, y: 1.5 }, { x: b.from.x.metres - 1, y: 1.5 })!;
  expect([span.from.wall.id, span.to.wall.id]).toEqual([from, to]);
  return span;
};
/** Measures each room as it is in the plan. */
const measureRooms = ({ ground, editor }: ReturnType<typeof setup>, tolerances = [2, 2, 2]) => {
  const [a, b, c] = [
    ["west", "first"],
    ["first", "second"],
    ["second", "east"],
  ].map(([from, to], index) => {
    const result = editor.addMeasurement(ground, faces(ground, from, to), {
      distance: 2900,
      tolerance: tolerances[index],
    });
    if (!result.ok) throw new Error(result.error);
    return result.item;
  });
  return [a, b, c];
};

describe("swiping across walls", () => {
  const swipe = (start: [number, number], end: [number, number]) => {
    const [from, to] = [start, end].map(([x, y]) => ({ x, y }));
    const span = spanAlongSwipe(setup().ground.walls, from, to)!;
    return [span.from.wall.id, span.to.wall.id, planDistance(span)];
  };

  it("goes from the wall nearest its start to the one nearest its end", () => {
    // Through walls or doorways, starting and ending inside rooms or a little outside
    expect(swipe([1, 1.4], [8, 1.6])).toEqual(["west", "east", 8900]);
    expect(swipe([-0.3, 0.5], [9.3, 0.5])).toEqual(["west", "east", 8900]);
    expect(swipe([1, 0.5], [6.3, 0.5])).toEqual(["west", "second", 5900]);
  });

  it("stays in one room when it goes only a little beyond", () => {
    expect(swipe([0.5, 0.5], [3.8, 0.5])).toEqual(["west", "first", 2900]);
    expect(swipe([2.7, 1.5], [6.3, 1.5])).toEqual(["first", "second", 2900]);
    expect(swipe([1.2, 1.5], [1.8, 1.5])).toEqual(["west", "first", 2900]);
  });
});

describe("sharing out a difference", () => {
  it("shares it evenly, moving walls and not figures", () => {
    const plan = setup();
    const { ground, editor, x } = plan;
    const measured = measureRooms(plan);
    const result = editor.addMeasurement(
      ground,
      faces(ground, "west", "east"),
      { distance: 8908, tolerance: 2 },
      "spread",
    );
    // 8mm over four measurements is 2mm each: the three rooms grow by 2mm, and the check is 2mm out
    expect(result.ok).toBe(true);
    expect(["west", "first", "second", "east"].map(x)).toEqual([0, 3002, 6004, 9006]);
    expect(measured.map(({ distance }) => distance)).toEqual([2900, 2900, 2900]);
    expect(ground.measurements.every(measurementHolds)).toBe(true);
  });

  it("gives more of it to those measured less closely", () => {
    const plan = setup();
    measureRooms(plan, [2, 10, 2]);
    const { ground, editor, x } = plan;
    editor.addMeasurement(ground, faces(ground, "west", "east"), { distance: 8909, tolerance: 2 }, "spread");
    expect(["west", "first", "second", "east"].map(x)).toEqual([0, 3000, 6008, 9009]);
  });

  it("refuses when a measurement would be out by more than its tolerance, and says which could be wrong", () => {
    const plan = setup();
    measureRooms(plan);
    const { ground } = plan;
    const result = spreadDifference(ground, faces(ground, "west", "east"), 8950, 2);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("this one") });
  });

  it("names the one that others show to be wrong", () => {
    const plan = setup();
    const { ground, editor } = plan;
    measureRooms(plan);
    editor.addMeasurement(ground, faces(ground, "west", "east"), { distance: 8900, tolerance: 2 });
    editor.addMeasurement(ground, faces(ground, "west", "second"), { distance: 5900, tolerance: 2 });
    const result = spreadDifference(ground, faces(ground, "first", "east"), 5950, 2);
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Measure again: this one\.$/) });
  });
});

describe("fitting all the walls", () => {
  it("moves walls that have become thicker to fit the measurements, leaving the corner", () => {
    const plan = setup();
    const { ground, editor, x } = plan;
    measureRooms(plan);
    editor.addMeasurement(ground, faces(ground, "west", "east"), { distance: 8908, tolerance: 2 });
    for (const id of ["first", "second"]) {
      ground.walls.find((item) => item.id === id)!.explicitWidth = Distance.fromJson(104);
    }
    expect(ground.measurements.filter(measurementHolds)).toHaveLength(2);
    expect(editor.fitWalls(ground)).toEqual({ ok: true });
    // Measured again through both walls, every distance fits exactly
    expect(["west", "first", "second", "east"].map(x)).toEqual([0, 3002, 6006, 9008]);
    expect(ground.measurements.map((item) => planDistance(item))).toEqual([2900, 2900, 2900, 8908]);
    expect(fitWalls(ground)).toMatchObject({ furthest: 0, changes: [], out: [] });
  });

  it("leaves out a clear mistake, and keeps corners joined when walls move both ways", () => {
    const plan = setup();
    const { ground, editor, x } = plan;
    measureRooms(plan);
    editor.addMeasurement(ground, faces(ground, "west", "east"), { distance: 8900, tolerance: 2 });
    editor.addMeasurement(ground, faces(ground, "west", "second"), { distance: 5900, tolerance: 2 });
    editor.addMeasurement(ground, faces(ground, "first", "east"), { distance: 5940, tolerance: 2 });
    const height = spanAlongSwipe(ground.walls, { x: 1, y: 1 }, { x: 1, y: 2 })!;
    editor.addMeasurement(ground, height, { distance: 2910, tolerance: 2 });
    ground.measurements[0].distance = 2901;
    const mistake = ground.measurements[5];
    expect(fitWalls(ground)).toMatchObject({ ok: true, out: [mistake], mistakes: [{ measurement: mistake }] });
    editor.fitWalls(ground);
    expect(["west", "first", "second", "east"].map(x)).toEqual([0, 3001, 6000, 9000]);
    const at = (id: string) => ground.walls.find((item) => item.id === id)!;
    expect([at("east").to.toJson(), at("south").from.toJson(), at("first").to.toJson()]).toEqual([
      [9000, 3010],
      [9000, 3010],
      [3001, 3010],
    ]);
    expect(fitWalls(ground)).toMatchObject({ furthest: 0 });
  });

  it("ends up the same after a mistake is corrected and the walls are fitted again", () => {
    const ends = (mistake: number) => {
      const plan = setup();
      const { ground, editor } = plan;
      const [first] = measureRooms(plan);
      const height = spanAlongSwipe(ground.walls, { x: 1, y: 1 }, { x: 1, y: 2 })!;
      editor.addMeasurement(ground, height, { distance: 2905 });
      for (const distance of [2904 + mistake, 2904]) {
        first.distance = distance;
        expect(editor.fitWalls(ground)).toEqual({ ok: true });
      }
      return ground.walls.map(({ from, to, openings }) => [
        from.toJson(),
        to.toJson(),
        openings.map(({ distanceAlongWall }) => distanceAlongWall.toJson()),
      ]);
    };
    expect(ends(60)).toEqual(ends(0));
  });
});

describe("accuracy", () => {
  it("adds up errors along a chain, and improves with a check", () => {
    const plan = setup();
    const { ground, editor } = plan;
    measureRooms(plan);
    const across = () => measurementAccuracy(ground)!.directions.find(({ direction }) => direction.towards.x > 0.5)!;
    // Three measurements of ±2 through two walls of ±3
    expect(across().worst!.error).toBeCloseTo(Math.sqrt(3 * 4 + 2 * 9));
    expect(measurementAccuracy(ground)).toMatchObject({ measurements: 3, checks: 0 });
    const span = faces(ground, "west", "east");
    const predicted = across().withSpan(span, 2).worst;
    editor.addMeasurement(ground, span, { distance: 8900, tolerance: 2 });
    expect(across().worst!.error).toBeCloseTo(predicted);
    expect(across().worst!.error).toBeLessThan(4);
  });

  it("finds walls thicker than the plan has them", () => {
    const plan = setup();
    const { ground, editor } = plan;
    measureRooms(plan);
    expect(measurementAccuracy(ground)!.thicknesses).toEqual([{ exterior: false, thickness: 100, framing: 100 }]);
    // Each check goes through a wall 4mm thicker than the plan's
    editor.addMeasurement(ground, faces(ground, "west", "second"), { distance: 5904, tolerance: 2 });
    editor.addMeasurement(ground, faces(ground, "first", "east"), { distance: 5904, tolerance: 2 });
    editor.addMeasurement(ground, faces(ground, "west", "east"), { distance: 8908, tolerance: 2 });
    const [{ found }] = measurementAccuracy(ground)!.thicknesses;
    expect(found!.difference).toBeCloseTo(4);
    expect(found!.checks).toBeGreaterThan(1);
  });

  it("suggests the check that helps most once everything is placed", () => {
    const plan = setup();
    const { ground, editor } = plan;
    measureRooms(plan);
    const { next } = measurementProgress(ground)!;
    expect(next!.check).toBeUndefined();
    editor.addMeasurement(ground, next!.span, { distance: 2900 });
    const check = measurementProgress(ground)!.next!;
    expect(check.check!.place).toEqual({ kind: "doorways", count: 2 });
    expect([check.span.from.wall.id, check.span.to.wall.id].sort()).toEqual(["east", "west"]);
    expect(check.check!.minor).toBe(false);
    // Putting it off leaves only lesser ones to suggest, but it would still be worth taking
    expect(measurementProgress(ground, [check.key])!.next!.check!.minor).toBe(false);
  });

  it("numbers the checks worth taking, counting on as they are taken or skipped", () => {
    // With the doorways out of line, there is a check through each
    const plan = setup([800, 2200]);
    const { ground, editor } = plan;
    measureRooms(plan);
    editor.addMeasurement(ground, measurementProgress(ground)!.next!.span, { distance: 2900, method: "laser" });
    const { key, span, check } = measurementProgress(ground)!.next!;
    expect(check!.number).toBe(1);
    expect(check!.total).toBe(2);
    const skipped = measurementProgress(ground, [key])!.next!;
    expect(skipped.key).not.toBe(key);
    expect(skipped.check).toMatchObject({ number: 2, total: 2 });
    // Skipping them all leads back to the first
    expect(measurementProgress(ground, [key, skipped.key])!.next).toMatchObject({
      key,
      check: { number: 1, total: 2 },
    });
    editor.addMeasurement(ground, span, { distance: planDistance(span)!, method: "laser" });
    expect(measurementProgress(ground)!.next!.check).toMatchObject({ number: 2, total: 2 });
  });

  it("suggests the step between two outside walls that face the same way", () => {
    const stepped = level();
    stepped.walls = [
      wall("top1", [0, 0], [4000, 0]),
      wall("step", [4000, 0], [4000, 1000]),
      wall("top2", [4000, 1000], [9000, 1000]),
      wall("east", [9000, 1000], [9000, 4000]),
      wall("south", [9000, 4000], [0, 4000]),
      wall("west", [0, 4000], [0, 0]),
      wall("middle", [4000, 1000], [4000, 4000]),
    ];
    stepped.rooms = [
      room("left", "top1", "step", "middle", "south", "west"),
      room("right", "top2", "east", "south", "middle"),
    ];
    const plan = Plan.fromJson({ buildings: [{ id: "house", name: "House", levels: [stepped] }] });
    const [ground] = plan.buildings[0].levels;
    const editor = new PlanEditor(plan, vi.fn());
    for (let progress = measurementProgress(ground)!; !progress.next!.check; progress = measurementProgress(ground)!) {
      editor.addMeasurement(ground, progress.next!.span, { distance: Math.round(planDistance(progress.next!.span)!) });
    }
    const { next } = measurementProgress(ground)!;
    expect(next!.check!.place.kind).toBe("step");
    expect(planDistance(next!.span)).toBeCloseTo(1000);
  });
});
