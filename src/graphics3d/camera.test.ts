import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Plan } from "../model/Plan";
import {
  applyCameraPose,
  cameraState,
  horizontalFov,
  initialCameraState,
  planDirectionForYaw,
  yawForPlanDirection,
} from "./camera";

describe("3D camera", () => {
  it("converts between plan directions and yaw, facing up the plan at zero", () => {
    expect(yawForPlanDirection(0, -1)).toBeCloseTo(0);
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0.6, -0.8],
    ]) {
      const direction = planDirectionForYaw(yawForPlanDirection(dx, dy));
      expect(direction.x).toBeCloseTo(dx);
      expect(direction.y).toBeCloseTo(dy);
    }
  });

  it("applies a pose so the camera looks along the plan direction, and reads it back", () => {
    const camera = new THREE.PerspectiveCamera(60, 2);
    applyCameraPose(camera, { x: 1, y: 1.6, z: 2, yaw: yawForPlanDirection(1, 0), pitch: 0.2 });
    const forward = camera.getWorldDirection(new THREE.Vector3());
    // Plan x is world x and plan y is world z
    expect(forward.x).toBeGreaterThan(0.9);
    expect(forward.z).toBeCloseTo(0);
    expect(forward.y).toBeCloseTo(Math.sin(0.2));
    const state = cameraState(camera);
    expect(state).toMatchObject({ x: 1, y: 1.6, z: 2 });
    expect(state.yaw).toBeCloseTo(yawForPlanDirection(1, 0));
    expect(state.pitch).toBeCloseTo(0.2);
    expect(state.horizontalFov).toBeCloseTo(horizontalFov(60, 2));
  });

  it("starts looking down at the whole plan from above a corner", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [{ number: 0, name: "Ground", walls: [{ id: "wall", start: [0, 0], end: [10000, 0] }] }],
        },
      ],
    });
    const state = initialCameraState(plan, 1.5);
    expect(state.x).toBeGreaterThan(10);
    expect(state.z).toBeGreaterThan(0);
    expect(state.y).toBeGreaterThan(2.4);
    expect(state.pitch).toBeLessThan(0);
    // Facing back towards the middle of the wall, up and to the left on the plan
    const direction = planDirectionForYaw(state.yaw);
    expect(direction.x).toBeLessThan(0);
    expect(direction.y).toBeLessThan(0);
  });

  it("widens the horizontal field of view with the aspect ratio", () => {
    expect(horizontalFov(60, 1)).toBeCloseTo(Math.PI / 3);
    expect(horizontalFov(60, 2)).toBeGreaterThan(Math.PI / 3);
  });
});
