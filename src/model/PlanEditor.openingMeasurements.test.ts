import { describe, expect, it } from "vitest";
import { measurePickAlong, measurePickAt } from "../graphics2d/measurementLines";
import { fitToMeasurement } from "./geom/measurements";
import {
  agreesWithPlan,
  distanceInPlan,
  fitOpeningMeasurement,
  openingFitChoices,
  openingsPutOut,
  placedSides,
  type OpeningFitChoice,
} from "./geom/openingMeasurements";
import type { JsonMeasurement, JsonPlan } from "./json/Document";
import type { AnySpan, OpeningSpan } from "./Measurement";
import { losesDataOnSaving, Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const wall = (id: string, start: [number, number], end: [number, number], more = {}) => ({
  id,
  type: "timberFramed" as const,
  start,
  end,
  ...more,
});

// A room 6m by 3m, with a door and a window in its north wall. Linings are 10 mm on framing of 90 mm.
const json = (measurements?: JsonMeasurement[]): JsonPlan => ({
  formatVersion: 7,
  ...(measurements && { measurements }),
  defaults: {
    wall: { timberFramed: { width: 90 } },
    interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 10 } } },
  },
  buildings: [
    {
      id: "house",
      name: "House",
      levels: [
        {
          id: "ground",
          number: 0,
          name: "Ground",
          walls: [
            wall("north", [0, 0], [6000, 0], {
              openings: [
                { id: "door", name: "Door", width: 800, distanceAlongWall: 1000 },
                { id: "window", name: "Window", width: 1200, distanceAlongWall: 4000 },
              ],
            }),
            wall("east", [6000, 0], [6000, 3000]),
            wall("south", [6000, 3000], [0, 3000]),
            wall("west", [0, 3000], [0, 0]),
          ],
          rooms: [{ id: "room", name: "Room", walls: ["north", "east", "south", "west"].map((ref) => ({ ref })) }],
        },
      ],
    },
  ],
});

const setup = (measurements?: JsonMeasurement[]) => {
  const plan = Plan.fromJson(json(measurements));
  const level = plan.buildings[0].levels[0];
  const find = (id: string) => level.walls.find((item) => item.id === id)!;
  const opening = (id: string) => find("north").openings.find((item) => item.id === id)!;
  const swipe = (from: [number, number], to: [number, number]) => {
    const pick = measurePickAlong(
      level.walls,
      { x: from[0], y: from[1] },
      { x: to[0], y: to[1] },
      { ghostWalls: [], tolerance: 0.05 },
    );
    if (pick.kind !== "span") throw new Error("Expected a span");
    return pick.span;
  };
  const placed = (id: string) => [opening(id).distanceAlongWall.toJson(), opening(id).width.toJson()];
  const editor = new PlanEditor(plan, () => undefined);
  const add = (span: AnySpan, distance: number, fit?: OpeningFitChoice) => {
    const result = editor.addMeasurement(level, span, { distance }, fit);
    if (!result.ok) throw new Error(result.error);
    return result.item;
  };
  /** The openings placed along their wall, whatever their heights. */
  const across = () =>
    find("north")
      .openings.filter((item) => placedSides(level)(item, "left") && placedSides(level)(item, "right"))
      .map(({ id }) => id);
  return { plan, level, across, find, opening, swipe, placed, editor, add };
};

const width = (opening: string) => ({
  from: { opening, side: "left" as const },
  to: { opening, side: "right" as const },
});

describe("picking what to measure of an opening", () => {
  it("picks one that is clicked, from the side it is clicked on", () => {
    const { level } = setup();
    const pick = measurePickAt(level.walls, { x: 1.1, y: 0.02 }, 0.05);
    expect(pick).toMatchObject({ kind: "opening", opening: { id: "door" }, face: "A" });
  });

  it("measures to the nearest side from a corner inside, either way round", () => {
    const { swipe } = setup();
    // The door's near side is 600 mm from the west wall's line, and its surface 55 mm from it
    for (const span of [swipe([0.1, 0.1], [0.8, 0.05]), swipe([0.8, 0.05], [0.1, 0.1])]) {
      expect(span).toMatchObject({ from: { side: "left" }, to: { wall: { id: "west" } } });
      expect(distanceInPlan(span)).toBe(545);
    }
  });

  it("measures to the outside of a corner from outside", () => {
    const { swipe } = setup();
    const span = swipe([4, -0.05], [6, -0.2]);
    expect(span).toMatchObject({ from: { side: "right" }, to: { wall: { id: "east" } } });
    expect(distanceInPlan(span)).toBe(1445);
  });

  it("measures between two openings", () => {
    const { swipe } = setup();
    expect(distanceInPlan(swipe([1, 0], [4, 0]))).toBe(2000);
  });

  it("still measures across the room beside a wall, and through an opening", () => {
    const { swipe } = setup();
    expect(swipe([0.1, 0.3], [5.9, 0.3])).toMatchObject({
      from: { wall: { id: "west" } },
      to: { wall: { id: "east" } },
    });
    expect(swipe([1, 0.02], [1, 2.9])).toMatchObject({
      from: { wall: { id: "north" } },
      to: { wall: { id: "south" } },
    });
  });

  it("measures framing outside the opening's lining", () => {
    const { opening } = setup();
    const end = (side: "left" | "right") => ({ opening: opening("door"), side, surface: "core" as const });
    expect(distanceInPlan({ from: end("left"), to: end("right") })).toBe(838);
  });
});

describe("fitting openings to measurements", () => {
  it("moves an opening to a position, keeping its width, and never the walls", () => {
    const { swipe, placed, add, find } = setup();
    const item = add(swipe([0.1, 0.1], [0.8, 0]), 575, "from");
    expect(placed("door")).toEqual([1030, 800]);
    expect(agreesWithPlan(item)).toBe(true);
    expect(find("west").from.toJson()).toEqual([0, 3000]);
  });

  it("changes a width about its middle, or from a side that is measured", () => {
    const { swipe, placed, add } = setup();
    add(swipe([1, 0], [1.1, 0]), 760, "width");
    expect(placed("door")).toEqual([1000, 760]);
    add(swipe([4, 0], [5.9, 0.1]), 1345);
    add(swipe([4, 0], [4.1, 0]), 1100, "width");
    // Its right side stays at 4600
    expect(placed("window")).toEqual([4050, 1100]);
  });

  it("takes the width from both sides being placed, and then has nothing left to change", () => {
    const { swipe, placed, add, across } = setup();
    add(swipe([0.1, 0.1], [0.8, 0]), 545);
    add(swipe([1, 0], [5.9, 0.1]), 4565, "from");
    expect(placed("door")).toEqual([990, 780]);
    expect(across()).toEqual(["door"]);
    const again = swipe([1, 0], [1.1, 0]) as OpeningSpan;
    expect(openingFitChoices(again)).toEqual(["width"]);
    expect(fitOpeningMeasurement(again, 800, "width").ok).toBe(false);
  });

  it("carries an opening measured from the one that moves", () => {
    const { swipe, placed, add, across } = setup();
    add(swipe([1, 0], [4, 0]), 2000);
    add(swipe([0.1, 0.1], [0.8, 0]), 595, "from");
    expect([placed("door"), placed("window")]).toEqual([
      [1050, 800],
      [4050, 1200],
    ]);
    // Neither has its width measured
    expect(across()).toEqual([]);
  });

  it("carries one linked through the width of the one that moves", () => {
    const { swipe, placed, add, across } = setup();
    add(swipe([1, 0], [4, 0]), 2000);
    add(swipe([1, 0], [1.1, 0]), 800);
    add(swipe([0.1, 0.1], [0.8, 0]), 595, "from");
    expect([placed("door"), placed("window")]).toEqual([
      [1050, 800],
      [4050, 1200],
    ]);
    expect(across()).toEqual(["door"]);
  });

  it("refuses to push one into another", () => {
    const { swipe } = setup();
    const result = fitOpeningMeasurement(swipe([0.1, 0.1], [0.8, 0]) as OpeningSpan, 2900, "from");
    expect(result.ok).toBe(false);
  });
});

describe("measurements of openings in a plan", () => {
  const saved: JsonMeasurement[] = [
    { id: "m1", from: width("door").from, to: { wall: "west", face: "A" }, distance: 545, method: "laser" },
    { id: "m2", from: { wall: "west", face: "A" }, to: { wall: "east", face: "A" }, distance: 5890 },
    { id: "m3", ...width("window"), distance: 1200, tolerance: 2, note: "At the sill" },
    { id: "m4", from: { floor: "A", surface: "core" }, to: { opening: "door", side: "head" }, distance: 2100 },
    { id: "m5", from: { opening: "window", side: "bottom" }, to: { opening: "window", side: "head" }, distance: 900 },
  ];

  it("are saved as they were read, in order among the others", () => {
    const { plan, level } = setup(saved);
    expect(plan.loadWarnings).toEqual([]);
    expect(plan.toJson().measurements).toEqual(saved);
    expect(losesDataOnSaving(plan)).toBe(false);
    expect([level.measurements.length, level.openingMeasurements.length]).toEqual([1, 4]);
  });

  it("stop a plan being saved when they are of a kind that can't be read", () => {
    const from = { opening: "door", side: "bottom" as const };
    const { plan } = setup([{ id: "m1", from, to: { opening: "door", side: "left" }, distance: 2000 }]);
    expect(plan.measurements).toEqual([]);
    expect(losesDataOnSaving(plan)).toBe(true);
  });

  it("go with the opening or wall they are of", () => {
    const first = setup(saved);
    expect(first.editor.deleteOpening(first.opening("door")).ok).toBe(true);
    expect(first.plan.measurements.map(({ id }) => id)).toEqual(["m2", "m3", "m5"]);
    const second = setup(saved);
    expect(second.editor.measurementsTo(second.find("north"))).toHaveLength(4);
    second.editor.deleteWall(second.find("west"));
    expect(second.plan.measurements.map(({ id }) => id)).toEqual(["m3", "m4", "m5"]);
  });

  it("are named in a warning when moving walls would put them out", () => {
    const { level, find } = setup(saved);
    const span = {
      from: { wall: find("west"), face: "A" as const, surface: "finished" as const },
      to: { wall: find("east"), face: "A" as const, surface: "finished" as const },
    };
    const before = JSON.stringify(level.toJson());
    const fit = fitToMeasurement(level, span, 5940, "from", level.measurements[0]);
    if (!fit.ok || fit.kind !== "move") throw new Error("Expected a move");
    expect(openingsPutOut(level, fit.changes).map(({ measurement, by }) => [measurement.id, by])).toEqual([["m1", 50]]);
    expect(JSON.stringify(level.toJson())).toBe(before);
  });
});
