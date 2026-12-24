import { describe, expect, it } from "vitest";
import { createSharpness } from "./sharpness";

/** Moves the view for a while, with each frame taking what `frame` says for the pixels it is drawn with. */
const move = (sharpness: ReturnType<typeof createSharpness>, seconds: number, frame: (ratio: number) => number) => {
  const drawn: number[] = [];
  let time = 0;
  while (time < seconds) {
    const took = frame(sharpness.ratio);
    time += took;
    sharpness.changed(time);
    sharpness.record(took);
    drawn.push(sharpness.ratio);
  }
  return { time, drawn };
};
const FAST = 1 / 60;

describe("sharpness", () => {
  it("draws fewer pixels while moving, and all of the screen's once still", () => {
    const sharpness = createSharpness(() => 3);
    const { time } = move(sharpness, 2, () => FAST);
    expect(sharpness.ratio).toBe(2);
    expect(sharpness.sharpen(time + 0.1)).toBe(false);
    expect(sharpness.sharpen(time + 0.3)).toBe(true);
    expect(sharpness.ratio).toBe(3);
    // Such as selecting something, which isn't moving
    sharpness.changed(time + 5);
    expect(sharpness.ratio).toBe(3);
  });

  it("draws fewer still when frames are slow, and settles rather than going back and forth", () => {
    const sharpness = createSharpness(() => 2);
    const { drawn } = move(sharpness, 120, (ratio) => (ratio > 1.5 ? 0.04 : FAST));
    expect(sharpness.ratio).toBe(1.5);
    const tries = drawn.filter((ratio, index) => ratio === 2 && drawn[index - 1] === 1.5).length;
    expect(tries).toBeGreaterThan(0);
    expect(tries).toBeLessThan(6);
  });

  it("goes back to more pixels once they are fast enough", () => {
    const sharpness = createSharpness(() => 2);
    move(sharpness, 3, (ratio) => ratio * 0.05);
    expect(sharpness.ratio).toBe(1);
    move(sharpness, 30, () => FAST);
    expect(sharpness.ratio).toBe(2);
  });

  it("keeps its pixels when fewer don't help, as when a phone saves its battery", () => {
    const sharpness = createSharpness(() => 3);
    const { drawn } = move(sharpness, 120, () => 1 / 30);
    expect(sharpness.ratio).toBe(2);
    expect(drawn.filter((ratio) => ratio < 2).length).toBeLessThan(drawn.length * 0.03);
  });

  it("stays the same on a screen with one pixel for each layout pixel", () => {
    const sharpness = createSharpness(() => 1);
    const { time, drawn } = move(sharpness, 2, () => 0.1);
    expect(new Set(drawn)).toEqual(new Set([1]));
    expect(sharpness.sharpen(time + 1)).toBe(false);
  });
});
