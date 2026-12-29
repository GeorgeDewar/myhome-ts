import { describe, expect, it, vi } from "vitest";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

// A 4m × 3m room with an opening on its top wall, centred 1m from the wall's start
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
              {
                id: "top",
                start: [0, 0],
                end: [4000, 0],
                openings: [{ id: "window", width: 800, distanceAlongWall: 1000 }],
              },
              { id: "right", start: [4000, 0], end: [4000, 3000] },
              { id: "bottom", start: [4000, 3000], end: [0, 3000] },
              { id: "left", start: [0, 3000], end: [0, 0] },
            ],
            rooms: [{ name: "Lounge", walls: [{ ref: "top" }, { ref: "right" }, { ref: "bottom" }, { ref: "left" }] }],
          },
        ],
      },
    ],
    fences: [
      { id: "f1", start: [10000, 0], end: [20000, 0] },
      { id: "f2", start: [20000, 0], end: [20000, 5000] },
    ],
  });
  const notify = vi.fn();
  const editor = new PlanEditor(plan, notify);
  const level = plan.buildings[0].levels[0];
  const wall = (id: string) => level.walls.find((candidate) => candidate.id === id)!;
  const ends = (id: string) => [wall(id).from.toJson(), wall(id).to.toJson()];
  return { plan, editor, notify, wall, ends };
};

describe("moving walls and fences", () => {
  it("moves an end with the ends joined to it, keeping openings in place when the start moves", () => {
    const { editor, notify, wall, ends } = setup();
    expect(editor.moveLine({ kind: "end", item: wall("top"), end: "start", position: [-500, 0] }).ok).toBe(true);
    expect(ends("top")).toEqual([
      [-500, 0],
      [4000, 0],
    ]);
    expect(ends("left")).toEqual([
      [0, 3000],
      [-500, 0],
    ]);
    expect(wall("top").openings[0].distanceAlongWall.toJson()).toBe(1500);
    expect(notify).toHaveBeenCalledTimes(1);

    expect(editor.moveLine({ kind: "end", item: wall("top"), end: "end", position: [4200, 0] }).ok).toBe(true);
    expect(ends("right")[0]).toEqual([4200, 0]);
    expect(wall("top").openings[0].distanceAlongWall.toJson()).toBe(1500);
  });

  it("leaves joined ends behind when detached", () => {
    const { editor, wall, ends } = setup();
    const result = editor.moveLine(
      { kind: "end", item: wall("top"), end: "end", position: [3500, -500] },
      { detach: true },
    );
    expect(result.ok).toBe(true);
    expect(ends("right")[0]).toEqual([4000, 0]);
  });

  it("moves a wall at right angles, stretching the joined walls along their own directions", () => {
    const { editor, wall, ends } = setup();
    expect(editor.moveLine({ kind: "translate", item: wall("top"), delta: [0, -700], perpendicular: true }).ok).toBe(
      true,
    );
    expect(ends("top")).toEqual([
      [0, -700],
      [4000, -700],
    ]);
    expect(ends("right")[0]).toEqual([4000, -700]);
    expect(ends("left")[1]).toEqual([0, -700]);
    expect(wall("top").openings[0].distanceAlongWall.toJson()).toBe(1000);
  });

  it("turns a wall at an angle to follow a corner that moves, but not the walls beside one that moves itself", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                { id: "across", start: [0, 1000], end: [3000, 1000] },
                { id: "down", start: [3000, 1000], end: [3000, 4000] },
                { id: "angled", start: [3000, 1000], end: [4000, 0] },
              ],
            },
          ],
        },
      ],
    });
    const editor = new PlanEditor(plan, vi.fn());
    const [across, down, angled] = plan.buildings[0].levels[0].walls;
    const move = (item: typeof across, delta: [number, number]) =>
      expect(editor.moveLine({ kind: "translate", item, delta, perpendicular: true }).ok).toBe(true);
    move(across, [0, 200]);
    expect([across.to, down.from, angled.from].map((end) => end.toJson())).toEqual(Array(3).fill([3000, 1200]));
    expect(angled.to.toJson()).toEqual([4000, 0]);
    const directions = () => [
      across.from.toJson()[1] - across.to.toJson()[1],
      down.from.toJson()[0] - down.to.toJson()[0],
    ];
    move(angled, [100, 100]);
    expect(directions()).toEqual([0, 0]);
  });

  it("moves a whole wall freely, taking the joined ends with it", () => {
    const { editor, wall, ends } = setup();
    expect(editor.moveLine({ kind: "translate", item: wall("right"), delta: [300, 100] }).ok).toBe(true);
    expect(ends("right")).toEqual([
      [4300, 100],
      [4300, 3100],
    ]);
    expect(ends("top")[1]).toEqual([4300, 100]);
    expect(ends("bottom")[0]).toEqual([4300, 3100]);
  });

  it("refuses moves that would push an opening off its wall or flatten a room, changing nothing", () => {
    const { editor, notify, wall, ends } = setup();
    expect(editor.moveLine({ kind: "end", item: wall("top"), end: "end", position: [1200, 0] })).toMatchObject({
      ok: false,
      error: expect.stringContaining("opening"),
    });
    // Turning the right wall to run along the bottom wall's line leaves the room without a corner
    expect(
      editor.moveLine({ kind: "end", item: wall("right"), end: "start", position: [8000, 3000] }, { detach: true }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("Lounge") });
    expect(editor.moveLine({ kind: "end", item: wall("top"), end: "end", position: [0, 0] }).ok).toBe(false);
    expect(ends("top")).toEqual([
      [0, 0],
      [4000, 0],
    ]);
    expect(ends("right")[0]).toEqual([4000, 0]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("moves fences with the fences joined to them", () => {
    const { plan, editor } = setup();
    const [f1, f2] = plan.fences;
    expect(editor.moveLine({ kind: "end", item: f1, end: "end", position: [21000, 0] }).ok).toBe(true);
    expect(f2.from.toJson()).toEqual([21000, 0]);
  });
});
