// The 3D view with realistic lighting on a summer morning. Its views share their light, so adding one is cheap, as long
// as it shows the same layers.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, dayLighting, show3D } from "./harness";

test("3D, realistic lighting, outside by day", async () => {
  const canvas = await show3D({ camera: cameraLooking([25, 5, 27], [19, 2.5, 13]), lighting: dayLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-outside-day");
});

test("3D, realistic lighting, lounge by day", async () => {
  const canvas = await show3D({ camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]), lighting: dayLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-lounge-day");
});

test("3D, realistic lighting, the shed's corrugated iron walls and roof by day", async () => {
  const canvas = await show3D({ camera: cameraLooking([9.8, 3.0, 14.8], [9.2, 1.4, 11.9]), lighting: dayLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-shed-day");
});

test("3D, realistic lighting, inside the conservatory up to its polycarbonate roof and the eave's soffit by day", async () => {
  const canvas = await show3D({ camera: cameraLooking([22.2, 1.4, 5.0], [24.6, 2.5, 7.2]), lighting: dayLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-conservatory-day");
});

test("3D, realistic lighting, the conservatory from outside by day, with its frame cut to its roof", async () => {
  const canvas = await show3D({ camera: cameraLooking([19.8, 3.2, 3.1], [22.3, 2.0, 5.6]), lighting: dayLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-conservatory-outside-day");
});

test("3D, realistic lighting, the bedroom beside the verge where the upper storey cuts the lower roof away by day", async () => {
  // Nothing of the lower roof or its flashings comes through the wall
  const canvas = await show3D({
    camera: cameraLooking([11.709, 3.839, 8.457], [11.268, 3.981, 9.355]),
    lighting: dayLighting,
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-bedroom-verge-day");
});
