import { describe, expect, it } from "vitest";
import { formatViewLocation, parseViewLocation, type ViewLocation } from "./viewLocation";
import { sampleAt } from "../storage/samplePlans";

describe("view location", () => {
  it("writes the plan, view, floor and both views' positions readably", () => {
    expect(
      formatViewLocation({
        plan: "github:owner/repo",
        view: "3d",
        level: { building: "House", level: 0 },
        camera: { x: 1.23456, y: 1.6, z: -2, yaw: Math.PI / 2, pitch: -Math.PI / 12 },
        plan2D: { x: 4.5, y: -3.25, scale: 42.123456 },
      }),
    ).toBe("#plan=github:owner/repo&view=3d&level=House:0&3d=1.235,1.6,-2,90,-15&2d=4.5,-3.25,42.12");
  });

  it("reads back what it writes", () => {
    const location: ViewLocation = {
      plan: "github:owner/repo",
      view: "2d",
      level: { building: "Garage: old & new", level: -1 },
      camera: { x: 1, y: 2, z: 3, yaw: Math.PI / 4, pitch: 0 },
      plan2D: { x: 0, y: 0, scale: 20 },
    };
    const read = parseViewLocation(formatViewLocation(location));
    expect(read.plan).toBe("github:owner/repo");
    expect(read.view).toBe("2d");
    expect(read.level).toEqual({ building: "Garage: old & new", level: -1 });
    expect(read.camera?.yaw).toBeCloseTo(Math.PI / 4, 3);
    expect(read.plan2D).toEqual({ x: 0, y: 0, scale: 20 });
  });

  it("reads a sample plan's address, which names a sample by its ID", () => {
    expect(parseViewLocation("#plan=sample:mckeefry&view=3d")).toEqual({ plan: "sample:mckeefry", view: "3d" });
    expect(sampleAt(parseViewLocation("#plan=sample:mckeefry").plan)?.name).toBe("McKeefry house");
    expect(sampleAt("sample:unknown")).toBeUndefined();
  });

  it("writes nothing when there is nothing to keep", () => {
    expect(formatViewLocation({})).toBe("");
  });

  it("ignores parts it doesn't recognise or that aren't valid", () => {
    expect(parseViewLocation("#plan=other:x&view=4d&level=House&3d=1,2,3&2d=1,2,0&other=1")).toEqual({});
    expect(parseViewLocation("")).toEqual({});
  });
});
