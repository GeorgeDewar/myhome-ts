# To do

Planned and possible work, with the decisions already made about it. See as-built.md for what exists now and project-brief.md for longer-term goals. Remove items as they are built.

"Agreed" means the user has accepted the design. "Proposed" means it has been suggested but not decided.

## Room and roof settings in plan files

Proposed (2026-12-22). Rooms and roofs now edit their own settings in their properties windows (see Item settings and defaults in as-built.md), but plan files still store them as `defaults`, which nothing inherits from. Move them up into the room or roof: a room's `interiorWall`, `exteriorWall`, `ceiling`, `floor`, `interiorTrim`, `light` and `defaultLighting`, and a roof's `colour`, `roofing`, `fascia`, `soffit` and `gutter` (now under `defaults.roof`), with an upgrade that moves them and a format version bump. Resolution is unchanged: the models keep them in the shape of a scope of defaults. Needs the user's approval of the `schema.json` change.

## Measurements

Agreed; see measurements.md. Stage 1, recording measurements and placing walls to fit them, is built. Next, in order:

- **Progress:** what is confirmed and what isn't, a percentage for each level, the next measurement to take, defaults marked as measured, and lining up levels.
- **Measurements outdoors:** record them between buildings, to fences, and at an angle from points and corners. The plan can hold them already; see "Measurements in the plan" in measurements.md for the order to build in.
- **Height of measurements:** explore recording how far above the floor each measurement was taken, as walls lean and bow.
- **Several measurements of one distance:** explore allowing measurements between the same walls at different heights and positions, to show how uneven the walls are. In the user's Laundry, one distance varied from 2543 to 2557 mm along the wall, and was larger at lintel height.
- **Uneven walls:** explore how to store how uneven a wall is, which varies wall by wall. The user has decided that it won't be in the measurement itself. Cross-checks and the accuracy report are built without it.
- **Checking:** putting a wall back where a measurement says.
- **Heights of openings and ceilings,** and defaults marked as measured. Widths and positions of openings are built; see Openings in measurements.md.
- **Suggesting which opening to measure next** (possible).
- **Dragging a wall that a virtual wall nearly carries on** leaves the virtual wall behind, which can stop a roof being drawn. Measurements already move them together (`tiedWalls`).

## Schedules

The first phase is built: tables of rooms, doors, windows and walls in a floating window, exported as Excel workbooks or CSV files. See schedules.md for what comes next: choosing columns, grouping identical items, search, more schedules, stored marks and docking the window.

## Visual tests

Built; see visual-tests.md.

- **Bundling IBM Plex Sans for the app,** so that room labels look the same on every machine, as they do in the tests.

## UI build test

Built; see ui-build-test.md.

- **Faster:** it takes about 2½ minutes (see Speed in ui-build-test.md). Placing all of a level's openings with the tool before editing them would save choosing the tool each time.
- **Run it in CI.**
- **Fewer typed ends:** about half of the wall ends still have to be typed. Typing a length while drawing would help, but is waiting on measurements (see measurements.md), which run between wall faces.

## Mobile

The desktop layout and mouse behaviour stay as they are; this is one responsive app, not a separate mobile one.

### Stage 4 (proposed; to be shaped by trying the first three on a phone)

- **Selection bar:** the item's name, Edit, Delete and More, with Next for overlapping items (instead of Alt) and a Select several toggle with Merge (instead of Ctrl-click).
- **Drawing bar:** Undo point beside Done (which is built); dragging places a point, with a magnifier beside the finger.
- **Move options:** Snap and Detach toggles (instead of Ctrl and Alt), one for resizing an opening about its middle, and nudge arrows.

## Storage, history and sync

Agreed in outline; see plan-storage.md for the decisions, stages and open questions. Plans are kept in this browser, in a file on this computer or on GitHub, and saved as they change, with undo and redo.

- **This Device and Google Drive as places to keep plans:** agreed in storage-choices.md, to be built in stages; all but the last stage, Google Drive, are done.
- **Following the owner:** a tab or window that isn't syncing a plan follows the one that is, instead of showing GitHub's version as it was when opened (plan-storage.md, "Several windows").
- **Back to the previous plan:** opening another plan rewrites the address in place, so Back doesn't return to the plan before. Adding a history entry for each plan opened would need the app to open plans as Back and Forward move through them.

## Wall layers

A wall's width is its framing, with lining and cladding outside it; walls and linings have types (decided, see wall-layers.md).

- **Cladding:** weatherboards and corrugated iron are built (see cladding.md and as-built.md). Next: other types, such as fibre-cement sheets, each with its own section; trapezoidal metal profiles; fading out the corrugations' moiré in the distance; other weatherboard profiles; overrides for a single wall or stretch, with surfaces; and linings on the inside of gables.
- **Framing:** the wall framing is a proof of concept with fixed member sizes (45mm members, and lintels sized by a simple rule from the opening's width, in walls with an exterior face, rather than from span tables or the load above); stud centres and rows of blocking are already settings. Make the member sizes settings of the timber-framed wall type too. Also make lintels configurable: whether a wall carries load (now assumed from having an exterior face beside the opening) and the lintel's depth, by a rule for the wall type or set on an opening. And make top plates configurable, single or double: a double top plate is usual in US practice for load-bearing walls, with its upper plate lapping onto the walls it meets at corners and junctions, while in New Zealand a load-bearing wall's plate is sized for the load, sometimes as two plates. Walls stop against each other at junctions, with extra studs at corners and partitions that give linings something to fix to, but walls meeting at an angle overlap a little rather than being mitred.
- **Surfaces:** split wall faces by the rooms against them.
- **Paint:** on surfaces, with areas, replacing the wall face colours.

## Trim

Trim means the finishing pieces that cover the joints where surfaces meet. The lining and the sill are not trim: the lining is modelled separately and the sill belongs to the window frame.

- **Elements:** interior: architrave (around an opening), skirting, and cornice (or scotia); exterior: facing (around an opening) and corner box. Dado and picture rails, and scribers, may come later. Fascia and barge boards belong to the roof, but would take the exterior trim colour when the roof doesn't set one. Spouting and downpipes are not trim.
- **Settings (agreed):** keep `interiorTrim.colour` and `exteriorTrim.colour` as shared defaults, with the elements nested under them (`architrave`, `skirting` and `cornice`; `facing` and `cornerBox`), each with its own optional colour and its own dimensions. Only colour is shared between elements. Entirely separate settings per element were rejected, as the elements usually go together.
- **Order of lookup (done for skirting and cornices):** as for linings, within one scope the element's own value and then the general value, before the next scope up. So a room's interior trim colour beats the plan's skirting colour.
- **Skirting and cornices (done):** see as-built.md. A section's `type` is its shape, so far `none` or `bevelled`; more shapes (round-over, cove, ogee, or a list of points) can be added as types, with their values grouped under their names. Skirting always sits on the structural floor surface, with any floor covering hiding its foot. Architraves will stop skirting at an opening instead of its lining.
- **First step (proposed):** architraves and facings, as each opening's trim per face. The trim colours are resolved now but nothing draws them.

## Window frames and posts

- **Window frames:** not modelled. The frame includes its sill and sub-sill, such as the green sill of the test plan's house, so a sill colour belongs there. It was removed from trim for this reason.
- **Posts:** once frames exist, a frame colour could sit between a post's own colour and the lining colour. A rebate or stop on the post for the sash to close into is a later refinement. A post's depth and setback are deliberately independent of the sash.

## Opening editor and defaults

- **Move to defaults… (proposed):** on an overridden value, choose a scope to copy it to and remove it from the selected items.
- Doors in the section, including a glazed door's rails and glass.

## Doors

- **More than one middle rail, and solid panels (TODO):** a glazed door can have only one rail across it (`glazing.midRail`), added for the sliding doors of a conservatory (2026-12-24). It will need expanding for other common designs: several rails, and a solid panel below a rail. The likely shape is a list, `rails: [{ height, width }]`, replacing `midRail`, with an upgrade that rewrites plans that use it. Vertical divisions, nested splits and decorative shapes are left to custom door geometry, below.
- **Custom door geometry (later):** fully custom doors, such as an imported 3D model. A door with a model would use it in place of its leaf and ignore its `glazing`, so glazing needs no reshaping for this.

## Drawing

- Draw paint on unlined interior and unclad exterior faces, and ceiling colours in 3D; they are resolved but not used. Interior paint shows on wall linings and exterior paint on cladding.
- Linings in the 2D plan.

## Buildings and levels

- Delete a building. Levels can be added, renamed and deleted (2026-12-22); adding one below the ground floor, and copying the outside walls up from the level below, are not built.
- A base height for a building, e.g. a shed on lower ground.

## Roofs

See `docs/roofs.md`. Phase 1 (sloped and gable edges, profiled metal roofing, gable walls) is built.

- **Phase 2:** roof edges as walls on the level above, for attics, and gables with walls of their own, are built. Later: an attic's floor structure stopping at the walls below rather than the eaves, and a wall across the step between parallel edges out of line.
- **Check on site:** how far the north gable's upstairs framing (wall50, 45 × 45) is outside the wall below. As measured, it is 9 mm clear of it in plan.
- **Phase 3:** fascia, barge boards, soffits, flashings (ridges and hips too), gutters and walls bare below the roof are built. Later: flashings along verges, valley gutters and roll-top ridges. Next: downpipes, with how they're placed designed first. **Phase 4:** trusses and purlins are built, for roofs without valleys (`docs/roofs.md`, Phase 4). A soffit height can set the eaves height. Next: rafters and Fit to framing (stage 2), then trusses where roofs meet in a valley (stage 3), and raked ceilings, attic faces cut at the roof line. The user's house has trusses whose top chords carry on past the heel to form the eaves, with soffit joists fixed to their sides, and binders across the trusses; the lower roof's trusses stop against the upper storey's walls. **Phase 5:** dormers, Dutch gables, mansards, bullnose verandahs.
- **Walls in line of different depths:** a roof takes neighbouring edges in line as one only where their outside framing faces are within 10mm. So where a glazed wall carries on in line with a gable, as the conservatory's, and its frame is over 20mm deeper or shallower than the framing, the gable stops at the join and the roof slopes down over the glazed wall instead. Perhaps compare the walls' centre lines too.
- **Gable framing at the eaves:** the raked top plate of a gable wall that carries on past the eaves, as the test plan's conservatory's, runs out to the roof's edge, and its end shows in the fascia. It should stop at the soffit.
- **Corners left under a flush storey:** where a storey above is in line with a corner of the walls below, the lower roof is cut away straight out from each wall, but the square of eaves at the corner between the two cuts is left standing, with its fascia and gutter.
- **Flat roofs:** the schema allows only pitches above 0°. Either allow low pitches (1–3°, as real flat roofs fall), or add a flat roof kind: a level deck with a fall and a parapet or fascia height, which needs new schema properties.
- **Conservatory:** its roof is built (`docs/roofs.md`, The conservatory roof). Its glazed walls are built (`docs/glazed-walls.md`, As built), with what is still to do listed there; the user will set up their own measurements. The test plan has the user's conservatory roof, seen from outside in `3d-simple-outside` and from inside in `3d-realistic-conservatory-day`, with the lower roof's soffit carried in under its eave (`docs/roofs.md`, The soffit across rooms under an eave). Its cornice runs along the soffit (`docs/roofs.md`, The cornice along a soffit); the glazed walls must keep it on their frames' heads, where they have no lining.
- **Roof handles:** a visual test of them, once the visual tests can copy the canvas they are drawn on. Considered for later (2026-12-21): while a roof meets another, the eaves dot keeping it meeting by changing the pitch; the label staying up across the whole fascia ("30 mm up its fascia") and saying how far a roof misses by; a roof that keeps fitting under another (`fitsUnder`, a schema change) so it follows when the other's eaves change.
- **Polycarbonate:** faint rib lines down the slope in the sheet's texture; ridge caps, if a polycarbonate roof with a ridge is needed.
- Concrete tiles and glass roofing; a lean-to against a wall below no other roof's eaves; the Shed's roof once its shape is known.

## Floors and ceilings

See `docs/floors.md`.

- Beams, so joists can be carried other than by walls below, and the Unsupported joists check can count them. Joist ends are extended to the next wall below however far away it is (`extendJoists`), so a long extension, say over 1.2m, probably means a beam or a missing wall: once beams exist, the check could flag those in a softer colour than red, as "probably on a beam".
- Ceilings face down, away from the light, so they look dark grey; the lighting may need to light them from below too.
- **Plan creation test** (`pnpm test:ui-build`): it has no step for an opening's `floorCoveringBoundary`, which it will need once the test plan sets one.
- **Floor covering textures:** herringbone and parquet can't be laid from boards yet, only straight rows. A glare in the photo still shows in the boards. Next, AI to recognise a covering and suggest the area (floors.md). Other types, such as timber and tiles, and the strips between two hard floors may follow. Carpet edging (floors.md) has no settings, such as its colour.
- The user will correct their opening heights, which were measured from the finished floor.
- **Partial decking above 0 (later):** decking laid on part of a level's floor, owned by the level it is on, such as boards added to part of an attic that had none. It sits above that level's 0 and doesn't move anything else up, whereas the decking of a floor structure is below 0.
- Bearers, piles and a perimeter foundation wall for a timber ground floor; voids for stairwells.

## 3D navigation

- **Orbit around a point (proposed):** a second kind of drag for looking at the outside of the house or one window, alongside the present look and move controls.
- **Several cameras:** planned by the user; there is one for now.

## 3D performance

Measured and explained in performance.md; record each fix's effect there. Proposed, in order of effect:

- **One material per colour,** with selected meshes given their own copy while highlighted.
- **Merging each wall's pieces of one colour** into one mesh, still selecting the wall or opening.
- **Keeping the 3D view mounted** once opened, so switching back is quick.
- **Drawing only when something changes:** the camera, the plan or the selection.

## Lighting

Explained in lighting.md, with its known limits. Possible improvements, not yet agreed:

- **Lights, phase 2: fittings and beams** (planned, 2026-12-22). A type of fitting for each light, such as a downlight, a batten, an oyster, a pendant shade or an uplighter on a wall, each with the shape of its beam: a downlight's narrow cone, a shade that lets some light up and some down, and a wall light that washes its own wall. Phase 1 has lights shining over half of all directions, or all ways for a pendant, so a wall light doesn't light the wall it is on.
- **Lights, phase 3: 3D models of fittings,** replacing the stand-in shapes (`lightMarkers.ts`).
- **Lights, phase 4: switching,** so lights can be switched in groups, and shown on or off by switch rather than all at once.
- **Downlights leave the ceiling dark.** They shine only downwards, so the ceiling gets only the bounce light, which has no shadows and is the same at every height.
- **Closed doors** holding back bounce light.
- **Keeping the sky light** where a change to the plan doesn't affect it, rather than working it all out again.
- **Tidying the panel:** removing what is only for refining the lighting, once that is done: the parts of the light, the bounce strength, the adapting speed and the frame times.
- **The house's own time zone** for the date and time.

## Considered and left out

Don't add these without a new request.

- Typing an exact value while dragging a wall ("at least for now").
- A Move… dialog for buildings.
- Dimming the inactive buildings.
- Other ways to add a building than the Add menu.
- Diagonal mitre lines on sashes in diagrams: they can't be seen on real windows.
- - and − buttons on lites, and up and down arrows on number boxes.
