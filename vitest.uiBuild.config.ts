import { defineConfig } from "vitest/config";

// The test that builds the test plan through the app's UI, which `pnpm test` leaves out: `pnpm test:ui-build`. It runs
// in Node, starting a Vite dev server and driving Chromium with Playwright. See docs/ui-build-test.md.
export default defineConfig({
  test: { include: ["src/uiBuild/**/*.uibuild.ts"], environment: "node", testTimeout: 1_800_000, hookTimeout: 120_000 },
});
