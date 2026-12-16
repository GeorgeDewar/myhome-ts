import { playwright } from "@vitest/browser-playwright";
import { readFileSync, realpathSync } from "node:fs";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vite.config.ts";

// Screenshot tests, which `pnpm test` leaves out: `pnpm test:visual`, and `pnpm test:visual -u` to accept changed
// images. See docs/visual-tests.md.
//
// `pnpm shots` (scripts/shots.mjs) uses this too, setting SHOTS_DIR to save the tests' views there rather than compare
// them, or with SHOTS_SPECS, the custom shots listed in that file, and SHOTS_PLAN to use that plan rather than the test
// plan. They are drawn in software like the tests: on this machine's GPU, in WSL, shots took longer.
const shotsDir = process.env.SHOTS_DIR ?? "";
const shotSpecs = process.env.SHOTS_SPECS ? readFileSync(process.env.SHOTS_SPECS, "utf8") : "";
const shotPlan = process.env.SHOTS_PLAN ? readFileSync(process.env.SHOTS_PLAN, "utf8") : "";

export default mergeConfig(
  base,
  defineConfig({
    // Shots may be saved outside the project, and a commit's copy uses the checkout's packages
    ...(shotsDir ? { server: { fs: { allow: [".", shotsDir, realpathSync("node_modules")] } } } : {}),
    test: {
      include: shotSpecs ? ["src/visual/custom.shots.tsx"] : ["src/visual/**/*.visual.tsx"],
      provide: { shotsDir, shotSpecs, shotPlan },
      testTimeout: 180_000,
      // One page at a time, as drawing in software is slow and pages would compete
      fileParallelism: false,
      browser: {
        enabled: true,
        headless: true,
        provider: playwright({
          launchOptions: {
            // Software WebGL, the same here and in CI, with colour and text drawn the same on every machine
            args: [
              "--use-gl=angle",
              "--use-angle=swiftshader",
              "--enable-unsafe-swiftshader",
              "--force-color-profile=srgb",
              "--font-render-hinting=none",
              "--disable-lcd-text",
            ],
          },
          contextOptions: { deviceScaleFactor: 1, timezoneId: "Pacific/Auckland", locale: "en-NZ" },
        }),
        instances: [{ browser: "chromium" }],
        // Room for custom shots' larger sizes
        viewport: shotsDir ? { width: 1920, height: 1200 } : { width: 800, height: 600 },
        screenshotFailures: false,
        expect: {
          toMatchScreenshot: {
            // Frames with realistic lighting take a while to draw in software, and two the same are needed
            timeout: 60_000,
            comparatorName: "pixelmatch",
            // Any change in colour counts, as real changes can be slight: a fifth less sun changes colours by at most 11
            // levels, but over a third of the view. A few pixels may differ, as small text is smoothed slightly
            // differently depending on what was drawn before.
            comparatorOptions: { threshold: 0, allowedMismatchedPixelRatio: 0.0005 },
          },
        },
      },
    },
  }),
);
