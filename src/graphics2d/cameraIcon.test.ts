import { describe, expect, it } from "vitest";
import { cameraIconGeometry } from "./cameraIcon";

describe("camera icon", () => {
  it("draws field of view lines either side of the direction the camera faces", () => {
    // Facing right along the plan, with a 90 degree field of view, at 100 pixels per metre
    const { body, fovLines } = cameraIconGeometry(
      { position: { x: 1, y: 2 }, yaw: -Math.PI / 2, horizontalFov: Math.PI / 2 },
      100,
    );
    const [left, right] = fovLines;
    const length = 3 * Math.SQRT1_2;
    expect(left.x).toBeCloseTo(1 + length);
    expect(left.y).toBeCloseTo(2 - length);
    expect(right.x).toBeCloseTo(1 + length);
    expect(right.y).toBeCloseTo(2 + length);
    // The body stays the same size on screen: 18 pixels long
    expect(Math.max(...body.map((point) => point.x)) - Math.min(...body.map((point) => point.x))).toBeCloseTo(0.18);
  });

  it("keeps the field of view lines visible when zoomed out", () => {
    const { fovLines } = cameraIconGeometry({ position: { x: 0, y: 0 }, yaw: 0, horizontalFov: 0 }, 5);
    expect(fovLines[0].y).toBeCloseTo(-12);
  });
});
