import { describe, expect, it } from "vitest";
import { measurementHolds } from "../model/geom/measurements";
import { Plan, PLAN_FORMAT_VERSION } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import {
  drawnLineEnd,
  drawnLineReadout,
  drawnLineStart,
  isOnLines,
  lineDragMove,
  lineHandleAt,
  lineNudgeMove,
  lineSnapTargets,
  meetsLine,
  snapTargets,
  translationDragMove,
  type LineHandle,
} from "./lineHandles";

// A wall from (0, 0) to (4m, 0), a wall across its path at x = 5m, and a fence end at (2.5m, 3m)
const setup = () => {
  const plan = Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              { id: "wall", start: [0, 0], end: [4000, 0] },
              { id: "across", start: [5000, -2000], end: [5000, 2000] },
            ],
          },
        ],
      },
    ],
    fences: [{ id: "fence", start: [2500, 3000], end: [2500, 8000] }],
  });
  const [wall, across] = plan.buildings[0].levels[0].walls;
  const lines = [wall, across, ...plan.fences];
  // 100 pixels per metre, so snapping reaches 100mm
  const drag = (handle: LineHandle, start: { x: number; y: number }, cursor: { x: number; y: number }, free = false) =>
    lineDragMove(wall, handle, start, cursor, snapTargets(lines, wall, handle, true), 100, free);
  return { wall, drag };
};

describe("wall and fence handles", () => {
  it("finds the handle under the pointer", () => {
    const { wall } = setup();
    expect(lineHandleAt(wall, { x: 4, y: 0 }, 100)).toEqual({ kind: "endDot", end: "end" });
    // The arrow sits beyond the end, past half the wall's width and a gap
    expect(lineHandleAt(wall, { x: 4.3, y: 0 }, 100)).toEqual({ kind: "endArrow", end: "end" });
    // The perpendicular arrow is beside the middle, on face A's side
    expect(lineHandleAt(wall, { x: 2, y: 0.3 }, 100)).toEqual({ kind: "perpendicular" });
    expect(lineHandleAt(wall, { x: 1, y: 0.02 }, 100)).toEqual({ kind: "body" });
    expect(lineHandleAt(wall, { x: 1, y: 0.5 }, 100)).toBeUndefined();
  });

  it("snaps an end moving along the wall to other walls and to 10mm steps, unless free", () => {
    const { drag } = setup();
    const arrow: LineHandle = { kind: "endArrow", end: "end" };
    // Near the wall across its path
    expect(drag(arrow, { x: 4, y: 0 }, { x: 4.95, y: 0.4 }).move).toEqual({
      kind: "end",
      item: expect.anything(),
      end: "end",
      position: [5000, 0],
    });
    const stepped = drag(arrow, { x: 4, y: 0 }, { x: 4.3337, y: 0 });
    expect(stepped.move).toMatchObject({ position: [4330, 0] });
    expect(stepped.readout).toBe("Length 4,330 mm (+330)");
    expect(drag(arrow, { x: 4, y: 0 }, { x: 4.3337, y: 0 }, true).move).toMatchObject({ position: [4334, 0] });
  });

  it("snaps a moving wall's line or ends to the ends of others", () => {
    const { drag } = setup();
    // Moving at right angles lines the wall up with the fence's end
    expect(drag({ kind: "perpendicular" }, { x: 2, y: 0.3 }, { x: 2, y: 3.25 }).move).toMatchObject({
      kind: "translate",
      delta: [0, 3000],
      perpendicular: true,
    });
    // Moving freely puts the wall's start on the fence's end
    expect(drag({ kind: "body" }, { x: 1, y: 0 }, { x: 3.45, y: 3.04 }).move).toMatchObject({
      kind: "translate",
      delta: [2500, 3000],
    });
  });

  it("snaps a whole wall to where a measurement that the plan doesn't agree with says it is", () => {
    const walls = [
      { id: "north", type: "timberFramed", width: 100, start: [0, 0], end: [4000, 0] },
      { id: "south", type: "timberFramed", width: 100, start: [4000, 3000], end: [0, 3000] },
    ];
    // They are 2,900mm apart in the plan
    const measured = { id: "m", from: { wall: "north", face: "A" }, to: { wall: "south", face: "A" }, distance: 2963 };
    const plan = Plan.fromJson({
      formatVersion: PLAN_FORMAT_VERSION,
      measurements: [measured],
      buildings: [{ id: "house", name: "House", levels: [{ id: "ground", number: 0, name: "Ground", walls }] }],
    });
    const level = plan.buildings[0].levels[0];
    const [north, south] = level.walls;
    const drag = (item: typeof north, kind: "perpendicular" | "body", x: number, y: number, free = false) =>
      lineDragMove(
        item,
        { kind },
        { x: 1, y: 1 },
        { x: 1 + x, y: 1 + y },
        snapTargets(level.walls, item, { kind }, true),
        100,
        free,
      );
    expect(drag(south, "perpendicular", 0, 0.1)).toMatchObject({
      move: { delta: [0, 63], perpendicular: true },
      readout: "Moved 63 mm · fits measured 2,963",
    });
    // Whichever end is dragged, and straight across unless it is clearly dragged along too
    expect(drag(north, "body", 0.04, -0.1).move).toMatchObject({ delta: [0, -63] });
    expect(drag(north, "body", 0.504, -0.1).move).toMatchObject({ delta: [500, -63] });
    expect(drag(south, "perpendicular", 0, 0.1, true).move).toMatchObject({ delta: [0, 100] });
    expect(drag(south, "perpendicular", 0, 0.3).move).toMatchObject({ delta: [0, 300] });

    // Once it fits, it no longer holds the wall there
    expect(new PlanEditor(plan, () => {}).moveLine(drag(south, "body", 0, 0.05).move).ok).toBe(true);
    expect(measurementHolds(level.measurements[0])).toBe(true);
    expect(drag(south, "perpendicular", 0, 0.02).move).toMatchObject({ delta: [0, 20] });
  });

  it("nudges the handle last dragged in the arrow key's direction", () => {
    const { wall } = setup();
    expect(lineNudgeMove(wall, { kind: "endArrow", end: "start" }, { x: -1, y: 0 }, 10)).toMatchObject({
      position: [-10, 0],
    });
    // Arrows across an end arrow's line do nothing
    expect(lineNudgeMove(wall, { kind: "endArrow", end: "start" }, { x: 0, y: 1 }, 10)).toBeUndefined();
    expect(lineNudgeMove(wall, { kind: "perpendicular" }, { x: 0, y: -1 }, 1)).toMatchObject({ delta: [0, -1] });
    expect(lineNudgeMove(wall, { kind: "body" }, { x: 1, y: 0 }, 10)).toMatchObject({ delta: [10, 0] });
  });

  it("drags a group of lines, snapping any of their ends, or to 10mm steps", () => {
    const { wall } = setup();
    const plan = wall.level!.building!.plan!;
    const targets = lineSnapTargets(plan.fences);
    // The wall's end lands on the fence's end at (2.5m, 3m)
    expect(translationDragMove([wall], { x: 1, y: 0 }, { x: -0.48, y: 3.03 }, targets, 100, false).delta).toEqual([
      -1500, 3000,
    ]);
    const stepped = translationDragMove([wall], { x: 1, y: 0 }, { x: 1.2034, y: -0.0151 }, targets, 100, false);
    expect(stepped).toMatchObject({ delta: [200, -20], readout: "Moved +200, −20 mm" });
    expect(translationDragMove([wall], { x: 1, y: 0 }, { x: 1.2034, y: 0 }, targets, 100, true).delta).toEqual([
      203, 0,
    ]);
    expect(isOnLines([wall], { x: 2, y: 0.05 }, 100)).toBe(true);
    expect(isOnLines([wall], { x: 2, y: 0.2 }, 100)).toBe(false);
  });
});

describe("drawnLineEnd", () => {
  // The ends and centrelines of the walls and fence above, at 100 pixels per metre, so snapping reaches 100mm
  const targets = () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [{ number: 0, name: "Ground", walls: [{ id: "wall", start: [0, 0], end: [4000, 0] }] }],
        },
      ],
      fences: [{ id: "fence", start: [2500, 3000], end: [2500, 8000] }],
    });
    return lineSnapTargets([...plan.buildings[0].levels[0].walls, ...plan.fences]);
  };
  const start = { x: 10, y: 10 };

  it("keeps to the nearest multiple of 15° and 10mm steps", () => {
    // 3m along at 50°, which is nearer to 45°
    const angle = (50 * Math.PI) / 180;
    const { end, guides } = drawnLineEnd(
      start,
      { x: 10 + 3 * Math.cos(angle), y: 10 + 3 * Math.sin(angle) },
      targets(),
      100,
      false,
    )!;
    const length = 3 * Math.cos((5 * Math.PI) / 180);
    const along = Math.round(length * 100) / 100;
    expect(end).toEqual([
      Math.round((10 + along * Math.SQRT1_2) * 1000),
      Math.round((10 + along * Math.SQRT1_2) * 1000),
    ]);
    expect(guides).toEqual([]);
  });

  it("goes to another line's end at any angle", () => {
    const { end, guides } = drawnLineEnd({ x: 1, y: 3 }, { x: 4.05, y: 0.04 }, targets(), 100, false)!;
    expect(end).toEqual([4000, 0]);
    expect(guides).toEqual([{ kind: "point", at: { x: 4, y: 0 } }]);
  });

  it("lines up with another line's end along the angle", () => {
    // Across from (0, 5m) to 30mm short of the fence's line
    const { end } = drawnLineEnd({ x: 0, y: 5 }, { x: 2.47, y: 5.02 }, targets(), 100, false)!;
    expect(end).toEqual([2500, 5000]);
  });

  it("is where the cursor is when free", () => {
    expect(drawnLineEnd(start, { x: 12.3456, y: 10.1234 }, targets(), 100, true)).toEqual({
      end: [12346, 10123],
      guides: [],
    });
  });

  it("has no end beside its start, even when that is another line's end", () => {
    const corner = { x: 4, y: 0 };
    expect(drawnLineEnd(corner, { x: 4.09, y: 0.02 }, targets(), 100, false)).toBeUndefined();
    // Just beyond, lining up with the corner is still within reach, but would be no length
    expect(drawnLineEnd(corner, { x: 4.101, y: 0 }, targets(), 100, false)?.end).toEqual([4100, 0]);
  });

  it("goes to a nearer end of another line, however close to its start", () => {
    expect(drawnLineEnd({ x: 4.08, y: 0 }, { x: 4.02, y: 0 }, targets(), 100, false)?.end).toEqual([4000, 0]);
  });
});

describe("drawnLineStart", () => {
  // As above: a wall from (0, 0) to (4m, 0), and a fence from (2.5m, 3m) to (2.5m, 8m)
  const targets = {
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 2.5, y: 3 },
      { x: 2.5, y: 8 },
    ],
    segments: [
      { from: { x: 0, y: 0 }, to: { x: 4, y: 0 } },
      { from: { x: 2.5, y: 3 }, to: { x: 2.5, y: 8 } },
    ],
  };
  const start = (x: number, y: number, free = false) => drawnLineStart({ x, y }, targets, 100, free).start;

  it("goes to another line's end", () => {
    expect(start(3.95, 0.06)).toEqual([4000, 0]);
  });

  it("goes onto another line, lining up along it with other ends", () => {
    expect(start(1.234, 0.05)).toEqual([1234, 0]);
    expect(start(2.45, 0.05)).toEqual([2500, 0]);
  });

  it("lines up with other lines' ends away from any line", () => {
    expect(start(1, 3.04)).toEqual([1000, 3000]);
  });

  it("is where the cursor is when free, or with nothing near", () => {
    expect(start(3.95, 0.06, true)).toEqual([3950, 60]);
    expect(start(1.2, 1.3)).toEqual([1200, 1300]);
  });
});

describe("meetsLine", () => {
  it("is true at another line's ends and along it, allowing for rounding", () => {
    const { wall } = setup();
    expect(meetsLine([4000, 0], [wall])).toBe(true);
    expect(meetsLine([1234, 0], [wall])).toBe(true);
    expect(meetsLine([1234, 2], [wall])).toBe(false);
    expect(meetsLine([4100, 0], [wall])).toBe(false);
  });
});

describe("drawnLineReadout", () => {
  it("gives the length, angle and both positions", () => {
    expect(drawnLineReadout([1000, 5000], [1000, 1750])).toEqual([
      "Length 3,250 mm · 90°",
      "Start 1000, 5000",
      "End 1000, 1750",
    ]);
  });
});
