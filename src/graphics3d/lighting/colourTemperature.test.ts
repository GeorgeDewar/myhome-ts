import { describe, expect, it } from "vitest";
import { colourOfTemperature } from "./colourTemperature";

describe("colour of a temperature", () => {
  it("is white at daylight's, warmer below and cooler above, with the same luminance", () => {
    const daylight = colourOfTemperature(6500);
    for (const channel of [daylight.r, daylight.g, daylight.b]) expect(channel).toBeCloseTo(1, 1);
    const warm = colourOfTemperature(2700);
    expect(warm.r).toBeGreaterThan(warm.g);
    expect(warm.g).toBeGreaterThan(warm.b);
    const cool = colourOfTemperature(10000);
    expect(cool.b).toBeGreaterThan(cool.r);
    for (const colour of [warm, cool, colourOfTemperature(1000)]) {
      expect(0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b).toBeCloseTo(1);
    }
  });
});
