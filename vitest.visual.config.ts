import { playwright } from "@vitest/browser-playwright";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vite.config.ts";

// Screenshot tests, which `pnpm test` leaves out: `pnpm test:visual`, and `pnpm test:visual -u` to accept changed
// images. See docs/visual-tests.md.
export default mergeConfig(
  base,
  defineConfig({
    // Found only once a test is running otherwise, which reloads the page in the middle of it
    optimizeDeps: { include: ["@radix-ui/react-tabs"] },
    test: {
      include: ["src/visual/**/*.visual.tsx"],
      testTimeout: 600_000,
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
              // Or lines in the 2D plan are now and then smoothed slightly differently, when the machine is busy
              "--disable-accelerated-2d-canvas",
            ],
          },
          contextOptions: { deviceScaleFactor: 1, timezoneId: "Pacific/Auckland", locale: "en-NZ" },
        }),
        instances: [{ browser: "chromium" }],
        viewport: { width: 800, height: 600 },
        screenshotFailures: false,
        expect: {
          toMatchScreenshot: {
            // Frames with realistic lighting take a while to draw in software, and two the same are needed; a close view's
            // frames take tens of seconds each on CI's runners
            timeout: 180_000,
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
