import { describe, expect, it } from "vitest";
import { createAdaptation, suitableExposure } from "./exposure";

const livingRoom = 6.5;

const after = (adaptation: ReturnType<typeof createAdaptation>, level: number, seconds: number) => {
  for (let time = 0; time < seconds; time += 0.05) {
    adaptation.see(level);
    adaptation.step(0.05, 5);
  }
  return adaptation.exposure;
};

describe("exposure", () => {
  it("stays the same in a somewhat brighter or darker room", () => {
    const adaptation = createAdaptation(suitableExposure(livingRoom));
    expect(after(adaptation, livingRoom + 2, 10)).toBe(suitableExposure(livingRoom));
    expect(after(adaptation, livingRoom - 2, 10)).toBe(suitableExposure(livingRoom));
  });

  it("eases to a much brighter view over several seconds", () => {
    const indoors = suitableExposure(livingRoom);
    const outdoors = suitableExposure(livingRoom + 6);
    const adaptation = createAdaptation(indoors);
    // Hardly at first, partly after a couple of seconds, and all the way in the end
    expect(indoors - after(adaptation, livingRoom + 6, 0.25)).toBeLessThan(0.15);
    const part = (indoors - after(adaptation, livingRoom + 6, 2)) / (indoors - outdoors);
    expect(part).toBeGreaterThan(0.3);
    expect(part).toBeLessThan(0.7);
    expect(after(adaptation, livingRoom + 6, 10)).toBeCloseTo(outdoors, 0);
  });

  it("shows dark places darker than bright ones, even once adapted", () => {
    expect(livingRoom + suitableExposure(livingRoom)).toBeGreaterThan(2 + suitableExposure(2));
  });
});
