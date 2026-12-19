// The 3D view with realistic lighting at night, with the room lights on. Its views share their light, so adding one is
// cheap, as long as it shows the same layers.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, nightLighting, show3D } from "./harness";

test("3D, realistic lighting, lounge at night with room lights", async () => {
  const canvas = await show3D({ camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]), lighting: nightLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-lounge-night");
});

test("3D, realistic lighting, outside at night with room lights", async () => {
  const canvas = await show3D({ camera: cameraLooking([25, 5, 27], [19, 2.5, 13]), lighting: nightLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-outside-night");
});
