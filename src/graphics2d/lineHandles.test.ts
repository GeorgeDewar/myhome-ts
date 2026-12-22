import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import {
  drawnLineEnd,
  isOnLines,
  lineDragMove,
  lineHandleAt,
  lineNudgeMove,
  lineSnapTargets,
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
    lineDragMove(wall, handle, start, cursor, snapTargets(lines, wall, handle), 100, free);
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
    );
    const length = 3 * Math.cos((5 * Math.PI) / 180);
    const along = Math.round(length * 100) / 100;
    expect(end).toEqual([
      Math.round((10 + along * Math.SQRT1_2) * 1000),
      Math.round((10 + along * Math.SQRT1_2) * 1000),
    ]);
    expect(guides).toEqual([]);
  });

  it("goes to another line's end at any angle", () => {
    const { end, guides } = drawnLineEnd({ x: 1, y: 3 }, { x: 4.05, y: 0.04 }, targets(), 100, false);
    expect(end).toEqual([4000, 0]);
    expect(guides).toEqual([{ kind: "point", at: { x: 4, y: 0 } }]);
  });

  it("lines up with another line's end along the angle", () => {
    // Across from (0, 5m) to 30mm short of the fence's line
    const { end } = drawnLineEnd({ x: 0, y: 5 }, { x: 2.47, y: 5.02 }, targets(), 100, false);
    expect(end).toEqual([2500, 5000]);
  });

  it("is where the cursor is when free", () => {
    expect(drawnLineEnd(start, { x: 12.3456, y: 10.1234 }, targets(), 100, true)).toEqual({
      end: [12346, 10123],
      guides: [],
    });
  });
});
