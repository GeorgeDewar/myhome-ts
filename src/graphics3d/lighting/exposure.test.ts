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

  it("settles to the same exposure however long the frames take and wherever it started", () => {
    const settle = (from: number, frameSeconds: number) => {
      const adaptation = createAdaptation(suitableExposure(from));
      adaptation.see(livingRoom + 6.02, "settle");
      for (let frame = 0; frame < 1000 && !adaptation.settled; frame++) adaptation.step(frameSeconds, 1);
      expect(adaptation.settled).toBe(true);
      return adaptation.exposure;
    };
    const exposure = settle(livingRoom, 1 / 60);
    expect(settle(livingRoom, 0.2)).toBe(exposure);
    expect(settle(0, 1 / 30)).toBe(exposure);
  });

  it("settles where measuring at each exposure on the way suits the step on the other side", () => {
    const start = suitableExposure(livingRoom + 6);
    // Between two steps of what it adapts to, and the levels just either side, where the brightness is a little
    // different measured at different exposures
    const boundary = (Math.floor(start / 0.1) + 0.5) * 0.1;
    const levelFor = (exposure: number) => livingRoom + 6 - (exposure - start) / 0.85;
    const adaptation = createAdaptation(suitableExposure(livingRoom));
    adaptation.see(levelFor(boundary + 0.02), "settle");
    for (let frame = 0; frame < 2000 && !adaptation.settled; frame++) {
      adaptation.step(1 / 60, 5);
      if (frame % 30 === 0)
        adaptation.see(levelFor(adaptation.exposure > boundary ? boundary - 0.02 : boundary + 0.02));
    }
    expect(adaptation.settled).toBe(true);
  });

  it("shows dark places darker than bright ones, even once adapted", () => {
    expect(livingRoom + suitableExposure(livingRoom)).toBeGreaterThan(2 + suitableExposure(2));
  });
});
