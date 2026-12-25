# 3D performance

How the 3D view's performance is measured, and the results so far. Compare results only with others taken on the same machine.

## Measuring

- `pnpm perf:3d` builds the 3D scene of the test plan (`src/testData/McKeefry.json`) without a browser, with and without wall linings (`src/graphics3d/planGeometry.perf.ts`, run by `vitest.perf.config.ts`, so `pnpm test` leaves it out). It reports the meshes, materials, geometries, triangles and transparent meshes, which are exact, the draws each frame takes, which is an estimate, and the median time to build the scene in Node. The counts show a change's effect on the scene's size straight away, whatever the machine.
- `pnpm perf:3d:browser` builds the app and runs `scripts/perf3dBrowser.mjs`, which serves the build, opens it in headless Chromium, loads the test plan and switches to the 3D view five times. It reports the first switch and the median of the rest, each timed from pressing the tab to the third frame. It then profiles 120 frames from the view's starting camera, reporting the median and 95th percentile time between frames and the JavaScript per frame. Under WSL it draws on the GPU, through Mesa's D3D12 driver (`GALLIUM_DRIVER=d3d12` with ANGLE on OpenGL, `--use-angle=gl`), which needs WSLg's `DISPLAY` even though Chromium is headless; `MESA_D3D12_DEFAULT_ADAPTER_NAME` chooses between GPUs. Elsewhere, or with `--software`, it draws in software (SwiftShader), which is much slower than a GPU. It prints the renderer it used. The results below from before 2026-12-15 were drawn in software, so compare with them only using `--software`. On the development machine, the GPU took frames from 267 ms to 17 ms and the whole run from 53 s to 17 s. JavaScript per frame is the steadiest figure; switch times vary by about 20% between runs. Give a folder as an argument to measure another build, as `node scripts/perf3dBrowser.mjs <dist folder>` after `vite build --outDir <dist folder>`. It needs a Chromium headless shell: `CHROME_PATH`, or the newest that Playwright has downloaded to `~/.cache/ms-playwright`.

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

With lighting (lighting.md) added, in simple lighting, 2026-12-14, on the same machine but not comparable with the figures above, as it was under a different load. Medians of two or three runs of `pnpm perf:3d:browser`, which measured simple lighting as the view opened with it then. Since 2026-12-15 the view opens with realistic lighting, so the script now measures that, and its results aren't comparable with these:

| Build                                                    | First switch | Later switches | Frame interval (median / p95) | JavaScript per frame |
| -------------------------------------------------------- | ------------ | -------------- | ----------------------------- | -------------------- |
| `main` at `44047fe`, without lighting                    | 372 ms       | 306 ms         | 17 / 33 ms                    | 11.6 ms              |
| Lighting's shader always in place                        | 513 ms       | 439 ms         | 33 / 58 ms                    | 17.6 ms              |
| Lighting's shader only with realistic lighting (adopted) | 371 ms       | 339 ms         | 17 / 33 ms                    | 11.9 ms              |

Experiments (the second was adopted):

| Experiment                                                                  | First switch | Later switches | Frame interval (median / p95) | JavaScript per frame |
| --------------------------------------------------------------------------- | ------------ | -------------- | ----------------------------- | -------------------- |
| Glass blended by opacity (0.15)                                             | 592 ms       | 648 ms         | 33 / 67 ms                    | 18 ms                |
| Glass with full-strength reflections over the scene dimmed by opacity (0.1) | 631 ms       | 670 ms         | 33 / 67 ms                    | 19 ms                |
| Transmission glass, one material per colour                                 | 660 ms       | 1650 ms        | 133 / 217 ms                  | 29 ms                |
| Glass blended by opacity, one material per colour                           | 552 ms       |                | 17 / 50 ms                    | 15 ms                |

The last row was measured with an earlier version of the browser script, before it repeated the switch.

## Sharpness (2026-12-25)

The view used to be drawn with one pixel for each layout pixel, without smoothing its edges. On the user's phone, whose screen has about 3 each way, lines looked jagged and thin ones broke into dashes. Compared at the phone's size, smoothing alone (4 samples a pixel) removed most of the steps but looked soft and left some thin lines broken, while 2 pixels each way with smoothing looked nearly as good as 3.

- **Smoothing is always on,** as phones' and tablets' graphics chips are made to do it cheaply, and it adds little lighting work. It can't be changed without making the canvas again.
- **Pixels are what cost,** as realistic lighting is worked out for each: 2 each way is 4 times as many, and 3 is 9 times. The user's tablet was already slow with realistic lighting at 1. So the view is drawn with 2 at most while moving, or fewer if frames are slow, and with all the screen has, up to 3, once it has been still for 0.2 seconds with its light settled. As a still view isn't drawn again, that costs one frame or so.
- **Fewer when frames are slow** (`sharpness.ts`): every 12 frames of moving, if the median took longer than 1/40 second, it goes down to 1, and stays there only if that cut the time by at least 15%. After 5 seconds of moving smoothly it tries a step up (1.5, then 2), going back a step and waiting twice as long each time that proves too slow, so that it doesn't go back and forth. Changing the lighting mode or the view's size starts it again from the top. Frames while the light is being worked out don't count.
- **Only if it helps:** a phone saving its battery may draw 30 frames a second whatever is in them, and a slow processor isn't helped by fewer pixels. The first version went soft for nothing there, so it now goes back to where it was if frames are no faster, and waits 5 seconds of moving before trying again, doubled each time.
- **One change on its own stays sharp,** such as selecting something, rather than the view going soft for a moment.

The user tried it and found that it works well (2026-12-25).

## Offering basic lighting (2026-12-25)

Realistic lighting is too slow on some devices, such as the user's tablet, so the app offers to turn it off there. It goes by how fast the view really moves, as a graphics chip's name is hidden or vague in some browsers and a list of them would need keeping up, and a quick test on opening would delay it and miss a device that slows down as it warms up. The user chose a message over switching by itself.

- **Under 25 frames a second for 5 seconds** (`slowness.ts`), judged a second at a time and starting again after any second that is fast enough. Several short movements add up. A phone saving its battery, at 30, doesn't count as slow.
- **Only while moving, with the light worked out.** A still view isn't drawn, and working out the light is slow on any device but soon over.
- **Sharpness comes down first,** within the first second, so a device that is smooth with fewer pixels isn't asked.
