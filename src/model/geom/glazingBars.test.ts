import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import { barCentres, glazingBarProfile, glazingBarRectangles } from "./glazingBars";

const windowIn = (window: object) => {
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
                id: "wall",
                start: [0, 0],
                end: [3000, 0],
                openings: [{ id: "opening", width: 1000, distanceAlongWall: 1000, contents: [window] }],
              },
            ],
          },
        ],
      },
    ],
  });
  const opening = plan.buildings[0].levels[0].walls[0].openings[0];
  const item = opening.contents[0];
  if (item.type !== "Window") throw new Error("Expected a window");
  return { opening, window: item };
};

describe("glazing bars", () => {
  it("divides a length into equal lites between bars", () => {
    expect(barCentres(1000, 1, 20)).toEqual([]);
    expect(barCentres(1000, 2, 20)).toEqual([500]);
    // Lites of (1000 - 2 × 20) / 3 = 320
    const centres = barCentres(1000, 3, 20);
    expect(centres[0]).toBeCloseTo(330);
    expect(centres[1]).toBeCloseTo(670);
  });

  it("places bars across the glass inside the sash, or the whole window for direct glazing", () => {
    const sashed = windowIn({
      type: "Window",
      windowType: "fixed",
      lites: { columns: 2, rows: 3 },
      sash: { widthTop: 50, widthRight: 60, widthBottom: 70, widthLeft: 80 },
      glazingBars: { width: 30 },
    });
    const bars = glazingBarRectangles(sashed.opening, sashed.window, { width: 1000, height: 1000 });
    expect(bars.filter((bar) => bar.orientation === "vertical")).toEqual([
      { orientation: "vertical", x: 80 + 430 - 15, y: 50, width: 30, height: 880 },
    ]);
    const horizontal = bars.filter((bar) => bar.orientation === "horizontal");
    expect(horizontal).toHaveLength(2);
    expect(horizontal[0]).toMatchObject({ x: 80, width: 860, height: 30 });
    expect(horizontal[0].y).toBeCloseTo(50 + (880 - 60) / 3);

    const direct = windowIn({ type: "Window", windowType: "direct", lites: { columns: 2 } });
    expect(glazingBarRectangles(direct.opening, direct.window, { width: 1000, height: 500 })).toEqual([
      { orientation: "vertical", x: 490, y: 0, width: 20, height: 500 },
    ]);
  });

  it("bevels the edges of each face, scaling bevels that don't fit while keeping their angle", () => {
    expect(glazingBarProfile(20, 30, { width: 0, depth: 0 }, { width: 5, depth: 0 })).toEqual([
      [-10, -15],
      [10, -15],
      [10, 15],
      [-10, 15],
    ]);
    const profile = glazingBarProfile(20, 30, { width: 6, depth: 2 }, { width: 4, depth: 8 });
    expect(profile).toHaveLength(8);
    expect(profile).toContainEqual([-4, -15]);
    expect(profile).toContainEqual([10, -13]);
    expect(profile).toContainEqual([10, 7]);
    expect(profile).toContainEqual([6, 15]);
    // A bevel wider than half the bar meets in a point at the centre of the face
    const pointed = glazingBarProfile(20, 30, { width: 20, depth: 10 }, { width: 0, depth: 0 });
    expect(pointed).toContainEqual([0, -15]);
    expect(pointed).toContainEqual([10, -10]);
    // Bevels deeper than the bar together are scaled to fit
    const deep = glazingBarProfile(20, 10, { width: 5, depth: 10 }, { width: 5, depth: 10 });
    expect(deep).toContainEqual([7.5, -5]);
    expect(deep).toContainEqual([10, 0]);
  });
});
