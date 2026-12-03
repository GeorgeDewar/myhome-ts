# To do

Planned and possible work, with the decisions already made about it. See as-built.md for what exists now and project-brief.md for longer-term goals. Remove items as they are built.

"Agreed" means the user has accepted the design. "Proposed" means it has been suggested but not decided.

## General

- Review design language, e.g. adopt consistent sensible buttons

## Mobile

The desktop layout and mouse behaviour stay as they are; this is one responsive app, not a separate mobile one.

### Stages 1 and 2: gestures and phone layout (agreed, in progress 2026-12-03)

Gestures:

- **2D:** one finger pans or drags a handle of the selected item; two fingers pan and zoom around their midpoint. A second finger cancels any drag in progress, so a pinch can't move a wall.
- **3D, modelled on Minecraft's touch controls:** a fixed, translucent joystick at bottom left moves the camera, level whatever the pitch, with a curve so that small movements are slow and full deflection matches the keyboard's 6 m/s. Dragging anywhere else looks around, at the same time as the joystick. Up and down buttons at bottom right. Pinch moves forward and back along the view. Always flying: no gravity, jumping or collisions, and no crosshair (tapping objects is how they are selected). The controls appear after the first touch and hide when a mouse is used.
- **Both:** tap selects, double-tap edits, long-press (timed by the app, as browsers differ) opens the context menu.
- Larger hit areas for handles, for touch only.

Layout, under about 700px wide or on short landscape screens:

- One ☰ menu holding File, Edit, Add and View; a compact building and floor picker; a 2D/3D switch.
- The plan at full width, with the side panels in a drawer that is closed by default.
- No status bar; height from `100dvh`.

### Stages 3 and 4 (proposed; to be shaped by trying 1 and 2 on a phone)

- **Dialogs:** opening editor, Defaults and Colours full-screen with a fixed header and footer, Colours as a list leading to a detail page; diagrams stay at the top while settings scroll, and focusing a field highlights its part (there is no hover); property windows as bottom sheets, so that the selected item stays visible; inputs at 16px, as iOS zooms in on smaller ones, and touch targets of 44px.
- **Selection bar:** the item's name, Edit, Delete and More, with Next for overlapping items (instead of Alt) and a Select several toggle with Merge (instead of Ctrl-click).
- **Drawing bar:** Undo point and Done (instead of Escape); dragging places a point, with a magnifier beside the finger.
- **Move options:** Snap and Detach toggles (instead of Ctrl and Alt) and nudge arrows.
- **Place camera:** an action instead of the right-drag.

## Saving and undo

- **Local drafts (proposed):** plan edits are kept only in memory until downloaded, and phones often discard background tabs. Save drafts in the browser automatically before relying on editing on a phone.
- **Undo:** there is none. Escape during a drag is the only way back.

## Trim

Trim means the finishing pieces that cover the joints where surfaces meet. The lining and the sill are not trim: the lining is modelled separately and the sill belongs to the window frame.

- **Elements:** interior: architrave (around an opening), skirting, and cornice (or scotia); exterior: facing (around an opening) and corner box. Dado and picture rails, and scribers, may come later. Fascia and barge boards belong to the roof, but would take the exterior trim colour when the roof doesn't set one. Spouting and downpipes are not trim.
- **Settings (agreed):** keep `interiorTrim.colour` and `exteriorTrim.colour` as shared defaults, with the elements nested under them (`architrave`, `skirting` and `cornice`; `facing` and `cornerBox`), each with its own optional colour and its own dimensions. Only colour is shared between elements. Entirely separate settings per element were rejected, as the elements usually go together.
- **Order of lookup (proposed along with the above):** as for linings, within one scope the element's own value and then the general value, before the next scope up. So a room's interior trim colour beats the plan's skirting colour.
- **Defaults editor (proposed):** a Trim section laid out like Lining, with a group for all interior trim and one for each element.
- **Profiles (proposed):** skirtings, cornices and so on need a general profile: a cross-section that is either a built-in shape (square, chamfer, round-over, cove, ogee) or a list of points. Today's bevels are its chamfer case and could move to it later; they don't suit trim as they are. The sash's extruding and mitring already works for any cross-section.
- **First step (proposed):** architraves and facings, as each opening's trim per face. The trim colours are resolved now but nothing draws them.

## Window frames and posts

- **Window frames:** not modelled. The frame includes its sill and sub-sill, such as the green sill of the test plan's house, so a sill colour belongs there. It was removed from trim for this reason.
- **Posts:** once frames exist, a frame colour could sit between a post's own colour and the lining colour. A rebate or stop on the post for the sash to close into is a later refinement. A post's depth and setback are deliberately independent of the sash.

## Opening editor and defaults

- **Move to defaults… (proposed):** on an overridden value, choose a scope to copy it to and remove it from the selected items.
- Editing an opening's lining and trim, and the colours of individual doors, sashes and glazing bars, in the opening editor. The defaults editor covers these only as defaults.
- Doors in the section.

## Drawing

- Draw wall face, ceiling and roof colours in 3D; they are resolved but not used.
- Linings in the 2D plan.

## Buildings and levels

- Delete a building; add levels to a building.
- A base height for a building, e.g. a shed on lower ground.

## 3D navigation

- **Orbit around a point (proposed):** a second kind of drag for looking at the outside of the house or one window, alongside the present look and move controls.
- **Several cameras:** planned by the user; there is one for now.

## Considered and left out

Don't add these without a new request.

- Typing an exact value while dragging a wall ("at least for now").
- A Move… dialog for buildings.
- Dimming the inactive buildings.
- Other ways to add a building than the Add menu.
- Diagonal mitre lines on sashes in diagrams: they can't be seen on real windows.
- - and − buttons on lites, and up and down arrows on number boxes.
