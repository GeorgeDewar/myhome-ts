// The 2D plan.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { plan, show2D } from "./harness";

test("2D plan, ground floor", async () => {
  const canvas = await show2D({ level: 0 });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-floor-0");
});

test("2D plan, first floor", async () => {
  const canvas = await show2D({ level: 1 });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-floor-1");
});

test("2D plan, close up on doors, windows and room labels", async () => {
  const canvas = await show2D({ level: 0, zoom: { x: 335, y: 225, factor: 4 } });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-close-up");
});

test("2D plan, a selected wall with its handles", async () => {
  const wall = plan.buildings[0].levels[0].walls.find((item) => item.id === "wall11")!;
  const canvas = await show2D({
    level: 0,
    selection: { targets: [{ kind: "wall", item: wall }], activeIndex: 0 },
    zoom: { x: 335, y: 225, factor: 4 },
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("plan-2d-selected-wall");
});
