import { test } from "vitest";
import { cameraLooking, cladTestPlan, lightingAt, show3D, snap } from "./harness";

test("3D, realistic lighting, outside by day", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([25, 5, 27], [19, 2.5, 13]),
    lighting: lightingAt("realistic", undefined, { stops: -4 }),
  });
  await snap(canvas, "3d-realistic-outside-day");
});
