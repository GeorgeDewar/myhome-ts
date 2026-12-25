import { describe, expect, it } from "vitest";
import { createSlowness } from "./slowness";

/** Moves the view for a while at a number of frames a second, returning after how long it was found to be slow. */
const move = (slowness: ReturnType<typeof createSlowness>, seconds: number, framesASecond: number) => {
  for (let frame = 1; frame <= seconds * framesASecond; frame++) {
    if (slowness.record(1 / framesASecond)) return frame / framesASecond;
  }
  return undefined;
};

describe("slowness", () => {
  it("notices under 25 frames a second for 5 seconds", () => {
    const after = move(createSlowness(), 10, 20);
    expect(after).toBeGreaterThanOrEqual(5);
    expect(after).toBeLessThan(6.5);
    expect(move(createSlowness(), 60, 30)).toBeUndefined();
    // Even where each frame takes most of a second
    expect(move(createSlowness(), 20, 1.5)).toBeDefined();
  });

  it("starts again once the view is smooth", () => {
    const slowness = createSlowness();
    expect(move(slowness, 4, 15)).toBeUndefined();
    expect(move(slowness, 3, 60)).toBeUndefined();
    expect(move(slowness, 4, 15)).toBeUndefined();
  });
});
