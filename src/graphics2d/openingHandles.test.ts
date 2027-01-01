import { describe, expect, it } from "vitest";
import type { JsonPosition, JsonWall } from "../model/json/Document";
import { Plan } from "../model/Plan";
import {
  openingDragMove,
  openingHandleAt,
  openingNudgeMove,
  openingSnapTargets,
  type OpeningHandle,
} from "./openingHandles";

// 100 pixels to the metre, so snaps reach 100mm
const SCALE = 100;

// A 6m × 3m room, with a wall across it meeting its top wall at 4m, and openings in its top and bottom walls
const setup = (reversed = false) => {
  const wall = (id: string, start: JsonPosition, end: JsonPosition, openings?: JsonWall["openings"]) => ({
    id,
    start,
    end,
    width: 100,
    openings,
  });
  const top = [
    { id: "a", width: 1000, distanceAlongWall: 1500 },
    { id: "b", width: 600, distanceAlongWall: 5000 },
  ];
  const plan = Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              reversed
                ? wall("top", [6000, 0], [0, 0], [{ id: "a", width: 1000, distanceAlongWall: 4500 }])
                : wall("top", [0, 0], [6000, 0], top),
              wall("right", [6000, 0], [6000, 3000]),
              wall("bottom", [6000, 3000], [0, 3000], [{ id: "c", width: 1400, distanceAlongWall: 3770 }]),
              wall("left", [0, 3000], [0, 0]),
              wall("across", [4000, 0], [4000, 3000]),
            ],
            rooms: [{ name: "Lounge", walls: [{ ref: "top" }, { ref: "right" }, { ref: "bottom" }, { ref: "left" }] }],
          },
        ],
      },
    ],
  });
  const { walls } = plan.buildings[0].levels[0];
  const [opening] = walls[0].openings;
  const drag = (handle: OpeningHandle, by: number, free = false) => {
    const targets = openingSnapTargets(walls[0], opening, walls);
    return openingDragMove(walls[0], opening, handle, { x: 0, y: 0 }, { x: by / 1000, y: 0.3 }, targets, SCALE, free);
  };
  return { wall: walls[0], opening, drag };
};

const end = (which: "start" | "end", centred = false): OpeningHandle => ({ kind: "end", end: which, centred });

describe("opening handles", () => {
  it("finds the dots, the body and the arrow, leaving room to move a small opening by its middle", () => {
    const { wall, opening } = setup();
    const at = (x: number, y: number, scale = SCALE, radius?: number) =>
      openingHandleAt(wall, opening, { x, y }, scale, radius);
    expect(at(1.02, 0)).toEqual({ kind: "end", end: "start" });
    expect(at(2, 0.03)).toEqual({ kind: "end", end: "end" });
    expect(at(1.5, 0)).toEqual({ kind: "move" });
    expect(at(1.5, 0.3)).toEqual({ kind: "move" });
    expect(at(1.5, 1)).toBeUndefined();
    expect(at(1.5, 0, 20, 22)).toEqual({ kind: "move" });
  });
});

describe("dragging an opening", () => {
  it("moves along the wall in 10mm steps, or freely", () => {
    const { drag } = setup();
    expect(drag({ kind: "move" }, -303).move).toEqual({ distanceAlongWall: 1200, width: 1000 });
    expect(drag({ kind: "move" }, -303, true).move).toEqual({ distanceAlongWall: 1197, width: 1000 });
  });

  it("stops at the next opening and at the wall's end", () => {
    const { drag } = setup();
    expect(drag({ kind: "move" }, 9000, true).move.distanceAlongWall).toBe(4200);
    expect(drag({ kind: "move" }, -9000, true).move.distanceAlongWall).toBe(500);
    expect(drag(end("end"), 9000, true).move).toEqual({ distanceAlongWall: 2850, width: 3700 });
    expect(drag(end("start"), -9000, true).move).toEqual({ distanceAlongWall: 1000, width: 2000 });
  });

  it("resizes from either end with the other staying put, or about the middle", () => {
    const { drag } = setup();
    expect(drag(end("end"), 203).move).toEqual({ distanceAlongWall: 1600, width: 1200 });
    expect(drag(end("start"), 203).move).toEqual({ distanceAlongWall: 1600, width: 800 });
    expect(drag(end("end", true), 203).move).toEqual({ distanceAlongWall: 1500, width: 1410 });
    // Limited by the nearer side, which is the wall's start
    expect(drag(end("end", true), 9000).move).toEqual({ distanceAlongWall: 1500, width: 3000 });
    expect(drag(end("end"), -9000).move).toEqual({ distanceAlongWall: 1025, width: 50 });
  });

  it("snaps clear of a wall that meets its own, and into line with an opening across the room", () => {
    const { drag } = setup();
    // Its edge to the wall's face at 3950
    expect(drag({ kind: "move" }, 1920).move.distanceAlongWall).toBe(3450);
    // The other's middle is at 2230, and its far edge at 2930
    const aligned = drag({ kind: "move" }, 700);
    expect(aligned.move.distanceAlongWall).toBe(2230);
    expect(aligned.guides).toHaveLength(1);
    expect(drag(end("end"), 900).move).toEqual({ distanceAlongWall: 1965, width: 1930 });
  });

  it("snaps to the middle of the space between the walls that meet its own", () => {
    const { drag } = setup();
    // Between faces at 50 and 3950
    const { move, readout } = drag({ kind: "move" }, 470);
    expect(move.distanceAlongWall).toBe(2000);
    expect(readout).toEqual(["Moved 500 mm", "Gaps 1,450 and 1,450 mm"]);
  });

  it("gives the gaps in the order they are seen", () => {
    expect(setup().drag({ kind: "move" }, -300).readout[1]).toBe("Gaps 650 and 2,250 mm");
    expect(setup(true).drag({ kind: "move" }, -300).readout[1]).toBe("Gaps 650 and 2,250 mm");
  });
});

describe("nudging an opening", () => {
  it("repeats the last handle in the key's direction", () => {
    const { wall, opening } = setup();
    const [left, down] = [
      { x: -1, y: 0 },
      { x: 0, y: 1 },
    ];
    expect(openingNudgeMove(wall, opening, { kind: "move" }, left, 1)?.distanceAlongWall).toBe(1499);
    expect(openingNudgeMove(wall, opening, { kind: "move" }, down, 10)).toBeUndefined();
    expect(openingNudgeMove(wall, opening, end("start"), left, 10)).toEqual({ distanceAlongWall: 1495, width: 1010 });
    expect(openingNudgeMove(wall, opening, end("end", true), left, 1)).toEqual({ distanceAlongWall: 1500, width: 998 });
  });
});
