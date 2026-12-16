import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, cladTestPlan, lightingAt, show3D } from "./harness";

test("3D, realistic lighting, lounge by day", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]),
    lighting: lightingAt("realistic"),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-lounge-day");
});
