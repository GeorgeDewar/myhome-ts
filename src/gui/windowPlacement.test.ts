import { describe, expect, it } from "vitest";
import { placeWindow } from "./windowPlacement";

const view = { left: 240, top: 80, right: 1440, bottom: 880 };
const size = { width: 720, height: 440 };

describe("placing a window over the plan", () => {
  it("opens at the top left when that covers none of the item", () => {
    expect(placeWindow(size, view)).toEqual({ x: 252, y: 92 });
    expect(placeWindow(size, view, { left: 1100, top: 600, right: 1300, bottom: 800 })).toEqual({ x: 252, y: 92 });
  });

  it("opens in the corner that covers least of the item", () => {
    expect(placeWindow(size, view, { left: 300, top: 100, right: 600, bottom: 300 })).toEqual({ x: 708, y: 92 });
    expect(placeWindow(size, view, { left: 260, top: 90, right: 1430, bottom: 420 })).toEqual({ x: 252, y: 428 });
  });

  it("stays on the screen when it is bigger than the view", () => {
    expect(placeWindow({ width: 1300, height: 900 }, view)).toEqual({ x: 128, y: 12 });
  });
});
