// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PressTracker, TouchTracker } from "./touchGestures";

const touch = (clientX: number, clientY: number, pointerId = 1) => ({
  pointerId,
  clientX,
  clientY,
  timeStamp: performance.now(),
});

describe("TouchTracker", () => {
  it("gives the pan of one finger, and the pan and zoom of two", () => {
    const tracker = new TouchTracker();
    tracker.down(touch(0, 0));
    expect(tracker.move(touch(5, 10))).toEqual({ centre: { x: 5, y: 10 }, dx: 5, dy: 10, factor: 1 });
    tracker.down(touch(105, 10, 2));
    expect(tracker.move(touch(205, 10, 2))).toEqual({ centre: { x: 105, y: 10 }, dx: 50, dy: 0, factor: 2 });
    tracker.up(touch(205, 10, 2));
    expect(tracker.move(touch(6, 10))).toMatchObject({ dx: 1, factor: 1 });
    expect(tracker.move(touch(0, 0, 3))).toBeUndefined();
  });
});

describe("PressTracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const none = () => false;

  it("recognises taps and double taps", () => {
    const press = new PressTracker();
    expect(press.down(touch(0, 0), none)).toBe(false);
    expect(press.up(touch(2, 2))).toBe("tap");
    expect(press.handled).toBe(false);
    vi.advanceTimersByTime(100);
    expect(press.down(touch(5, 5), none)).toBe(true);
    expect(press.up(touch(5, 5))).toBe("doubleTap");
    expect(press.handled).toBe(true);
    press.down(touch(5, 5), none);
    expect(press.up(touch(5, 5))).toBe("tap");
    vi.advanceTimersByTime(1000);
    press.down(touch(5, 5), none);
    expect(press.up(touch(5, 5))).toBe("tap");
  });

  it("recognises a long press that does something, and not once the finger has moved", () => {
    const press = new PressTracker();
    press.down(touch(0, 0), () => true);
    vi.advanceTimersByTime(600);
    expect(press.consumed).toBe(true);
    expect(press.up(touch(30, 30))).toBe("longPress");
    expect(press.handled).toBe(true);
    const onLongPress = vi.fn(() => true);
    press.down(touch(0, 0), onLongPress);
    press.move(touch(20, 0));
    vi.advanceTimersByTime(600);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(press.up(touch(20, 0))).toBeUndefined();
  });
});
