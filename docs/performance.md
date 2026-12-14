# 3D performance

How the 3D view's performance is measured, and the results so far. Compare results only with others taken on the same machine.

## Measuring

- `pnpm perf:3d` builds the 3D scene of the test plan (`src/testData/McKeefry.json`) without a browser, with and without wall linings (`src/graphics3d/planGeometry.perf.ts`, run by `vitest.perf.config.ts`, so `pnpm test` leaves it out). It reports the meshes, materials, geometries, triangles and transparent meshes, which are exact, the draws each frame takes, which is an estimate, and the median time to build the scene in Node. The counts show a change's effect on the scene's size straight away, whatever the machine.
- `pnpm perf:3d:browser` builds the app and runs `scripts/perf3dBrowser.mjs`, which serves the build, opens it in headless Chromium, loads the test plan and switches to the 3D view five times. It reports the first switch and the median of the rest, each timed from pressing the tab to the third frame. It then profiles 120 frames from the view's starting camera, reporting the median and 95th percentile time between frames and the JavaScript per frame. Chromium draws in software (SwiftShader), so the drawing is much slower than on a real GPU. JavaScript per frame is the steadiest figure; switch times vary by about 20% between runs. Give a folder as an argument to measure another build, as `node scripts/perf3dBrowser.mjs <dist folder>` after `vite build --outDir <dist folder>`. It needs a Chromium headless shell: `CHROME_PATH`, or the newest that Playwright has downloaded to `~/.cache/ms-playwright`.

## Why the 3D view is slow (2026-12-07)

- **Glass (since replaced).** Glass used three.js transmission (`glassMaterial`), so each frame drew all the opaque meshes a second time, into a multisampled half-float target, as the view through the glass. That pass drew in linear colour, not sRGB, so three.js decided every material's shader program afresh twice a frame (`getProgram`), which was most of the JavaScript time. Glass is now drawn once over the scene behind it, with full-strength reflections over a view dimmed by 10%, chosen from the experiments below.
- **A material for every mesh.** Each box, prism and leaf has its own material, so that cost and the draws grow with the number of meshes. Wall linings added about 430 meshes, which made both worse.
- **Switching starts from scratch.** The 3D view is unmounted when hidden, so each switch creates a renderer and lighting environment, prepares the shaders and builds the scene.
- **It draws continuously,** 60 times a second, even when nothing changes.

## Results

Same machine, 2026-12-07. Node figures from `pnpm perf:3d`; browser figures from `pnpm perf:3d:browser`.

| Build                                                                | Meshes | Materials | Draws per frame | Scene build | First switch | Later switches | Frame interval (median / p95) | JavaScript per frame |
| -------------------------------------------------------------------- | ------ | --------- | --------------- | ----------- | ------------ | -------------- | ----------------------------- | -------------------- |
| `main` at `0d8012e` (transmission glass)                             | 1248   | 1285      | ~2393           | 53 ms       | 900–960 ms   | 910–1450 ms    | 133 / 200 ms                  | 63 ms                |
| Without wall linings                                                 | 817    | 854       | ~1531           | 18 ms       |              |                |                               |                      |
| Glass with full reflections over a dimmed view, without transmission | 1248   | 1285      | 1248            | 60 ms       | 671 ms       | 716 ms         | 50 / 83 ms                    | 20 ms                |

With lighting (lighting.md) added, in the simple lighting the view opens with, 2026-12-14, on the same machine but not comparable with the figures above, as it was under a different load. Medians of two or three runs of `pnpm perf:3d:browser`:

| Build                                                 | First switch | Later switches | Frame interval (median / p95) | JavaScript per frame |
| ----------------------------------------------------- | ------------ | -------------- | ----------------------------- | -------------------- |
| `main` at `44047fe`, without lighting                 | 372 ms       | 306 ms         | 17 / 33 ms                    | 11.6 ms              |
| Lighting's shader always in place                     | 513 ms       | 439 ms         | 33 / 58 ms                    | 17.6 ms              |
| Lighting's shader only with sun and shadows (adopted) | 371 ms       | 339 ms         | 17 / 33 ms                    | 11.9 ms              |

Experiments (the second was adopted):

| Experiment                                                                  | First switch | Later switches | Frame interval (median / p95) | JavaScript per frame |
| --------------------------------------------------------------------------- | ------------ | -------------- | ----------------------------- | -------------------- |
| Glass blended by opacity (0.15)                                             | 592 ms       | 648 ms         | 33 / 67 ms                    | 18 ms                |
| Glass with full-strength reflections over the scene dimmed by opacity (0.1) | 631 ms       | 670 ms         | 33 / 67 ms                    | 19 ms                |
| Transmission glass, one material per colour                                 | 660 ms       | 1650 ms        | 133 / 217 ms                  | 29 ms                |
| Glass blended by opacity, one material per colour                           | 552 ms       |                | 17 / 50 ms                    | 15 ms                |

The last row was measured with an earlier version of the browser script, before it repeated the switch.
