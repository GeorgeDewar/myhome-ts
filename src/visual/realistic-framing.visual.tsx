// The 3D view with realistic lighting on a summer morning and everything hidden but the framing: the walls' and the
// floors', with their windows and doors. Its views share their light, so adding one is cheap.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { cameraLooking, dayLighting, show3D } from "./harness";

// Skirting and cornices are hidden with the linings
const framingOnly = { wallLinings: false, wallCladding: false, ceilings: false, decking: false, roofs: false };

test("3D, realistic lighting, the office's framing", async () => {
  const canvas = await show3D({
    camera: cameraLooking([20.2, 4.4, 12.5], [22.8, 3.8, 15.4]),
    lighting: dayLighting,
    layers: framingOnly,
  });
  await expect.element(page.elementLocator(canvas)).toMatchScreenshot("3d-realistic-office-framing");
});
