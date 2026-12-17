import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, lightingAt, show3D, testPlanWith } from "./harness";

test("3D, realistic lighting, corrugated iron cladding close up", async () => {
  const plan = testPlanWith((json) => {
    json.buildings![0].defaults!.exteriorWall!.cladding = { type: "profiledMetal" };
  });
  const canvas = await show3D({
    plan,
    camera: cameraLooking([20.2, 1.7, 19.6], [18.9, 1.5, 17.4]),
    // Morning sun rakes across this wall, showing the corrugations
    lighting: lightingAt("realistic", new Date("2026-12-12T10:30:00+13:00"), { stops: -4 }),
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-corrugated-iron");
});
