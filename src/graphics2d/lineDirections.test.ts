import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import type { Wall } from "../model/Wall";
import { drawnLineEnd, lineDragMove, lineSnapTargets, snapTargets } from "./lineHandles";

type Point = { x: number; y: number };
type Ends = [[number, number], [number, number]];

// A fence 3° off the plan's axes, with a crooked shed beside it
const setup = (walls: Record<string, Ends> = crookedShed) => {
  const plan = Plan.fromJson({
    buildings: [
      {
        name: "Shed",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: Object.entries(walls).map(([name, [start, end]]) => ({ id: name, name, start, end })),
          },
        ],
      },
    ],
    fences: [{ id: "fence", name: "Back fence", start: [-5000, -262], end: [5000, 262] }],
  });
  const level = plan.buildings[0].levels[0];
  const wall = (name: string) => level.walls.find((item) => item.name === name)!;
  const editor = new PlanEditor(plan, () => {});
  /** Drags an end to a point, at 100 pixels per metre so that snapping reaches 100mm, and makes the move. */
  const drag = (item: Wall, end: "start" | "end", to: Point, { free = false, detach = false } = {}) => {
    const handle = { kind: "endDot", end } as const;
    const targets = snapTargets([...level.walls, ...plan.fences], item, handle, false);
    const point = (end === "start" ? item.from : item.to).toJson();
    const from = { x: point[0] / 1000, y: point[1] / 1000 };
    const result = lineDragMove(item, handle, from, to, targets, 100, free, detach);
    expect(editor.moveLine(result.move, { detach }).ok).toBe(true);
    return result;
  };
  return { plan, wall, drag };
};

const crookedShed: Record<string, Ends> = {
  Back: [
    [0, 300],
    [2000, 300],
  ],
  Right: [
    [2000, 300],
    [2060, 1700],
  ],
  Front: [
    [2060, 1700],
    [-30, 1760],
  ],
  Left: [
    [-30, 1760],
    [0, 300],
  ],
};

const vector = (line: { from: Wall["from"]; to: Wall["to"] }) => {
  const [a, b] = [line.from.toJson(), line.to.toJson()];
  return { x: b[0] - a[0], y: b[1] - a[1] };
};
const length = (line: Wall) => Math.hypot(vector(line).x, vector(line).y);
/** The angle between two lines, in degrees from 0 to 90. */
const angleBetween = (a: Parameters<typeof vector>[0], b: Parameters<typeof vector>[0]) => {
  const [u, v] = [vector(a), vector(b)];
  return (Math.atan2(Math.abs(u.x * v.y - u.y * v.x), Math.abs(u.x * v.x + u.y * v.y)) * 180) / Math.PI;
};

describe("parallel and square snapping", () => {
  it("lines a shed up with a fence and squares it in three drags", () => {
    const { plan, wall, drag } = setup();
    const [back, right, front, left] = ["Back", "Right", "Front", "Left"].map(wall);
    expect(drag(back, "end", { x: 2.01, y: 0.42 }).note).toBe("Parallel to Back fence");
    expect(angleBetween(back, plan.fences[0])).toBeLessThan(0.05);
    expect(length(back)).toBeCloseTo(2000, -1);

    const rightLength = length(right);
    expect(drag(right, "end", { x: 1.93, y: 1.72 }).note).toBe("Square to Back");
    expect(angleBetween(right, back)).toBeGreaterThan(89.95);
    expect(Math.abs(length(right) - rightLength)).toBeLessThan(1);

    expect(drag(front, "end", { x: -0.05, y: 1.62 }).note).toContain("square corner");
    for (const [a, b] of [
      [back, right],
      [right, front],
      [front, left],
      [left, back],
    ]) {
      expect(angleBetween(a, b)).toBeGreaterThan(89.9);
    }
  });

  it("leaves the end where it is dragged when free, and joined lines out of it when detached", () => {
    const { wall, drag } = setup();
    expect(drag(wall("Back"), "end", { x: 2.01, y: 0.42 }, { free: true })).toMatchObject({
      move: { position: [2010, 420] },
      guides: [],
    });
    const detached = setup();
    expect(detached.drag(detached.wall("Right"), "end", { x: 2.01, y: 1.7 }, { detach: true }).note).toBe(
      "Square to Back",
    );
    expect(detached.wall("Front").from.toJson()).toEqual([2060, 1700]);
  });

  it("prefers another line's end to being parallel", () => {
    const { wall, drag } = setup({
      Back: crookedShed.Back,
      Other: [
        [2050, 450],
        [2050, 2000],
      ],
    });
    expect(drag(wall("Back"), "end", { x: 2.02, y: 0.42 }).move).toMatchObject({ position: [2050, 450] });
  });

  it("draws a wall parallel to a fence, but at a multiple of 15° when that is clearly nearer or no line is", () => {
    const { plan } = setup({ Back: crookedShed.Back });
    const draw = (start: Point, cursor: Point) => drawnLineEnd(start, cursor, lineSnapTargets(plan.fences), 100, false);
    const parallel = draw({ x: 0, y: 1 }, { x: 2, y: 1.1 })!;
    expect(parallel.note).toBe("Parallel to Back fence");
    expect(parallel.end[1]).toBeCloseTo(1105, -1);
    expect(draw({ x: 0, y: 1 }, { x: 2, y: 1.01 })).toMatchObject({ end: [2000, 1000] });
    const far = draw({ x: 0, y: 9 }, { x: 2, y: 9.1 })!;
    expect(far.end).toEqual([2000, 9000]);
    expect(far.note).toBeUndefined();
  });
});
