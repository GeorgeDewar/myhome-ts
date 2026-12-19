# Visual tests

Screenshot tests that render fixed views of the test plan and compare them with reference images kept in the repository. They catch changes in what the views look like that the unit tests, which check geometry and logic as numbers, can't: shading, light leaks, missing or wrongly coloured surfaces, drawing order in the 2D plan. They also help review intentional changes, as each one changes reference images that have to be looked at and accepted.

Requested and agreed by the user on 2026-12-16.

## Running them

- `pnpm test:visual` runs them; `pnpm test` leaves them out, as they take about two minutes (`vitest.visual.config.ts`).
- `pnpm test:visual -u` accepts changed images, writing new references. Only images that no longer match are rewritten.
- A new view's first run writes its reference and fails, so that it is looked at before it is relied on.
- A failure writes the actual image and an image of the differences to `.vitest/attachments/` (not committed). CI keeps them as the `visual-test-images` artifact of the run.
- They need Playwright's headless Chromium: `pnpm exec playwright install chromium-headless-shell`. Installing removes browsers that no installed Playwright uses.

## How they work

- **Runner:** Vitest's browser mode with Playwright's Chromium (`@vitest/browser-playwright`, `playwright`) and its `toMatchScreenshot`. It keeps one test runner, saves references beside the tests and writes difference images. Playwright's own test runner was the alternative; it does the same but would be a second runner and configuration.
- **What is rendered:** `src/visual/harness.tsx` mounts `PlanView2D` or `PlanView3D` with the test plan (`src/testData/McKeefry.json`) in a 640×400 box, and the tests screenshot the canvas, or for the 3D view a still copy of it (below): the 2D plan and simple lighting in `src/visual/quick.visual.tsx`, and each realistic view in a file of its own (`realistic-*.visual.tsx`), so that CI can run them in parallel. References are kept by test file, in `src/visual/__screenshots__/<file>/`. This is quicker and steadier than driving the whole app through its start screen, and the views are where the drawing is. Files are named `*.visual.tsx` so that `pnpm test` doesn't pick them up.
- **The test plan is the user's own plan,** copied from `plan.json` in the private GeorgeDewar/home-plan repository (cloned over SSH), and refreshed from it from time to time as the user works on it (decided 2026-12-18), so that the tests cover what the app is really used for. Refreshing it changes reference images, which are sent to the user before and after as usual; tests that depend on details of the plan may need updating.
- **Rendering:** WebGL through SwiftShader, Chromium's software renderer, both locally and in CI, as CI has no GPU and a GPU would draw slightly differently. Colour profile and text smoothing are fixed too.

## Making the images repeatable

- **Fixed settings:** the date and time (given with its offset, so the sun doesn't depend on the time zone), the box's size, a device pixel ratio of 1, layer visibility and the camera. The lighting panel's button is hidden.
- **Exposure:** manual, set per view, as automatic exposure adapts over time.
- **Waiting for the lighting:** realistic lighting is worked out a little each frame. The 3D canvas's `data-lighting` attribute becomes `finished` once the view has its plan and the sky light and room light shadows are done (`finished` in `createLighting`), and the harness waits for it. The tests pass `lightingWorkBudget` so that it is worked out in big steps; a realistic view still takes about 40 seconds in software, nearly all of it the sky light, and three or four times as long on CI's runners, so the harness waits up to seven minutes. A close view takes longer than a distant one, whatever is in it, and each of its frames can take tens of seconds there.
- **A still copy of the 3D view:** once the light is finished, the harness copies the 3D view's next frame to a 2D canvas, as soon as the view says it has drawn it (a `drawn` event on its canvas, as what is drawn is kept only until it is shown), removes the view, and screenshots the copy. The browser's screenshots of the live view wait for two frames the same, which took seconds locally and minutes on CI, as each realistic frame takes seconds in software. With the 3D view drawing only when something changes (`docs/as-built.md`), the suite went from 2 min 37 s to 2 min 1 s locally (two runs of each, alternated, 2026-12-19); the images were unchanged.
- **Fonts:** room labels use IBM Plex Sans, which the app doesn't bundle, so a machine without it draws another font. The harness loads a bundled copy (`@fontsource/ibm-plex-sans`) before drawing, as the 2D plan doesn't draw its labels again once a font arrives. It waits until the font can be loaded, as its styles may not be in the page yet for the first test. Bundling it for the app too would make labels look the same everywhere, but is a separate decision.
- **Tolerance:** colours must match exactly (pixelmatch's `threshold` 0), with up to 0.05% of pixels (128) allowed to differ. 3D views come out identical from run to run. Small text in the 2D plan is smoothed slightly differently depending on what was drawn before, which changed 33 pixels of one view. A colour tolerance was rejected because real changes can be slight: a fifth less sun changed colours by at most 11 levels out of 255, which pixelmatch's default tolerance let through, but over a third of the view.

## Views

Twelve so far:

- **2D plan:** each storey whole; a close view of the lounge with doors, windows and room labels; a selected wall with its handles.
- **3D, simple lighting:** the house from outside; the lounge from inside; framing where a partition meets an outside wall, with linings hidden.
- **3D, realistic lighting:** the house from outside by day; the lounge by day; the lounge at night with room lights; the office with linings hidden, showing framing; corrugated iron close up, in morning sun across the garage end, as simple lighting has no sun to show the corrugations.

The realistic views use the test plan clad in weatherboards (`cladTestPlan`), as walls are otherwise open between their studs. The first floor's outside walls aren't clad in it, as the lower attic room covers that whole level.

More are added as features are, for example cladding and trim close up. A view is worth adding when it shows something no other view does; each realistic one adds up to a minute.

## Changing what the views look like

- A change that is meant to alter the views updates the references (`pnpm test:visual -u`) in the same commit.
- Before committing, Claude sends the user the changed images, each before and after, and says which changes are intended. Changed images that the change shouldn't have touched are investigated, not accepted.
- GitHub shows changed images in a commit or pull request side by side, with swipe and onion-skin views.
- Updating Playwright can change the images through its Chromium; that update goes in a commit of its own with the new references.

## Matching CI

References are made locally under WSL. CI runs Ubuntu with the same Chromium, and its first run (2026-12-16) matched them. If CI's images come to differ, the references would instead be made in CI, by a manually run workflow that offers them as an artifact.

CI's machines are slower at software rendering: one after another, the tests took about 7 minutes there, against 2½ locally, delaying each deployment. So CI shares the test files among parallel jobs (`--shard`), which cost nothing as the repository is public; the deployment waits for them all. A new realistic view gets its own file, and the number of jobs (`shard` and `SHARDS` in `.github/workflows/ci.yml`) is raised to match. A self-hosted runner on a PC with a GPU would be faster still, but deployments would then wait for that PC, the references would have to be drawn on its GPU and driver, and GitHub advises against self-hosted runners for public repositories.

## Limits

- Reference images add to the repository each time they change; small sizes keep this modest.
- Only what the chosen views show is checked; the phone layout, dialogs and panels are not, though DOM screenshots could be added later.
- A change affecting only a few pixels, such as a shadow's offset at contact, can pass.
