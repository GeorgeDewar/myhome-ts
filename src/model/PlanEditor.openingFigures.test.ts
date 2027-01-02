import { describe, expect, it } from "vitest";
import {
  asksAboveFloor,
  measuredFrom,
  openingFigures,
  openingProgress,
  sideToMeasure,
  type EnteredFigure,
  type FigureKind,
} from "./geom/openingFigures";
import { distanceInPlan, faceToMeasure } from "./geom/openingMeasurements";
import type { JsonPlan, JsonWall } from "./json/Document";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const wall = (id: string, start: [number, number], end: [number, number], more = {}): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...more,
});
const refs = (...ids: string[]) => ids.map((ref) => ({ ref }));

/*
 * A carpeted room, with a garage to its right whose floor is 100 mm lower. Linings are 10 mm on framing of 90 mm. Going
 * clockwise, the room has a window at the top, doors to the garage at the right, and one to outside at the bottom.
 */
const json: JsonPlan = {
  formatVersion: 7,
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
            wall("north", [0, 0], [4000, 0], {
              openings: [
                {
                  id: "window",
                  name: "Window",
                  width: 1200,
                  height: 1000,
                  distanceAlongWall: 1500,
                  distanceFromFloor: 1100,
                  contents: [
                    { id: "low", type: "Window", windowType: "fixed", height: 400 },
                    { id: "high", type: "Window", windowType: "fixed", y: 400, height: 600 },
                  ],
                },
              ],
            }),
            wall("middle", [4000, 0], [4000, 3000], {
              openings: [
                { id: "inner", name: "Inner door", width: 800, distanceAlongWall: 800 },
                { id: "low", name: "Low door", width: 800, distanceAlongWall: 2200, distanceFromFloor: -100 },
              ],
            }),
            wall("south", [4000, 3000], [0, 3000], {
              openings: [
                { id: "front", name: "Front door", width: 900, distanceAlongWall: 2000, distanceFromFloor: 30 },
              ],
            }),
            wall("west", [0, 3000], [0, 0]),
            wall("garageNorth", [4000, 0], [8000, 0]),
            wall("garageEast", [8000, 0], [8000, 3000]),
            wall("garageSouth", [8000, 3000], [4000, 3000]),
          ],
          rooms: [
            {
              id: "room",
              name: "Room",
              walls: refs("north", "middle", "south", "west"),
              defaults: { floor: { covering: { type: "carpet", carpet: { thickness: 12 } } } },
            },
            {
              id: "garage",
              name: "Garage",
              walls: refs("garageNorth", "garageEast", "garageSouth", "middle"),
              defaults: { floor: { offset: 100 } },
            },
          ],
        },
      ],
    },
  ],
};

const setup = () => {
  const plan = Plan.fromJson(structuredClone(json));
  expect(plan.loadWarnings).toEqual([]);
  const level = plan.buildings[0].levels[0];
  const changes: unknown[] = [];
  const editor = new PlanEditor(plan, (item) => changes.push(item));
  const opening = (id: string) => level.walls.flatMap(({ openings }) => openings).find((item) => item.id === id)!;
  const figuresOf = (id: string) =>
    openingFigures(opening(id), faceToMeasure(opening(id)), {
      floor: "finished",
      aboveFloor: asksAboveFloor(opening(id)),
    });
  const enter = (id: string, distances: Partial<Record<FigureKind, number>>) =>
    Object.entries(distances).map(([kind, distance]) => ({
      figure: figuresOf(id)[kind as FigureKind]!,
      distance,
      method: "tape" as const,
    }));
  const date = "2027-01-02";
  const measure = (id: string, distances: Partial<Record<FigureKind, number>>) =>
    editor.measureOpening(opening(id), enter(id, distances), date);
  const inPlan = (id: string) =>
    Object.fromEntries(
      Object.entries(figuresOf(id)).flatMap(([kind, figure]) => (figure ? [[kind, distanceInPlan(figure.span)]] : [])),
    );
  return { plan, level, editor, changes, opening, figuresOf, enter, date, measure, inPlan };
};

describe("what is measured of an opening", () => {
  it("leaves out the height above the floor of doorways at floor level, on the side that they are", () => {
    const { opening, inPlan } = setup();
    // Carpet doesn't make a doorway's bottom any different from the floor, but its height is from the top of it
    expect(asksAboveFloor(opening("inner"))).toBe(false);
    expect(inPlan("inner").height).toBe(2088);
    expect(opening("inner").wall!.roomAgainst(faceToMeasure(opening("inner")))?.name).toBe("Room");
    // Measured in the garage, whichever side is clicked
    expect(asksAboveFloor(opening("low"))).toBe(false);
    for (const face of ["A", "B"] as const) {
      const chosen = faceToMeasure(opening("low"), face);
      expect(opening("low").wall!.roomAgainst(chosen)?.name).toBe("Garage");
    }
    expect(inPlan("low").height).toBe(2100);
  });

  it("asks for it for windows, and doorways with a step", () => {
    const { inPlan } = setup();
    expect(inPlan("window")).toMatchObject({ aboveFloor: 1088, height: 1000 });
    expect(inPlan("front")).toMatchObject({ aboveFloor: 18, height: 2100 });
  });

  it("says what each side is measured from", () => {
    const { opening, figuresOf } = setup();
    const from = (id: string, side: "left" | "right") =>
      measuredFrom(opening(id), faceToMeasure(opening(id)), figuresOf(id)[side]!);
    expect(from("window", "right")).toMatchObject({ wall: { id: "middle" }, beyond: { name: "Garage" } });
    expect(from("window", "left")).toEqual({ wall: expect.objectContaining({ id: "west" }), beyond: undefined });
  });

  it("places it from the nearer corner", () => {
    const { opening, figuresOf, inPlan } = setup();
    expect(inPlan("window")).toMatchObject({ left: 845, right: 1845 });
    expect(sideToMeasure(opening("window"), figuresOf("window"))).toBe("left");
  });
});

describe("measuring an opening", () => {
  it("fits everything to it as one change, even within its tolerance", () => {
    const { opening, measure, changes, level, inPlan, plan } = setup();
    expect(measure("window", { left: 842, width: 1180, height: 1050, aboveFloor: 1188 }).ok).toBe(true);
    expect(changes).toHaveLength(1);
    // Its left side stays, as it is placed
    expect(inPlan("window")).toEqual({ left: 842, right: 1868, width: 1180, height: 1050, aboveFloor: 1188 });
    expect(opening("window").distanceFromFloor?.toJson()).toBe(1200);
    // What is in it shares the height
    expect(opening("window").contents.map(({ y, height }) => [y?.toJson(), height?.toJson()])).toEqual([
      [undefined, 420],
      [420, 630],
    ]);
    expect(openingProgress(level)).toMatchObject({ total: 4, done: 1 });
    const saved = plan.toJson();
    expect(Plan.fromJson(saved).toJson()).toEqual(saved);
  });

  it("changes the height of a doorway from the floor, which its bottom stays at", () => {
    const { opening, measure, level } = setup();
    measure("inner", { left: 345, width: 800, height: 2000 });
    expect(opening("inner").height?.toJson()).toBe(2012);
    expect(opening("inner").distanceFromFloor).toBeUndefined();
    expect(openingProgress(level).done).toBe(1);
  });

  it("keeps the plan's figure when asked to, or when it only checks others", () => {
    const { editor, opening, enter, date, inPlan, level } = setup();
    const preview = (entries: EnteredFigure[]) => editor.previewOpening(opening("window"), entries, date);
    const [left, width] = enter("window", { left: 842, width: 1198 });
    expect(preview([left, width]).updates).toEqual({ left: true, width: true });
    expect(preview(enter("window", { left: 845 })).updates).toEqual({});
    expect(editor.measureOpening(opening("window"), [left, { ...width, update: false }], date).ok).toBe(true);
    expect(inPlan("window")).toMatchObject({ left: 842, width: 1200 });
    expect(level.openingMeasurements.map(({ distance }) => distance)).toEqual([842, 1198]);
    // Left as it was chosen to be when it is saved again
    expect(preview(enter("window", { width: 1198 })).updates).toEqual({ width: false });
    // Both of its sides are placed by the others
    const check = preview(enter("window", { right: 1850 }));
    expect(check).toMatchObject({ changes: [], problems: [], updates: {} });
  });

  it("previews without changing anything", () => {
    const { plan, editor, opening, enter, date } = setup();
    const before = JSON.stringify(plan.toJson());
    const { changes } = editor.previewOpening(
      opening("window"),
      enter("window", { left: 900, width: 1100, height: 900, aboveFloor: 1000 }),
      date,
    );
    expect(changes).toHaveLength(1);
    expect(JSON.stringify(plan.toJson())).toBe(before);
  });

  it("records what the plan can't be changed to fit, and says why", () => {
    const { editor, opening, enter, date, measure, level } = setup();
    const entries = enter("window", { left: 845, width: 3500 });
    const { problems } = editor.previewOpening(opening("window"), entries, date);
    expect(problems).toEqual([{ kind: "width", error: "There isn't room for the opening there." }]);
    measure("window", { left: 845, width: 3500 });
    expect(opening("window").width.toJson()).toBe(1200);
    expect(level.openingMeasurements).toHaveLength(2);
  });

  it("updates what was measured before, and removes what is cleared", () => {
    const { editor, opening, figuresOf, date, measure, plan } = setup();
    measure("window", { width: 1200, height: 1000 });
    const { width, height } = figuresOf("window");
    editor.measureOpening(
      opening("window"),
      [{ figure: width, distance: 1190, method: "laser", tolerance: 1 }, { figure: height }],
      date,
    );
    expect(plan.toJson().measurements).toEqual([
      {
        id: width.measurement!.id,
        from: { opening: "window", side: "left" },
        to: { opening: "window", side: "right" },
        distance: 1190,
        method: "laser",
        tolerance: 1,
        date: "2027-01-02",
      },
    ]);
  });
});

describe("which opening to measure next", () => {
  const all = { left: undefined, right: undefined };

  it("goes clockwise round the room last measured in, before any others", () => {
    const { level, inPlan, measure } = setup();
    const order: string[] = [];
    measure("window", { ...inPlan("window"), ...all, left: 845 });
    for (let next = openingProgress(level).next; next; next = openingProgress(level).next) {
      order.push(next.opening.id);
      const distances = inPlan(next.opening.id);
      const result = measure(next.opening.id, {
        left: distances.left,
        width: distances.width,
        height: distances.height,
        ...("aboveFloor" in distances && { aboveFloor: distances.aboveFloor }),
      });
      expect(result.ok).toBe(true);
      if (order.length > 5) break;
    }
    // The low door is measured from the garage
    expect(order).toEqual(["inner", "front", "low"]);
    expect(openingProgress(level)).toMatchObject({ total: 4, done: 4 });
  });

  it("puts off those skipped until the rest are done", () => {
    const { level } = setup();
    const first = openingProgress(level).next!;
    const second = openingProgress(level, [first.key]).next!;
    expect(second.key).not.toBe(first.key);
  });
});
