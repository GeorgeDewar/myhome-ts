# Building the test plan through the UI (proposal)

**Status:** agreed on 2026-12-22. Adding, renaming and deleting levels are built. The test (`pnpm test:ui-build`) builds
the whole plan and passes. It takes about 2½ minutes. `UI_BUILD_SKIP=rooms,lights,openings,roofs,fences` leaves out steps while
working on it. Building it needed corrections to the plan: two walls that didn't quite meet (Master Bedroom, Lower
Attic), and the hallway's walls, now with a room for the under-stair storage (the stairs aren't a room yet). It isn't run in CI yet.

A browser test that starts from a new, blank plan and uses only the app's UI (menus, tools, clicks in the 2D plan, property windows and dialogs) to build the user's plan, `src/testData/McKeefry.json`. Then it checks that the result matches. If the plan uses something the UI can't do, the test fails, so we never rely on a feature that exists only in JSON.

## How it works

1. **Start like a user.** Open the app on its start screen with empty browser storage. Choose New plan… and keep the plan in this browser. The app starts with a House that has one level, Ground.
2. **Follow the plan file.** The test doesn't hard-code a list of steps. It reads McKeefry.json and works through it in the order a person would, doing each part with the UI. When the plan is refreshed from the user's copy, the test follows it without changes. A refresh only fails the test if it uses something new that the UI can't do yet.
3. **Check the result the way a user would get it.** Use File → Download a copy…, unzip the `.myhome` file, and compare its `plan.json` with McKeefry.json. Any difference is reported by its path, for example `buildings[0].levels[1].walls[12].end: expected [14806, 11898], got [14800, 11898]`. This also tests saving and downloading.

## The order of the steps

Roughly how someone would build the house:

1. **Location:** Layers panel → basemap alignment: type the latitude and longitude, then the bearing.
2. **Colours:** Edit → Colours…: add each colour with its name, ID, value and description.
3. **Materials:** Edit → Materials…, then New from photo with the picture of each one's texture in `src/testData/textures`, marked as a size that is known, and Plain chosen, as the picture is one repeat of any pattern already. Then its name, repeat size and description. Its ID comes from the name it is first given.
4. **Plan defaults:** Edit → Plan defaults…, page by page.
5. **Buildings and levels:** rename House and set its height above ground. Add the levels it needs. Add the Shed with Add → Building…. Set each building's defaults.
6. **For each level, ground floor first:**
   - **Walls:** Add → Wall, clicking each start and end in the 2D plan, roughly laid out (see Measuring). Then, in the wall's properties window, set its ID, Virtual or Attic, and the endpoints if the clicks missed. For a glazed wall, also its type, depth and what its frame holds, split from the whole frame down.
   - **Rooms:** Add → Room, clicking inside each space. Then set the room's name, Outdoors or Attic space, and its defaults. Set label text, size and rotation in the label's properties, and drag the label into place.
   - **Measurements:** Add → Measurement, clicking Measure for each one suggested, or dragging from wall to wall, and typing what was measured, which moves the walls to where they really are.
   - **Lights:** Add → Light, clicking in a room for one on the ceiling and beside a wall for one on its face, then its ID and exact place in its properties. They come after measuring, so that the walls are where they should be.
   - **Openings:** Add → Opening, clicking the wall where the opening's centre is. In the opening editor, set position, size, shape and lining, and add the windows, doors and posts with their settings.
   - **Level defaults.**
7. **Roofs:** Add → Roof, clicking the areas. In the roof's properties, set the name, pitch, overhang, eaves height and the edges table. Set the roof's defaults. Then the rooms bounded by roofs' edges, as attics, as in step 6.
8. **Fences:** Add → Fence, then the fence's properties.

### Clicking in the right place

A user zooms in, clicks roughly where things go, and types exact positions where needed. The test does the same.

- It reads the view's scale and offset from the status bar, and from them works out where to click, to a whole pixel as with a real mouse.
- It puts each wall and fence right before drawing the next: it presses Enter to open the properties window, and types the ID and any end that isn't exact. The next ones then snap to where that one really is. Drawing them all first would leave nothing exact to snap to, so every end would have to be typed.
- Where a wall starts at the last one's end, it carries on from there as the tool does; otherwise it presses Escape first to start elsewhere.
- It reports how many ends it typed at the top of the timings file: 87 of 158 on 2026-12-24. Those are the ends that don't meet a wall already drawn, or that snap to something else nearby. The plan is measured to the millimetre, and a pixel covers 5mm even zoomed right in.

## Measuring

Added on 2026-12-31. The House's floors are captured as a real house is: laid out roughly, then measured (`src/uiBuild/measuring.ts`).

- **Laid out roughly:** each line of walls goes to the nearest 100 mm, so that walls that meet still do. The start corner is put where it should be, as measuring takes it as correct, and so are lines with only virtual walls along them, which there is nothing to measure to.
- **What is measured:** what the app itself suggests, until it says the measurements are good enough: 30 on Downstairs and 25 on Upstairs, including one on each floor that it doesn't suggest, across a room between walls not measured between yet. The list isn't kept in a file. It is worked out when the test starts, by taking the measurements on a copy of the rough plan, so that it follows the plan when that is refreshed.
- **What each one reads:** its distance in the finished plan, plus an error of 1, −2, 0, 2 and −1 mm in turn, within a laser's tolerance of 3 mm.
- **In the app:** the test clicks Measure on the progress card for each suggestion, as a person would, and drags across the plan for its own. It checks that the panel names the walls expected and shows the distance expected in the plan, then types what was measured and saves it with what the panel chose to move.
- **At the end,** every line of walls must be measured, and the plan must agree with every measurement to within its tolerance. The errors add up along chains of measurements, to 5 mm at most now.
- **A drag that starts on the arrow of the measurement just taken** is taken as moving that one, so the test starts its own drags well away from it. The app was left as it is (2026-12-31): Measure isn't affected, and zooming in or dragging from the other end avoids it.
- **Not measured:** the shed, which is out of square, is drawn exactly as before. Openings are typed, as measuring to them isn't built.

## What it compares, and what it allows

- **Most things must match exactly:** IDs, coordinates of fences, sizes, settings and defaults. Lists must also be in the same order: walls, rooms, openings, roofs and fences are created in the plan's order, so they come out in it. Rooms are compared in order of ID, as those bounded by roofs' edges are added after the roofs.
- **A room may start its list of walls at a different wall,** or go round the other way, because the Room tool chooses where to start. The test treats these as the same room.
- **Ends of walls:** may be up to 6mm out across or down the plan, as measurements with error in them place them. The measurements themselves, and the corner each floor is measured from, are left out of the comparison, as the test takes its own rather than the ones in the plan.
- **Materials:** the photo steps make each texture again from its picture, so its file has another name, and its plain colour may be up to 8 out of 255 in red, green or blue.
- **Room label positions:** may be up to 20mm out, as a dragged label can't land on the exact millimetre.

## Gaps, and how to fill them

I went through every setting the plan uses (2026-12-22). The defaults dialog, the opening editor and the property windows cover nearly all of them. Two things are missing, and both are about levels.

### 1. Add a level

The House needs Floor 1 and the empty Floor 2. A new plan, and Add → Building…, give a building only its first level, and nothing adds another.

- **Proposed: Add → Level…,** next to Building… in the Add menu. It adds a level above the top level of the active building and opens a small dialog like Add building's. The dialog asks only for the level's name, filled in as "Level 1", "Level 2" and so on. The new level becomes the active one.
- It starts empty. Its height comes from the level below, as it does now.
- **Model:** `PlanEditor.addLevel(building, name)` takes the next number up. It is one change, so it is one undo step, and the history names it, for example "Add level Floor 1".
- `schema.json` doesn't change, as plans can already have any number of levels.
- **Not included:** adding a level below the ground floor, as a basement would need numbers below 0. Also not included: copying the outside walls up from the level below, which would save a lot of drawing but is a feature of its own. Both could come later.

### 2. Rename a level

The plan's ground floor is called "Floor 0", but a new plan's is "Ground". Levels can be selected, but they are the only item that has no properties window.

- **Proposed: a properties window for levels,** opened the same ways as other items' windows: Edit → Edit, Enter, double-clicking the level in the hierarchy, or the level's context menu. It holds the level's name.
- A name must not be blank, and must be different from the names of the building's other levels.
- **Model:** `PlanEditor.updateLevel(level, { name })`.

### 3. Delete a level

With levels added through the UI, a level added by mistake can be undone but not deleted later. Delete removes the top level of a building, when it has nothing on it and the building has other levels (agreed 2026-12-22). Elsewhere, Delete is greyed out in the level's context menu, with the reason as its tooltip.

### Not gaps

- **Location:** typed into the basemap alignment while the plan is still empty. The point you type is then the plan's origin, so the latitude, longitude and bearing come out as typed, give or take rounding in the last few digits. The test compares them to within a billionth of a degree, about 0.1mm. The LINZ map is expected to load, using the key the app makes for itself.
- **Room label positions:** dragged into place, and counted as matching within 20mm, as you agreed.

### More gaps

Building the test may turn up more: things that look possible in the UI but don't work out in practice, such as the Room tool not offering a space the plan has a room for. For each one, I'll suggest a fix and check it with you before building it. While they're open, they go in `docs/todo.md`.

### Order of work

1. Add a level, then rename a level, each with unit tests. Check them in the app on the dev server, and send you pictures.
2. Then the test itself, as described above.

## Where it runs

- **Runner:** Vitest's browser mode with Playwright's Chromium, the same as the visual tests, so there is still only one test runner. It mounts the whole app, not single views.
- **Pointer input:** clicks and drags in the plan use Playwright's real mouse, through a Vitest browser command.
- **Speed:** only the 2D view is needed, so it doesn't wait for WebGL rendering. I expect a few minutes for around 70 walls, 60 openings and 30 rooms, mostly in dialogs. I'll measure it.
- **Command:** `pnpm test:ui-build`, left out of `pnpm test` like the visual tests, with a CI job of its own.
- **If mounting the app inside Vitest gets in the way** (for example the start screen or the plan's address in the page URL), drive the built app with Playwright directly instead. This would be a second kind of browser test.

## Speed

Measured on 2026-12-22, two runs each, on the WSL PC (`/tmp/myhome-ui-build-timings.txt` lists each step's time, and how
much of it the page spent in long tasks):

- **At first, 350s.** Rooms took 152s and openings 119s, the page busy for most of it. A profile of the ground floor's
  rooms put 48s of 75s in drawing the LINZ basemap: the 2D plan copies the map's WebGL canvas into its own on every
  redraw, clipped to the rooms, and headless Chromium draws WebGL in software, so reading it back is slow. The app was
  also built with React's development version, as Vitest sets `NODE_ENV` to `test`.
- **Basemap off after aligning, production build: 134–137s.** The test unticks Show basemap once the plan is aligned,
  as the map is only for lining the plan up. Rooms dropped to 33s.
- **Fewer round trips to the page: 122–123s.** The view (scale, offset and the canvas's place) is read in one call
  before each click in the plan, and the opening editor's fields and sections in one call before setting them.

- **With measurements (2026-12-31):** 57 of them add about 11s, 0.2s each.

- **With materials, glazed walls and lights (2026-12-31):** 145s in one run. Plan settings, with three materials to make, take 8s, and 21 lights 7s.

What's left without measurements (122s): walls 29s, half of it the page busy; rooms 29s and openings 50s, the page busy for under 5s of each.
The rest is Playwright's own overhead of about 0.1–0.25s an action, as it waits for each element to be visible and
stable before acting. An opening takes about 0.9s: choosing the tool and clicking 0.23s, opening the editor 0.26s,
and adding and setting each item 0.25s.
