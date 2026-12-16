import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, cladTestPlan, lightingAt, show3D } from "./harness";

test("3D, realistic lighting, office framing with linings hidden", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([20.2, 4.4, 12.5], [22.8, 3.8, 15.4]),
    lighting: lightingAt("realistic"),
    layers: { wallLinings: false },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-office-framing");
});
