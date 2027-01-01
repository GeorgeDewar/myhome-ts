import { describe, expect, it, vi } from "vitest";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

// A 5m wall with two openings, the first with a post between two windows
const setup = () => {
  const openings = [
    {
      id: "a",
      width: 1000,
      distanceAlongWall: 1000,
      contents: [
        { id: "w1", type: "Window" as const, windowType: "fixed" as const, width: 300 },
        { id: "p", type: "Post" as const, x: 300, width: 100 },
        { id: "w2", type: "Window" as const, windowType: "fixed" as const, x: 400, width: 600 },
      ],
    },
    { id: "b", width: 800, distanceAlongWall: 3000 },
  ];
  const walls = [{ id: "wall", start: [0, 0] as [number, number], end: [5000, 0] as [number, number], openings }];
  const plan = Plan.fromJson({ buildings: [{ name: "House", levels: [{ number: 0, name: "Ground", walls }] }] });
  const notify = vi.fn();
  const [a, b] = plan.buildings[0].levels[0].walls[0].openings;
  return { plan, editor: new PlanEditor(plan, notify), notify, a, b };
};

describe("moving and resizing openings", () => {
  it("moves an opening up to the next one, as one change, and no further", () => {
    const { plan, editor, notify, a } = setup();
    expect(editor.moveOpening(a, { distanceAlongWall: 2100, width: 1000 })).toEqual({ ok: true });
    expect(a.distanceAlongWall.toJson()).toBe(2100);
    expect(notify).toHaveBeenCalledTimes(1);
    const before = plan.toJson();
    expect(editor.moveOpening(a, { distanceAlongWall: 2110, width: 1000 }).ok).toBe(false);
    expect(editor.moveOpening(a, { distanceAlongWall: 400, width: 1000 }).ok).toBe(false);
    expect(plan.toJson()).toEqual(before);
  });

  it("widens and narrows the windows in an opening in proportion, keeping its post's width", () => {
    const { editor, a } = setup();
    const items = () => a.contents.map(({ x, width }) => [x?.toJson(), width?.toJson()]);
    expect(editor.moveOpening(a, { distanceAlongWall: 1100, width: 1900 })).toEqual({ ok: true });
    expect(items()).toEqual([
      [undefined, 600],
      [600, 100],
      [700, 1200],
    ]);
    expect(editor.moveOpening(a, { distanceAlongWall: 1100, width: 550 })).toEqual({ ok: true });
    expect(items()).toEqual([
      [undefined, 150],
      [150, 100],
      [250, 300],
    ]);
    // 100mm of post, and the narrower window down to 50mm
    expect(editor.moveOpening(a, { distanceAlongWall: 1100, width: 240 }).ok).toBe(false);
    expect(editor.moveOpening(a, { distanceAlongWall: 1100, width: 250 }).ok).toBe(true);
  });
});
