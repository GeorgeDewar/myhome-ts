// The 3D view with simple lighting, which needs no light worked out, so layers can be changed cheaply here.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, plan, show3D, simpleLighting } from "./harness";

test("3D, simple lighting, outside", async () => {
  const canvas = await show3D({ camera: cameraLooking([32, 14, 30], [18, 2, 11]), lighting: simpleLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-outside");
});

test("3D, simple lighting, the lower roof's gable end, cut by the upper storey", async () => {
  const canvas = await show3D({ camera: cameraLooking([30, 5, 26], [24, 3.5, 15]), lighting: simpleLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-gable");
});

test("3D, simple lighting, a gutter's end at a verge, with the roofing carried on into it", async () => {
  const canvas = await show3D({
    camera: cameraLooking([26.5, 2.75, 18.75], [25.45, 2.5, 18.0]),
    lighting: simpleLighting,
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-gutter");
});

test("3D, simple lighting, inside the lounge", async () => {
  const canvas = await show3D({ camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]), lighting: simpleLighting });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-lounge");
});

test("3D, simple lighting, framing where a partition meets an outside wall", async () => {
  const canvas = await show3D({
    camera: cameraLooking([20.75, 4.1, 14.3], [19.65, 3.8, 15.4]),
    lighting: simpleLighting,
    layers: { wallLinings: false },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-partition-framing");
});

test("3D, simple lighting, the trusses and purlins under the roofs", async () => {
  // Set here, as the test plan has none; it stays under the roofs in any other view
  for (const roof of plan.buildings[0].roofs.filter(({ id }) => id === "roof1" || id === "lowerRoof")) {
    roof.defaults = { roof: { ...roof.defaults?.roof, framing: { type: "trusses" } } };
  }
  // The layers change too, which draws the plan again
  const canvas = await show3D({
    camera: cameraLooking([31, 11, 27], [20, 4.4, 11.5]),
    lighting: simpleLighting,
    layers: { roofs: false },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-roof-framing");
});
