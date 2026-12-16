import { test } from "vitest";
import { cameraLooking, cladTestPlan, lightingAt, show3D, snap } from "./harness";

const night = new Date("2026-12-12T23:00:00+13:00");

test("3D, realistic lighting, lounge at night with room lights", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]),
    lighting: lightingAt("realistic", night, { lightsOn: true, stops: 2.5 }),
  });
  await snap(canvas, "3d-realistic-lounge-night");
});
