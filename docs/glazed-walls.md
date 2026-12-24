# Glazed walls

Proposed 2026-12-22, for the user's approval, with its schema changes. Nothing here is built yet. Revised the same day at the user's request: the type is named for what the wall is, glazed, not for its material, which is a setting, as a very similar wall can be made of timber; and a part lists its `rows` or `columns` directly, in place of `split` and `parts`.

Asked for by the user once the conservatory's roof was built: its three outer walls are aluminium glazing frames, which the plan draws as timber-framed walls with plasterboard, weatherboards and one big awning window each. This adds a glazed wall type, alongside timber-framed, whose frame, of aluminium or timber, is a grid of panes, sashes and doors. It is meant for any glazed wall, not only this conservatory: sunrooms, glazed screens and shopfront-style walls.

## The user's conservatory, from photos (2026-12-22)

- **Each wall is one frame** of white aluminium, 92 mm deep, as wide as the timber walls. Its members (sill, head, jambs, mullions and transoms) look about 50 mm wide on the face. A corner post is two frames' jambs side by side, so it looks wider.
- **No visible base:** the frame runs down to the floor, its sill about 25 mm above the carpet. Floor coverings aren't modelled, so the frame starts at the floor.
- **The head:** on the front wall it is level, under the polycarbonate's low edge. On both side walls it is level under the lower roof's eaves soffit, from the kitchen wall back to the fascia line, then falls with the polycarbonate to the front. The top panes are cut to it, and where the slope meets the level stretch a pane has five sides.
- **Above the north side's frame,** outside, the house's weatherboards carry on up to the lower roof's verge soffit, as they do over the house's own wall in line with it.
- **conservatoryWestWall (the front):** three columns. The outer two each have a fixed pane at the bottom, a large awning sash above the transom and a small awning sash at the top. The middle one has two fixed panes side by side at the bottom and one large fixed pane above.
- **conservatoryNorthWall (on the line of the house's gable):** three columns. The two nearer the front have a fixed pane at the bottom, a large fixed pane, and a top pane cut to the head. The one by the kitchen wall has a fixed pane at the bottom, a large awning sash, a small awning sash and a fixed top pane.
- **conservatorySouthWall (onto the mini-verandah):** a sliding door of two glazed leaves, each with a rail across it about a third of the way up, and a fixed pane beside it with a transom at the same height. A row of top panes runs over both, with its mullions in different places.
- The large fixed panes have a strip along their tops that looks like a vent. It is left out.
- Under the soffit, the cornice runs along the frame's head, as on the kitchen wall (roofs.md, The cornice along a soffit).

## The design

### The wall

- **A new wall type, `glazed`.** Its `width` is the frame's depth through the wall, and its `colour` the frame's, as a timber wall's are its framing's. Its `material`, `aluminium` (the built-in) or `timber`, says what the frame is made of. For now it decides only the built-in sizes, as timber members are wider: aluminium 50 mm members in a frame 100 mm deep, timber 65 mm in a frame 100 mm deep, both white unless set, as timber frames are usually painted; both are drawn alike. Profiles that differ by material can come later. "Aluminium" is spelt as in the rest of the plan's settings and docs. It has no studs, blocking, lining or cladding, and no openings: what it holds is in its frame.
- **Its height:** it starts at the floor, as a timber wall does, and reaches up to the same top, cut down to a roof over it as walls are now (roofs.md, Walls meet the roof). Two things differ from a timber wall: it stops at the underside of an eaves soffit over it, and it isn't raised under a gable. So conservatoryNorthWall stops at the lower roof's soffit and then falls with the conservatory's roof. Above it, the lower roof's gable is closed as where no wall stands under a gable: its cladding is carried on to the verge soffit (`gableGaps`), which matches the photo.
- **Ends:** it stops against the walls it meets as timber framing does (`framingEnds`), so the side walls stop at the kitchen wall's framing face, and at a corner the wall that comes first runs through. Each frame has a jamb at each end, so a corner shows two jambs together, like the corner post in the photo.
- **Trim:** no skirting along it. A cornice runs along its head where a ceiling or an eaves soffit over the room meets it, on the frame's inner face.

### The frame

- **Members:** a sill, a head and a jamb at each end all round, and a member between each part, all `memberWidth` wide on the face (50 mm for aluminium, 65 mm for timber, unless set) and as deep as the wall.
- **Parts:** the space inside the frame is split into `rows` or `columns`, never both, and each of those parts can be split again, as frames are made: full-height mullions, then transoms within each column, or the reverse. Rows go from the bottom up, as heights are measured from the floor and a sloping head has no single top. Columns go from the wall's start, as an opening's items do.
- **Sizes:** a part's `size` is its clear size between the members either side, what a tape across the glass measures: a row's height or a column's width. Parts without a size share what is left equally, so a wall can be lengthened without re-entering every part, and the top row, cut to the head, needs none.
- **What fills a part:** glass glazed straight into the frame unless it holds an item. Items are the ones openings hold now, filling the part: a `Window` (awning or fixed, with a sash; a direct-glazed window is the same as plain glass), a `SlidingDoor` or a `StandardDoor`, with all their settings and defaults, so sashes, glazing bars and door glazing work as they do in openings.
- **The head cuts the parts:** parts are laid out on the frame's full height, and the head is cut to the wall's top. A part wholly above it is left out, and glass is cut to it. A window or door that the head would cut is drawn cut, and the wall's properties window warns about it, as real sashes and doors must fit under the head.
- The glass is 4 mm thick, centred in the frame's depth, as in direct-glazed windows.

### Drawing it

- **3D:** the members are boxes in the frame's colour; the glass, sashes and doors are built as they are in openings. The frame and its contents select the wall, and an item can be selected as an opening's can.
- **Realistic lighting:** daylight comes in through each part's glass as it does through windows (`roomMap.ts`, `surfaceLight.ts`).
- **2D:** drawn as a run of windows: the wall's outline, with a line along its middle for the glass, and each member across it.
- **Editing:** a Frame section in the wall's properties window (`FrameSection.tsx`, as built: see below), with a face-on diagram showing the whole frame and its head. A part is selected by clicking it; it can be split into rows or columns, given a size, or filled with a window or door. The wall's type can be changed in its properties window; changing it drops the settings the other type doesn't have, after asking.
- **Schedules:** windows and doors in frames are listed with the others.

### Not included

- **A base:** many conservatories stand on a low block or brick wall. It can be added later as a `base` with a height and material; the user's conservatory doesn't show one.
- **Other members:** a beam or a separate corner post, profiled members, glazing beads, drainage slots and the vents.
- **Sloping heads other than a roof's:** a frame's head follows only the wall's top.

## Schema changes

All optional, so existing plans are unchanged and `formatVersion` stays as it is.

In `$defs/wall`, `type` gains `glazed`, and three properties are added. A glazed wall may not have `studCentreSpacing`, `blockingRows` or `openings`, and a timber-framed wall may not have `material`, `memberWidth` or `frame` (an `if`/`then` on `type`).

```json
"type": {
  "enum": ["timberFramed", "glazed"],
  "description": "What the wall's core (its structure) is made of, which decides its other properties. Its width and colour are those of the core, without lining or cladding."
},
"material": {
  "enum": ["aluminium", "timber"],
  "description": "For a glazed wall, what its frame is made of, which decides the built-in sizes. Overrides defaults.wall.glazed.material."
},
"memberWidth": {
  "type": "number",
  "exclusiveMinimum": 0,
  "description": "For a glazed wall, the width of its frame's members on the face, in millimetres: the sill, head, jambs, mullions and transoms. Overrides defaults.wall.glazed.memberWidth."
},
"frame": {
  "$ref": "#/$defs/framePart",
  "description": "For a glazed wall, what its frame holds: the space inside the sill, head and jambs, from the floor to the wall's top. Plain glass unless split or filled."
}
```

A new `$defs/framePart`:

```json
"framePart": {
  "type": "object",
  "description": "A part of a glazed wall's frame: split into rows or columns of smaller parts with a member between each, filled with a window or door, or else glass glazed straight into the frame",
  "unevaluatedProperties": false,
  "properties": {
    "size": {
      "type": "number",
      "exclusiveMinimum": 0,
      "description": "Clear size in millimetres between the members either side, along the part it is in: a row's height or a column's width. Parts without one share what is left equally. Not used on the frame itself."
    },
    "rows": {
      "type": "array",
      "minItems": 2,
      "items": { "$ref": "#/$defs/framePart" },
      "description": "Splits the part into rows, from the bottom up"
    },
    "columns": {
      "type": "array",
      "minItems": 2,
      "items": { "$ref": "#/$defs/framePart" },
      "description": "Splits the part into columns, from the wall's start"
    },
    "item": {
      "description": "A window or door filling the part, as an opening holds them, without a position or size",
      "anyOf": [
        { "$ref": "#/$defs/frameWindow" },
        { "$ref": "#/$defs/frameSlidingDoor" },
        { "$ref": "#/$defs/frameStandardDoor" }
      ]
    }
  },
  "oneOf": [
    { "required": ["rows"], "not": { "anyOf": [{ "required": ["columns"] }, { "required": ["item"] }] } },
    { "required": ["columns"], "not": { "anyOf": [{ "required": ["rows"] }, { "required": ["item"] }] } },
    { "not": { "anyOf": [{ "required": ["rows"] }, { "required": ["columns"] }] } }
  ]
}
```

`frameWindow`, `frameSlidingDoor` and `frameStandardDoor` are the opening's `Window`, `SlidingDoor` and `StandardDoor` items without `x`, `y`, `width` and `height`. To share them, the items' properties move out of the opening's `contents` into `$defs` that both use; that doesn't change what is valid.

In `$defs/wallDefaults`, beside `timberFramed`:

```json
"glazed": {
  "type": "object",
  "unevaluatedProperties": false,
  "properties": {
    "material": { "enum": ["aluminium", "timber"], "description": "What the frame is made of", "default": "aluminium" },
    "width": { "type": "number", "exclusiveMinimum": 0, "description": "Depth of the frame through the wall in millimetres; 100 unless set" },
    "colour": { "$ref": "#/$defs/colourRef", "description": "Colour of the frame; white unless set" },
    "memberWidth": { "type": "number", "exclusiveMinimum": 0, "description": "Width of the frame's members on the face in millimetres; 50 for aluminium and 65 for timber unless set" }
  }
}
```

## The user's plan

Estimated from the photos (2026-12-22); the user will set their own measurements. The plan defaults get `wall.glazed: { "width": 92 }`, aluminium being the built-in material. The three walls change type, lose their windows, and get these frames. Heights: the rows below the top are 760 mm (bottom) and 1350 mm, under a head at 2435 mm by the kitchen wall. Each wall's face A is inside, so columns are listed as seen from inside, left to right.

conservatoryNorthWall, from the front to the kitchen wall:

```json
"frame": { "columns": [
  { "size": 830, "rows": [{ "size": 760 }, { "size": 1350 }, {}] },
  { "size": 830, "rows": [{ "size": 760 }, { "size": 1350 }, {}] },
  { "rows": [
    { "size": 760 },
    { "size": 860, "item": { "type": "Window", "windowType": "awning" } },
    { "size": 460, "item": { "type": "Window", "windowType": "awning" } },
    {}
  ] }
] }
```

conservatoryWestWall, the front, from south to north:

```json
"frame": { "columns": [
  { "size": 830, "rows": [
    { "size": 760 },
    { "size": 800, "item": { "type": "Window", "windowType": "awning" } },
    { "item": { "type": "Window", "windowType": "awning" } }
  ] },
  { "rows": [{ "size": 760, "columns": [{}, {}] }, {}] },
  { "size": 830, "rows": [
    { "size": 760 },
    { "size": 800, "item": { "type": "Window", "windowType": "awning" } },
    { "item": { "type": "Window", "windowType": "awning" } }
  ] }
] }
```

conservatorySouthWall, from the kitchen wall to the front:

```json
"frame": { "rows": [
  { "size": 2000, "columns": [
    { "size": 1700, "item": { "type": "SlidingDoor", "glazing": { "type": "glazed", "lites": { "rows": 2 } } } },
    { "rows": [{ "size": 640 }, {}] }
  ] },
  { "columns": [{ "size": 780 }, { "size": 900 }, {}] }
] }
```

The doors' rails are placed with `glazing.midRail` in place of the lites above, such as `{ "height": 725, "width": 50 }`.

## As built (2026-12-22)

Built as designed above, with these differences and details:

- **Door and sash colours:** in a frame, a door or sash without a colour of its own takes the frame's colour, before the defaults (`Opening.frameColour`), as the sliding door otherwise took the plan's green exterior door colour. Doors and windows in openings are unchanged.
- **Doors are glazed** in a frame unless the door itself is set to solid (`Opening.doorGlazed`), whatever the door defaults say, as those are for doors in other walls. A sliding door first came out as two solid white leaves, as doors are solid by default (reported by the user).
- **The frame is edited in the wall's properties window**, in a Frame section (`src/gui/FrameSection.tsx`, with its edits in `frameDraft.ts`), not in the opening editor, which is built around one opening's position, lining and trim. It draws the frame from the side where the wall's start is on the left, under the head the roofs give it. The selected part can be sized (blank shares what is left), split into 2 to 20 rows or columns, joined back into one, removed, or have a part added after it, and filled with glass, an awning or fixed window (with its lites) or a sliding or standard door (with its hinge side and swing). Doors also have their glass (glazed or solid), lites, stile and rail widths, a middle rail, and thickness. A part that shares what is left shows what it currently comes to, so that it can be entered elsewhere as a fixed size. It warns when sizes are more than there is room for, or when columns with sizes all round don't fill the width. Edits are held in the window's draft and saved with its other fields by its Apply or OK, as one undo step. The section shows as soon as Type is set to Glazed, using the draft's member width, beside the window's other fields, which keep their usual width, in a window widened to 820 px; on a phone the window takes the whole screen, as the opening editor does, rather than being a sheet over the plan, with the frame below the other fields, or beside them when the phone is held sideways. A single, scrolling column at a roof's width was tried first; the user preferred using the room there is (2026-12-23). The window is also kept from running off the bottom of the screen, so that its buttons can always be reached. It began as a dialog of its own, opened from the properties window; the user found moving between the two awkward (2026-12-23). Because a frame is more work to redo than other fields, closing the window, or opening another item in it, asks first when the frame has unapplied changes; other fields are discarded without asking, as before. The items' other settings, such as sash sizes, colours and glazing bars, are written in the plan's JSON or come from the defaults; editing them in the frame editor is still to do.
- **Properties window:** a Type choice (Timber-framed or Glazed); a glazed wall has Frame material, Frame depth and Member width fields in place of the framing width, stud centres and blocking rows, and the Frame section. The defaults dialog has a Glazed walls group: frame material, depth, colour and member width.
- **2D:** each glazed wall is drawn as the parts of its frame that are 1 m above the floor (`planCellOpenings`), as openings with their windows and doors, so the members between them are solid wall. The frame is laid out up to the level's framing height there, as the 2D plan doesn't work out the roofs.
- **Realistic lighting:** daylight comes in through the frame's glass without changes, as the light through windows is found from the glass in the 3D geometry (`bounce.ts`).
- **Linings, cladding and skirting** leave glazed walls out (`wallLiningPieces`, `wallCladdingPieces`, `trimRuns`).
- **Colours:** renaming a colour, and listing where one is used, include the windows and doors in frames.
- **Tests:** the test plan is the user's own and doesn't have glazed walls yet, so the visual tests don't show them; unit tests cover the layout, the top under soffits and gables, saving, the schema, the frame edits and changing a wall's type.
- **Still to do:** selecting a window or door in a frame in the 3D view or the 2D plan (the frame and its contents select the wall); the cornice along a frame's head; schedules; the defaults dialog's lists of items that override a setting, which don't yet include items in frames; building glazed walls in the test that builds the test plan through the UI (`src/uiBuild`), once the test plan has them.

## Order of work

1. **The wall type in 3D:** the schema, the model, the frame and its members, glass, sashes and doors in parts, the head cut to the roof and the soffit, the cornice on the head, and the gable closed above. With the three walls set up from these estimates, the conservatory looks right. Visual tests: the conservatory views change, and one from outside is added.
2. **Editing:** the type in the wall's properties window, and the frame in the opening editor.
3. **2D, daylight through the glass, and schedules.**

## Checks

- Unit tests: laying out parts from sizes, shared sizes and member widths; parts cut by a sloping head and a soffit; a wall stopping at a soffit and not raised under a gable; ends against another wall; the schema accepting the examples above and rejecting a part with both rows and columns, or rows or columns and an item.
- Renders of the conservatory inside and out, before and after.

## Rejected

- **Timber-framed walls with large openings:** they still have studs, lintels, linings and cladding, and openings can't have sloping tops.
- **Items placed freely in the frame, as in an opening**, with the gaps drawn as frame: about 50 numbers for each wall, gaps to keep at exactly the member width by hand, and every item to move when the wall changes length.
- **One grid of columns and rows across the whole wall:** the south wall's top panes don't line up with the door and pane below, and the north wall's kitchen column has an extra transom.
