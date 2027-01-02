# Visual tests

Screenshot tests that render fixed views of the test plan and compare them with reference images kept in the repository. They catch changes in what the views look like that the unit tests, which check geometry and logic as numbers, can't: shading, light leaks, missing or wrongly coloured surfaces, drawing order in the 2D plan. They also help review intentional changes, as each one changes reference images that have to be looked at and accepted.

Requested and agreed by the user on 2026-12-16.

## Running them

- `pnpm test:visual` runs them; `pnpm test` leaves them out, as they take about 50 seconds (`vitest.visual.config.ts`).
- `pnpm test:visual -u` accepts changed images, writing new references. Only images that no longer match are rewritten.
- A new view's first run writes its reference and fails, so that it is looked at before it is relied on.
- A failure writes the actual image and an image of the differences to `.vitest/attachments/` (not committed). CI keeps them as the `visual-test-images` artifact of the run.
- They need Playwright's headless Chromium: `pnpm exec playwright install chromium-headless-shell`. Installing removes browsers that no installed Playwright uses.

## How they work

- **Runner:** Vitest's browser mode with Playwright's Chromium (`@vitest/browser-playwright`, `playwright`) and its `toMatchScreenshot`. It keeps one test runner, saves references beside the tests and writes difference images. Playwright's own test runner was the alternative; it does the same but would be a second runner and configuration.
- **What is rendered:** `src/visual/harness.tsx` mounts `PlanView2D` or `PlanView3D` with the test plan (`src/testData/McKeefry.json`) in a 640×400 box, and the tests screenshot the canvas, or for the 3D view a still copy of it (below). There is a file for each configuration (decided 2026-12-19): the 2D plan (`plan-2d`), simple lighting (`simple`), realistic lighting by day (`realistic-day`, 2026-12-12 at 09:00 NZDT), at night with the room lights on (`realistic-night`, at 23:00), and by day with everything hidden but the framing (`realistic-framing`), so that CI can run them in parallel. The 3D view stays open between a file's tests, which change only its camera and layers, so a realistic file works out its light once, however many views it has. References are kept by test file, in `src/visual/__screenshots__/<file>/`. This is quicker and steadier than driving the whole app through its start screen, and the views are where the drawing is. Files are named `*.visual.tsx` so that `pnpm test` doesn't pick them up.
- **The test plan is the user's own plan,** copied from `plan.json` in the private GeorgeDewar/home-plan repository (cloned over SSH), and refreshed from it from time to time as the user works on it (decided 2026-12-18), so that the tests cover what the app is really used for. Refreshing it changes reference images, which are sent to the user before and after as usual; tests that depend on details of the plan may need updating.
- **Rendering:** WebGL through SwiftShader, Chromium's software renderer, both locally and in CI, as CI has no GPU and a GPU would draw slightly differently. Colour profile and text smoothing are fixed too.
- **Specks in the software's images:** since the 3D view's edges are smoothed (2026-12-25), SwiftShader lets edges of framing hidden just behind cladding and linings show through as pale or dark specks, most on the shed's walls and faintly in the lounge. They are the same in every run. The same views drawn on a GPU have next to none, so they aren't a fault in the scene.

## Making the images repeatable

- **Fixed settings:** the date and time (given with its offset, so the sun doesn't depend on the time zone), the box's size, a device pixel ratio of 1, layer visibility and the camera. The 2D plan is without floor coverings, lights and measurements, which are off by default there. The lighting panel's button is hidden.
- **Exposure:** automatic, as in the app, so that the tests catch it going wrong (decided 2026-12-19; it was set by hand for each view before, which hid that the exposure settled in slightly different places and, for a while, didn't adapt at all after some changes). The harness waits for it to settle, adapting as fast as it can (`adaptSeconds`), as it otherwise takes many frames that each take a second or more in software, and it settles to exactly the same exposure each time (`lighting.md`). Within 3m of the last view the app keeps the exposure unless the view is much brighter or darker, so a file's views are further apart than that; otherwise an image would depend on which tests ran before it.
- **Waiting for the lighting:** realistic lighting is worked out a little each frame. The 3D canvas's `data-lighting` attribute becomes `finished` once the view has its plan, the sky light and room light shadows are done and the exposure has settled (`idle` in `createLighting`), and the harness waits for it. The tests pass `lightingWorkBudget` so that it is worked out in big steps; it still takes most of a realistic file's time in software, nearly all of it the sky light, and longer on CI's runners, so a test may take up to ten minutes (`testTimeout`). A close view takes longer than a distant one, whatever is in it, and each of its frames can take tens of seconds there.
- **A still copy of the 3D view:** once the view is finished, the harness has the 3D view draw one more frame and copies it to a 2D canvas, as soon as the view says it has drawn it (a `drawn` event on its canvas, as what is drawn is kept only until it is shown), and screenshots the copy, laid over the view. The browser's screenshots of the live view wait for two frames the same, which took seconds locally and minutes on CI, as each realistic frame takes seconds in software. With the 3D view drawing only when something changes (`docs/as-built.md`), the suite went from 2 min 37 s to 2 min 1 s locally (two runs of each, alternated, 2026-12-19); the images were unchanged.
- **Fonts:** room labels use IBM Plex Sans, which the app doesn't bundle, so a machine without it draws another font. The harness loads a bundled copy (`@fontsource/ibm-plex-sans`) before drawing, as the 2D plan doesn't draw its labels again once a font arrives. It waits until the font can be loaded, as its styles may not be in the page yet for the first test. Bundling it for the app too would make labels look the same everywhere, but is a separate decision.
- **Tolerance:** colours must match exactly (pixelmatch's `threshold` 0), with up to 0.05% of pixels (128) allowed to differ. Every view came out identical from run to run, on a busy machine too, once the 2D plan was drawn on the CPU (`--disable-accelerated-2d-canvas`, 2026-12-19). Drawn through Chromium's graphics process, its lines and small text were now and then smoothed slightly differently, once changing 1,058 pixels and failing a test. Without that setting the whole suite also waits 10 seconds at the end for the browser and Vite to close (3 runs of 3, against 1 of 8 with it, that one alongside the other checks); why isn't known. A colour tolerance was rejected because real changes can be slight: a fifth less sun changed colours by at most 11 levels out of 255, which pixelmatch's default tolerance let through, but over a third of the view.

## Views

Eighteen so far:

- **2D plan:** each storey whole; a close view of the lounge with doors, windows and room labels; a selected wall with its handles.
- **3D, simple lighting:** the house from outside; the lower roof's gable end; a gutter's end at a verge, close up; the lounge from inside; with linings hidden, framing where a partition meets an outside wall; with roofs hidden, the trusses and purlins under them, which the test sets as the test plan has none.
- **3D, realistic lighting by day:** the house from outside; the lounge; an upstairs bedroom beside the verge where the upper storey cuts the lower roof away, which once showed the roof's flashing through its wall; the shed, with corrugated iron walls and roof in sun and shade, as simple lighting has no sun to show the corrugations; the conservatory from inside, up to its roof and the eave's soffit; the conservatory from outside, with its glazed walls' frames cut to its roof.
- **3D, realistic lighting at night:** the lounge; the house from outside, lit from within.
- **3D, realistic lighting, framing only:** the office. Linings, cladding, ceilings, decking and roofs are hidden, leaving the framing of walls and floors. The user plans to add more.

More are added as features are, for example cladding and trim close up. A view is worth adding when it shows something no other view does. Another view of a configuration is cheap, about a second locally against 20 for one that needs its own light (measured 2026-12-19, when sharing the light took the suite from 2 min 2 s to 51 s), so realistic views are kept to the layers their file shows: hiding or showing a layer works out the light again. Views with layers hidden go in `simple`, where that costs little. A new file is for something that needs its own light, and adds a job to CI.

## Floor photos

`floor-photos.visual.tsx` makes materials from five of the user's photos of floors in the real `PhotoDialog` (requested 2026-12-30), as the unit tests use only generated pictures. The photos are in `src/testData/`, with feet cropped out and nothing in the files about where they were taken, as the repository is public. For each photo:

- **Found by itself:** nothing is touched but Next and Save. The corners of the paper, the turn, and the joints and ends of boards or the corners of the tiles are checked against positions read off the photo by eye, not taken from what the app found, so that a benchmark can't make a wrong answer right. What was found, and the saved texture repeated two by two, are then compared with reference images.
- **Corrected by hand:** each step is first put wrong with real mouse input, checked to be wrong, then put right with the mouse and arrow keys, and checked against the same positions. That covers dragging the corners, turning the dial, dragging and resizing the area, moving the grid and changing how many tiles it has, taking away and putting back the end of a board, moving a joint, and including parts of boards. The result has reference images of its own.

Another test zooms and moves the photo with two fingers and with the hand button, on a phone-sized screen. Input is sent through Chromium's own protocol (`Input.dispatchMouseEvent` and `dispatchTouchEvent`), as made-up events can't capture the pointer. Colours have to match exactly, as in the views; the results are the same in every run. The size written on the area is hidden, as its font depends on the machine.

## Changing what the views look like

- A change that is meant to alter the views updates the references (`pnpm test:visual -u`) in the same commit.
- Before committing, Claude sends the user the changed images, each before and after, and says which changes are intended. Changed images that the change shouldn't have touched are investigated, not accepted.
- GitHub shows changed images in a commit or pull request side by side, with swipe and onion-skin views.
- Updating Playwright can change the images through its Chromium; that update goes in a commit of its own with the new references.

## Matching CI

References are made locally under WSL. CI runs Ubuntu with the same Chromium, and its first run (2026-12-16) matched them. If CI's images come to differ, the references would instead be made in CI, by a manually run workflow that offers them as an artifact.

CI's machines are slower at software rendering: one after another, the tests took about 7 minutes there, against 2½ locally, delaying each deployment. So CI shares the test files among parallel jobs (`--shard`), which cost nothing as the repository is public; the deployment waits for them all. Each file gets a job, so the number of jobs (`shard` and `SHARDS` in `.github/workflows/ci.yml`) is changed to match the files. A self-hosted runner on a PC with a GPU would be faster still, but deployments would then wait for that PC, the references would have to be drawn on its GPU and driver, and GitHub advises against self-hosted runners for public repositories.

## Limits

- Reference images add to the repository each time they change; small sizes keep this modest.
- Only what the chosen views show is checked; the phone layout, dialogs (but for the photo dialog) and panels are not, though DOM screenshots could be added later.
- A change affecting only a few pixels, such as a shadow's offset at contact, can pass.
