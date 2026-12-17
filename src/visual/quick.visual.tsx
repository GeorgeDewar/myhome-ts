// The 2D plan and simple lighting, which are quick to draw. Realistic views each have a file, so that CI can run
// them in parallel jobs.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, lightingAt, show2D, show3D, testPlanWith } from "./harness";

test("2D plan, ground floor", async () => {
  const canvas = await show2D({ plan: testPlanWith(), level: 0 });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-floor-0");
});

test("2D plan, first floor", async () => {
  const canvas = await show2D({ plan: testPlanWith(), level: 1 });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-floor-1");
});

test("2D plan, close up on doors, windows and room labels", async () => {
  const canvas = await show2D({ plan: testPlanWith(), level: 0, zoom: { x: 335, y: 225, factor: 4 } });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-close-up");
});

test("2D plan, a selected wall with its handles", async () => {
  const plan = testPlanWith();
  const wall = plan.buildings[0].levels[0].walls.find((item) => item.id === "wall11")!;
  const canvas = await show2D({
    plan,
    level: 0,
    selection: { targets: [{ kind: "wall", item: wall }], activeIndex: 0 },
    zoom: { x: 335, y: 225, factor: 4 },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-selected-wall");
});

test("3D, simple lighting, outside", async () => {
  const canvas = await show3D({
    plan: testPlanWith(),
    camera: cameraLooking([32, 14, 30], [18, 2, 11]),
    lighting: lightingAt("simple"),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-outside");
});

test("3D, simple lighting, the lower roof's gable end, cut by the upper storey", async () => {
  const canvas = await show3D({
    plan: testPlanWith(),
    camera: cameraLooking([30, 5, 26], [24, 3.5, 15]),
    lighting: lightingAt("simple"),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-gable");
});

test("3D, simple lighting, inside the lounge", async () => {
  const canvas = await show3D({
    plan: testPlanWith(),
    camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]),
    lighting: lightingAt("simple"),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-lounge");
});

test("3D, simple lighting, framing where a partition meets an outside wall", async () => {
  const canvas = await show3D({
    plan: testPlanWith(),
    camera: cameraLooking([20.75, 4.1, 14.3], [19.65, 3.8, 15.4]),
    lighting: lightingAt("simple"),
    layers: { wallLinings: false },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-partition-framing");
});
