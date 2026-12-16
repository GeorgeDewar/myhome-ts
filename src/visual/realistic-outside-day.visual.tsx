import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, cladTestPlan, lightingAt, show3D } from "./harness";

test("3D, realistic lighting, outside by day", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([25, 5, 27], [19, 2.5, 13]),
    lighting: lightingAt("realistic", undefined, { stops: -4 }),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-outside-day");
});
