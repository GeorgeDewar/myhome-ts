# Rendering views

`pnpm render` captures views of a plan as PNG images, for reproducing problems, checking changes and showing them before and after. It uses a render page kept open in a browser by `pnpm render:serve`, so that views after the first take about a second: the light, worked out once for a plan's geometry, is kept while the camera, time or exposure change.

Requested and agreed by the user on 2026-12-19. It replaces rendering each view in a run of the visual tests, which worked out the light again for every view, and the `pnpm shots` tool on the unmerged `shots` branch, which worked the same way.

## Using it

Start the render page and leave it running (in the background):

```bash
pnpm render:serve
```

Then capture views:

```bash
pnpm render --plan plan.json --out shots 'view=3d&3d=20.05,4.42,21.31,54.18,-9.63&name=garage' 'view=2d&level=floor-0&name=plan'
```

- **Views** are written like the part of the app's address after `#`, so a link copied from the app works as it is (its `plan=github:` is ignored; the plan comes from `--plan`). `3d=x,y,z,yaw,pitch` places the 3D camera (degrees, as in the address), `2d=x,y,scale` the 2D plan's middle and pixels per metre (fitted to the plan if not given), and `level=` the ID of the 2D plan's level. Also: `name=` (the file name), `layers=-roofs,+joists` (by their ids in `src/gui/layerVisibility.ts`, changing the app's defaults), `light=simple` (realistic by default), `time=09:30` or an ISO date and time (2026-12-12 at 14:00 NZDT by default, as in the visual tests), `lights=on`, `stops=-2` for a fixed exposure (otherwise it adapts to the view, as in the app, and the image is taken once it settles), and `size=800x500`.
- **Options:** `--plan <file>` (the test plan by default; its textures are read from a `textures` folder beside it), `--out <folder>` (`.renders` by default, which git ignores), `--size <width>x<height>` (640x400 by default, as in the visual tests), `--sheet <file>` to put the images side by side in one image too, with `--columns <n>` (2 by default), `--status`, and `--stop` to close the render page.
- A change to the code reloads the page, through Vite's dev server, so the next render shows it, after working out the light again.

## How it works

- **The page** (`render.html`, `src/render/`) mounts the 2D plan or the 3D view, as the app does, with its default layers. It isn't part of the app's build. It keeps the 3D view mounted and rebuilds its props only when their values change, so moving the camera keeps the geometry and light; changing layers or the plan rebuilds the geometry and works out the light again. It reads a plan again only when its file changes. Before an image is taken, it waits for the light and for an adapting exposure to settle (`data-lighting` on the canvas, as the visual tests do).
- **The server** (`scripts/renderServer.mjs`) runs Vite's dev server on port 5190, opens the page with Playwright's Chromium, and takes requests as JSON on 127.0.0.1:5191 (`scripts/render.mjs` sends them). To run a render page for another checkout at the same time, such as a worktree, set `RENDER_PORT` (for example `RENDER_PORT=5290`) for both commands; it moves both ports.
- **On the GPU under WSL:** Chromium in a window off screen, drawing through Mesa's D3D12 driver on the NVIDIA GPU (`MESA_D3D12_DEFAULT_ADAPTER_NAME` chooses another), as headless Chromium can't reach the GPU there. With `--software`, or without WSL's GPU, it draws in software (SwiftShader), headless. It prints which it uses.
- **Images of the 3D view are copied from its canvas** straight after a frame is drawn (the view's `drawn` event; a `redraw` event asks it to draw one, as it draws only when something changes), rather than by the browser's screenshots, which take 10 to 20 seconds each in software. The 2D plan's are screenshots, as its compass is drawn over the canvas.

## Timings

Measured on 2026-12-19 with the user's plan, at 640×400:

- **GPU (RTX 4060):** the first 3D view about 7 seconds, as its light is worked out; other views of the same plan and layers 0.4 to 1.5 seconds; after a change of layers or code, 3 to 5 seconds.
- **Software:** the first realistic view of the test plan's lounge about 45 seconds. Each image after it took about 12 seconds while the 3D view drew continuously, as copying the canvas waited for the frames queued before it; it now draws only when something changes, which should shorten this, but it hasn't been measured again.

## GPU and software images differ

Images drawn on this GPU don't match the visual tests' references, drawn in software (compared 2026-12-19): edges fall on different pixels, the 2D plan's lines and text are smoothed differently, and realistic shading differs by a level or two almost everywhere. So the visual tests stay in software, here and in CI, and the GPU is used for looking at views, where that doesn't matter.
