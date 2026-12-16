import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, cladTestPlan, lightingAt, show2D, show3D, testPlanWith } from "./harness";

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

test("3D, simple lighting, inside the lounge", async () => {
  const canvas = await show3D({
    plan: testPlanWith(),
    camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]),
    lighting: lightingAt("simple"),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-simple-lounge");
});

const night = new Date("2026-12-12T23:00:00+13:00");

test("3D, realistic lighting, outside by day", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([25, 5, 27], [19, 2.5, 13]),
    lighting: lightingAt("realistic", undefined, { stops: -4 }),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-outside-day");
});

test("3D, realistic lighting, lounge by day", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]),
    lighting: lightingAt("realistic"),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-lounge-day");
});

test("3D, realistic lighting, lounge at night with room lights", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([20.7, 2.1, 11.0], [25, 1.4, 15.8]),
    lighting: lightingAt("realistic", night, { lightsOn: true, stops: 2.5 }),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-lounge-night");
});

test("3D, realistic lighting, office framing with linings hidden", async () => {
  const canvas = await show3D({
    plan: cladTestPlan(),
    camera: cameraLooking([20.2, 4.4, 12.5], [22.8, 3.8, 15.4]),
    lighting: lightingAt("realistic"),
    layers: { wallLinings: false },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-office-framing");
});
