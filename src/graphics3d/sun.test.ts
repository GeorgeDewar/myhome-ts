import { describe, expect, it } from "vitest";
import { sunDirection, sunPosition } from "./sun";

const degrees = (radians: number) => (radians * 180) / Math.PI;
// Wellington, New Zealand
const wellington = { latitude: -41.29, longitude: 174.78 };

describe("sun position", () => {
  it("is high in the north at midsummer solar noon in Wellington, and low at midwinter", () => {
    // Solar noon there is about 00:20 UTC
    const summer = sunPosition(new Date("2026-12-21T00:20:00Z"), wellington.latitude, wellington.longitude);
    expect(degrees(summer.altitude)).toBeCloseTo(90 - 41.29 + 23.44, 0);
    expect(Math.abs(degrees(summer.azimuth) - 180)).toBeGreaterThan(170);
    const winter = sunPosition(new Date("2026-06-21T00:20:00Z"), wellington.latitude, wellington.longitude);
    expect(degrees(winter.altitude)).toBeCloseTo(90 - 41.29 - 23.44, 0);
  });

  it("rises in the east in the morning and is below the horizon at midnight", () => {
    // 07:00 NZST on the equinox
    const morning = sunPosition(new Date("2026-03-20T19:00:00Z"), wellington.latitude, wellington.longitude);
    expect(degrees(morning.azimuth)).toBeGreaterThan(70);
    expect(degrees(morning.azimuth)).toBeLessThan(110);
    const midnight = sunPosition(new Date("2026-06-21T12:20:00Z"), wellington.latitude, wellington.longitude);
    expect(midnight.altitude).toBeLessThan(0);
  });

  it("turns north into the plan's axes using its bearing", () => {
    const noon = new Date("2026-12-21T00:20:00Z");
    // With the plan's up pointing north, the noon sun is towards -z (up the plan)
    const [x, y, z] = sunDirection(noon, { ...wellington, bearing: 0 });
    expect(y).toBeGreaterThan(0.9);
    expect(z).toBeLessThan(0);
    expect(Math.abs(x)).toBeLessThan(0.05);
    // With the plan's up pointing east, north is to the plan's left, -x
    const [turnedX, , turnedZ] = sunDirection(noon, { ...wellington, bearing: 90 });
    expect(turnedX).toBeLessThan(0);
    expect(Math.abs(turnedZ)).toBeLessThan(0.05);
  });
});
