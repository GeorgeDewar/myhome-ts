import { describe, expect, it } from "vitest";
import { colourOfTemperature, drawnLampTemperature, LAMP_ADAPTATION_MIREDS } from "./colourTemperature";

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

  it("draws lamps cooler by a fixed step in mireds, a smaller step in kelvin the warmer they are", () => {
    expect(drawnLampTemperature(3000)).toBeCloseTo(1e6 / (1e6 / 3000 - LAMP_ADAPTATION_MIREDS));
    expect(drawnLampTemperature(6500) - 6500).toBeGreaterThan(drawnLampTemperature(3000) - 3000);
    expect(drawnLampTemperature(10000)).toBe(15000);
  });
});
