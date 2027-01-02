# Roofs

How roofs are described and drawn. Designed from 2026-12-17; Phase 1 was built on 2026-12-17. Decisions are recorded under Decided as they are made, and open questions under Open.

## Decided

- **Roofs are described by their footprint** (decided 2026-12-17): an outline, with a setting on each edge. A sloped edge has a pitch and an eaves overhang; a gable edge has a verge overhang. The roof's planes, ridges, hips and valleys are worked out from that, so one kind of object makes hip roofs (every edge sloped), gable roofs (two opposite edges gabled), skillions (one edge sloped) and L-shaped roofs with valleys. This is how Home Designer works, and it does roofs well. Rejected: drawing each roof plane and intersecting them, as Sweet Home 3D does, where getting a roof to look right is close to impossible, with gaps and overlaps easy to leave. Planes are the result, not the input; this replaces the note in floors.md that roofs would be separate planes, but they still belong to the building, as a roof often spans levels.
- **The outline references walls** (agreed 2026-12-17), as a room's does, virtual walls included, so moving a wall moves the roof, and a verandah's virtual walls give its roof outline. Add → Roof would work like the Room tool: click a space enclosed by walls to get a hip roof at the default pitch, then change edges to gables in the properties window.
- **Roofs are cut by the walls that rise through them** (agreed 2026-12-17): a roof is described over its whole outline and cut away where walls rise through it, flashed against them. The test plan's lower roof is one roof over the whole ground floor, which the upper storey cuts into, rather than several roofs fitted round it.
- **Eaves and verges are a roof setting** (agreed 2026-12-17): an overhang out from the wall under each edge, as in Home Designer, rather than the roof's edge being placed by walls at the fascia line. The roof's height comes from the wall it sits on, so its edge would otherwise have to be given twice; and a roof with no attic level, such as a single-storey house's, a verandah's or the Shed's, needs no extra walls.
- **A roof's edges act as walls on the level above** (agreed 2026-12-17, the user's idea), so that an attic is modelled from its roof and follows it when the eaves change, without its edge being given twice, and can still be divided into rooms. See Phase 2.
- **Rooms with holes** will be needed, for an attic under a skirt roof that goes all the way round the storey above. Not yet planned.

## Proposed

Not yet agreed:

- **Height:** a roof sits on a named level's wall plates (the top of its framing). Pitch is in degrees, as is usual in New Zealand and Australia; rise:run could also be shown.
- **Walls meet the roof:** a wall under one of a roof's edges has its top at the roof's underside: raised under a gable, raked along the side of a skillion, and cut down where the eaves are lower than the level's plates, as along the conservatory's front. Its framing, lining and cladding follow. A face against an attic space becomes exterior above the roof line and stays inside it below.
- **An edge against a wall** (set aside 2026-12-17, with the conservatory): a third kind of edge, beside sloped and gable, for a lean-to's high edge: the roof stops at that wall's near face, flashed, and the wall is left as it is. The rule that walls rising through a roof cut it covers walls inside the outline, such as the upper storey; an edge on the outline can't use it, as the wall under it would be taken to hold the roof up, and be cut down to it.
- **Roof height** may need setting at a lean-to's high edge rather than at its eaves, as the conservatory's is set by where it meets the house, just under the eaves.
- **Ceilings** stay flat, with a room option to follow the roof (raked) later.
- **Build-up,** as for walls: roofing (profiled metal first, sharing `src/model/profiledMetal.ts`; tiles and membranes later), purlins or battens, rafters or trusses. Fascia, barge boards, soffits and spouting belong to the roof. Roofing settings go in `defaults.roof`, beside its colour.
- **2D:** the outline with ridge, hip and valley lines, on its own layer.
- **Phases:** (1) hip, gable and skillion surfaces, gable walls, the 2D outline and corrugated roofing; (2) roof edge walls, for attics; (3) fascia, barge boards, soffits, flashings, walls bare below the roof (spouting later); (4) rafters or trusses, raked ceilings, attic faces exact; (5) dormers, Dutch gables, mansards, curved (bullnose) verandah roofs.

## Phase 1 (approved and built 2026-12-17)

Roofs with sloped and gable edges, roofed in the profiled metal sheet that wall cladding already uses. Nothing else: no structure, fascia, soffits, spouting, raked ceilings, lean-tos or tiles. As built; where building it changed the plan, the change and its reason are given.

### Data

Schema, approved 2026-12-18. Roofs are added to a building; plans without them don't change, so the format version stays as it is.

```json
"roofs": [
  {
    "id": "lowerRoof",
    "name": "Lower roof",
    "level": 0,
    "pitch": 20,
    "edges": [
      { "ref": "wall1" },
      { "ref": "wall5", "type": "gable" },
      { "ref": "wall9", "pitch": 25, "overhang": 450 }
    ]
  }
]
```

- **`id`** is unique within the building, for roof edge walls (Phase 2) to be named from. **`level`** is the number of the level whose walls the roof sits on. The `edges` reference that level's walls, in order round the outline, as a room's walls do; a wall can appear more than once.
- **An edge's `type`** is `sloped` (when not set) or `gable`. Its `overhang` is horizontal, out from the wall's outside face (the face of its cladding, where it has one): the eaves for a sloped edge, the verge for a gable. A sloped edge's `pitch` is in degrees, more than 0 and less than 90.
- **Defaults:** `defaults.roof` gains `pitch` (built in 25°), `eavesOverhang` (600 mm), `gableOverhang` (300 mm) and `roofing`, with a `type` of `none` or `profiledMetal`, and the sheet (`$defs/profiledMetalSheet`) and its `colour` (Grey) under `profiledMetal`, as for cladding; the roofing the built-in gives is `profiledMetal`, so a new roof shows. `roof.colour` stays the paint. A roof takes the scopes of its level, so plan, building and level can set them; a roof and its edges can set `pitch` and `overhang` for themselves, but not the roofing.

### Geometry

- **Height:** the plane of each sloped edge rises from its eaves, inwards at its pitch, from the height of the level above's floor (`Level.height`): as built, the ceiling joists sit on the plates and carry on out level to the fascia, and the rafters meet them there, so over the wall the roof is higher by the overhang times the tangent of the pitch, and a level soffit under the joists closes the eave (Phase 3). Changed while building, first from the top of the framing, as the level above's floor joists showed through the roof near the eaves, then (2026-12-18) from the walls' outside faces, as that ran the roof down below the joists through the overhang, unlike the house. The roofing lies on the planes. Rafters or trusses (Phase 4) will go under them, and may set this height themselves.
- **Planes, ridges, hips and valleys** are worked out on the outline of the walls' outside faces by our own weighted straight skeleton (`src/model/geom/roofSkeleton.ts`), in which a gable edge doesn't move in, started from the eaves and verges. It is tested with hip and gable roofs, a skillion, unequal pitches, L and T shapes, and the test plan's roofs.
- **Edges in line are one edge:** neighbouring edges along one line (within 10 mm, as walls drawn by hand can be a few millimetres out, the tolerance the Room tool uses) are one edge of the skeleton, with the type, pitch and overhang of the longest of them, as where a verandah's virtual wall carries on from a gable wall. Mixing types along one line would otherwise make a step that runs up the roof. Walls in line whose ends nearly meet join between their ends. Parallel walls further apart are joined by a step across them, a static line in the skeleton.
- **Cut by the storey above:** each plane is cut away inside the outside faces of the walls under the roofs of the building's higher levels, which leaves the lower roof as a skirt round the upper storey. Where an upper wall is in line with the walls below (within 50 mm of their outside faces, or outside them), as one in line with a gable wall below, the cut carries out past the overhang beside it, so no verge is left standing against it. A wall further in doesn't: changed 2026-12-18, as a 1300 mm eave in front of a storey set back 1.2 m was cut in a strip where the cut reached past the wall below. Polygon clipping is snapped to the micrometre, as floors are, as polygon-clipping has failed on the house's outlines before.
- **Gable walls** under a gable edge are raised to the roof along the wall's centreline: framing (studs at the wall's centres up to a raked top plate) and cladding, with the cladding made up to the peak and cut to the rake (the cut faces are left open). Not linings, as the attic side is unlined. Where the roof is cut, as under the storey above, the wall isn't raised.
- **Attic walls** covered by a roof aren't drawn in 3D (other than gables' own walls, since 2027-01-02; see Phase 2), as the roof and the raised gable walls stand in for them. They stay in 2D and still bound their rooms.

### Drawing and editing

- **3D:** each plane's roofing is a corrugated sheet, with its corrugations running down the slope: the plane is cut into strips at the wave's points and each strip raised by the wave there, so hips and valleys cut the corrugations cleanly. Its underside is flat. Paint, then the sheet's colour, as for cladding. Clicking a roof selects it. A Roofs layer hides roofs in 2D and 3D; gable walls stay raised. Realistic lighting takes roofs into account in its shadows and sky light without changes, as it works from the scene's meshes.
- **2D:** each roof's planes, outlined in dashes, so the outline, ridges, hips, valleys and cuts all show, on its own level and the levels above it, on the Roofs layer. Clicking near one of its lines selects it.
- **Add → Roof:** the roof tool shades every area the walls on the shown level enclose, rooms or not (`wallAreas`, from the Room tool's tracing). The first click picks every area of the group of joined walls clicked in, so the roof follows their outline; clicking an area inside it leaves it out, as a conservatory with a roof of its own, and clicking it again puts it back. The outline previews in red, and **Add roof** in the tool hint, or Enter, adds a roof over it with every edge sloped, named Roof 1, Roof 2 and so on. Picked areas must join up without holes. Changed while building from a single click on a group's outline, as the conservatory needed leaving out. **Change outline…** in a roof's properties window picks its areas again the same way; edges over walls it keeps keep their settings.
- **Properties:** a selected roof shows its name, pitch and overhang (blank to inherit), and a table of its edges, each with its type, pitch and overhang. Changed while building from selecting an edge by clicking near it in 2D, so there is one place to edit a roof and nothing new to aim at on a phone. The defaults dialog has a Roofs section with the roof settings. Roofs are listed under their level in the plan tree, and deleting a wall deletes the roofs over it, as it does rooms.

### Test plan and checks

- The House gets an upper hip roof on Floor 1 and a lower roof on Floor 0 with gables at both ends, at a guessed 20°, roofed in corrugated iron as a stand-in for its concrete tiles until tiles are built. The Shed waits until its roof's shape is known.
- Unit tests for the model, the skeleton and the cuts, the editor and the 2D tool; new visual tests of the roofs, and the existing references accepted where roofs change them.
- as-built.md and this document updated.

## Phase 2: roof edge walls (outlined 2026-12-17, built 2027-01-02)

- **Each of a roof's edges is a wall** to the levels above (`RoofEdgeWall`), worked out from the roof rather than saved, with an id made from the roof's and the wall's, such as `lowerRoof.wall30` (`roofEdgeIds`; `.2` and so on is added for a wall's later edges). Ids can't have a dot, so one never clashes with a wall's. Rooms reference them like any other wall, so an attic room, or several dividing the space, can be bounded by them and by ordinary walls, such as the storey above's outside walls. Rejected: naming the roof in a property of its own beside `ref` (the user chose the made-up id, 2027-01-02).
- **Where they stand** (`roofEdgeSides`): a sloped edge's wall stands on the roof's outline at the fascia line, so the attic includes the space under the eaves; a gable edge's stands over the middle of the gable wall, as the space under a verge is outside the gable. Edges in line are one side, as for the roof itself, and any of them stands along all of it. They aren't drawn in 3D, like virtual walls. In 2D the Roof edges layer, off by default, shows all of them, so that it can be seen where a room could be added, and the Virtual walls layer those that bound a room (the user's, 2027-01-02). Walls being drawn or dragged snap to those shown, so that they can be taken out to the eaves to enclose an attic. They can be selected but not moved or deleted, as they follow the roof. An edge's window says what it is and what places it, with Edit roof… to change that (the user's, 2027-01-02).
- **The attic follows its roof:** changing an overhang or moving a wall under the roof moves them, and the rooms with them (`Room.walls` places them each time it is read). Dragging one could later set its edge's overhang.
- **Loading:** rooms are read after roofs, so that their references resolve. A room that references an edge its roof no longer has is left out and reported, as one referencing an unknown wall is.
- **Picking and editing:** the Room tool and a room's Change outline… offer the spaces they enclose with the level's walls (`Level.roomBoundaries`), for the roofs on the level below; the Roof tool doesn't. Deleting a roof deletes the rooms its edges bound, as deleting a wall does. Changing a roof's outline is refused if it would take away an edge that bounds a room.
- **Gables' own walls** (`src/model/geom/gableWalls.ts`; the user's, 2027-01-02): the user's north gable is framed upstairs in 45 × 45, a little further out than the 90 × 45 wall below, so it stays a wall, `wall50`. An attic wall on the level above, parallel to a gable's wall and with its middle within 300 mm of it, is that gable's own wall: it is drawn, framed up to the roof and clad on its outside from the top of the framing below to the verge soffit, and the wall below stops at its top plate. Where it covers only part of the gable, the wall below still rises to the roof beside it. This is worked out, not set, so that deleting the upper wall can't leave a gable open; a gable left open on purpose would need a setting. Out of line with the wall below and over most of it, it also takes the place of the roof's edge in the Room tool, with the eaves' edges running out to it, as there would otherwise be a sliver between the two. Other attic walls still aren't drawn.
- **Verges** are still measured from the cladding of the wall below, so they reach less far past a gable's own wall that is further out.
- **The test plan's Lower Attic** uses edges in place of wall62, wall64, wall66 and wall67, and wall50, now from eaves to eaves and 45 mm deep, in place of wall65 too. wall50's inside face is where the user measured it, which puts its framing 9 mm clear of the framing below in plan: to be checked on site.
- **Not built:** an attic with a floor structure has it out to the eaves, rather than stopping at the outside faces of the walls below (the user's has none). Parallel edges out of line by more than 10 mm leave a step between their sides with no wall along it, so the Room tool can't find a space there.

## Phase 3: fascia, soffits and flashings (approved and built 2026-12-18)

As built; where building it changed the plan, the change and its reason are given. Closes the eaves and verges, which are open from below now, and finishes where roofs meet walls. Spouting and downpipes come later.

**Before trusses** (decided 2026-12-18): these finishes are placed from the roof's planes and a few settings, not from its framing, as walls' finishes are placed from the wall. So they don't wait for trusses (Phase 4). If trusses later change how high the roof sits, these move with the planes. The user's photos (2026-12-18) show how the house is built. The roofs are trusses whose top chords carry on past the heel to form the eaves. The fascia is fixed to the chord ends, and the soffit lining is fixed under soffit joists. Those joists run level from the wall and are fixed to the sides of the chord tails. So the soffit's height isn't set by the truss chords, which is why it's a setting here.

### What is drawn

- **Fascia:** a board along each sloped edge's eaves. It's plumb, with its outer face on the roof's outline and its top at the roof's plane there, under the roofing. Fascias meet at hips and valleys with mitres at the outline's corners. Where the roof is cut by a storey above, the fascia stops at the cut.
- **Barge board:** the same board along each gable edge's verge, following the rake up to the ridge, where the two barges meet. It is plumb, with its top at the roof's plane. At the eaves it runs down to the fascia, and stops where the barge meets a wall of the storey above, as on the test plan's lower roof. There a board across the verge, back to the wall, closes its end (2026-12-19).
- **Eaves soffit:** a level lining under each sloped edge's eaves. It runs from the outside face of the walls' framing, over the top of their cladding, out to the back of the fascia (changed 2026-12-19 from the cladding's outside face, as weatherboards are thinner at the top, which left a gap), and its underside is the soffit's lip above the fascia's bottom edge, so the fascia comes down past it and hides its edge. Its plan shape is the roof's outline, less the fascia, less the outline of the walls the roof sits on, with virtual walls included. So a verandah's roof has a soffit outside its posts' line. The soffit then carries on back across the outdoor rooms under the roof, such as verandahs, to their walls, as their ceiling, and the walls against them are clad up to it. Changed 2026-12-19 from leaving a verandah's ceiling to the room, as outdoor rooms have no ceiling and the user's verandahs are lined level with the soffit, back to the house. A verandah open to the roof could later be a setting on the room.
- **Verge soffit:** a raked lining under each verge. It runs from the gable wall's cladding out to the back of the barge, parallel to the roof, with its underside the same lip above the barge's bottom edge. It reaches along the verge from corner to corner of the outline, so at a corner where eaves meet a verge it rises from the eaves soffit's height, and a soffit end, a thin upright piece along the gable wall's line carried out to the fascia, closes the step between the two. Where the gable is clad, its cladding closes the step instead, carried on in line out to the fascia, and over a verandah's virtual wall in line with the gable, as on the user's house (2026-12-19, from a photo). Changed while building from keeping the corner square level, as the verge soffit would then have hung below the barge further up.
- **Cladding meets the soffit:** a wall under the eaves is clad up to the soffit's underside. That can be above the top of its framing, filling the gap, or below it. So is any other face for as far as it is under the roof, as at a verandah's corners. A gable wall is clad up to the verge soffit, cut along its rake, but not below the eaves soffit, rather than up to the roof. Only the face outside the roof's walls is fitted.
- **Flashing:** an L of thin sheet along every line where a roof meets a wall that rises through it, the lines of the roof's cuts. That is an apron along the top of a skirt roof, and a raking flashing where the roof slopes along a wall, as where a barge runs up to the storey above. One leg goes up the wall, and the other lies on the roofing, clear of its corrugations.
- **Walls below the roof are left bare:** a wall face that a roof rises against (the storey above's walls, inside the Lower Attic) is clad only above the roof. Its cladding stops a little above the roofing (35 mm, fixed for now, as NZ practice leaves), with the flashing's upstand behind it. The roof is looked for 10 mm out from the cladding's face, where it hasn't been cut away, so a wall of the storey above in line with a gable below, where the roof is cut away beside it, keeps its cladding. Below the roof the face is inside the roof space and has no cladding. Its lining is the attic room's, as now: none for the Lower Attic, but an attic used as a room could be lined. Above the roof the face takes the level's cladding, not the attic room's. Cladding on a face against an attic space is then always set by the level, so attic rooms no longer show a cladding setting.

### Settings

Schema changes, approved 2026-12-18. Each one adds optional properties, so existing plans don't change, and the format version stays as it is.

- **`defaults.roof.fascia`:** `depth` (built in 200 mm) and `thickness` (built in 25 mm), for the barge boards too, with a `colour` that falls back to `exteriorTrim.colour` within each scope, as a side of an opening's lining does to the lining's, as todo.md's trim notes planned, and then to white.
- **`defaults.roof.soffit`:** `type`, either `level` (built in) or `none`, which leaves the eaves open. `lip` (built in 20 mm, as on the user's house; 0 for a soffit flush with the fascia's bottom edge) is how far the fascia and barge boards come down below the soffit's underside. A `colour` falls back to `exteriorTrim.colour`, then white. The lining's thickness is fixed (6 mm) until there's a reason to set it.
- **Flashings** have no settings yet. They're 0.55 mm sheet, with a 100 mm upstand and a 150 mm cover, in the roofing's colour.
- As with `defaults.roof.roofing`, these are set by the plan, building and level scopes, not by a roof or an edge. The defaults dialog's Roofs section gets Fascia depth, Fascia thickness, Fascia colour, Soffit, Soffit lip and Soffit colour.

### Drawing and checks

- **3D:** fascias, barges, soffits and flashings belong to their roof. They are on the Roofs layer, clicking one selects the roof, and they're drawn whether or not the roof has roofing. Raised gable walls stay when roofs are hidden, as now, and so does the cladding change.
- **2D:** nothing new. The roof's outline already shows the fascia line.
- **Test plan:** the house's roofs get the built-in fascia and level soffits. Unit tests cover the boards and soffit outlines (a hip roof, gables, no soffit, the cut skirt roof), the flashings and the cladding's heights; the existing visual tests show the eaves, and their reference images changed where eaves show.

## Ridge and hip flashings (approved and built 2026-12-20)

As built; where building it changed the plan, the change and its reason are given. Closes the gap along ridges and hips. Each plane's sheet is raised square to its own slope, so where two planes fall away from each other their crests lean apart: by about 9 mm at a 16° ridge with 17 mm corrugate, while the troughs still meet. Valleys lean together instead, and have no gap.

### What is drawn

- **A folded cap** along every ridge and hip: a side on each plane, lying on the crests of the corrugations and meeting in a plain fold over the line (the user's choice, over a roll-top). It's in the roofing's colour and 0.55 mm thick, as the wall flashings are. Hips are included as they have the same gap, and because the two can't be told apart by name: the user's Shed has walls slightly out of square, so its ridge is worked out as a hip.
- **Cover:** 130 mm down the slope on each side, measured square to the line. The NZ Metal Roof and Wall Cladding Code of Practice (table 8.4D) gives 130 mm for a standard ridge and 200 mm for a wide one, for windier sites. It doesn't say in words that this is for each side; that is our reading.
- **Edges turned down** into the corrugations, closing the troughs. This stands for the soft edge the Code asks for on corrugate, dressed down over each crest and trough.
- **Where ridges and hips meet,** each plane's sides are joined into one shape, so they mitre without overlapping.
- **Ends:** at a verge, the cap stops at the barge board's outer face, with its end closed. At the eaves, a hip's cap carries on 5 mm past the ends of the roofing's crests, which lean out past the sheet's edge as they stand square to the slope; cut in line with the sheet (until 2026-12-21), the crests showed through its end. Against a wall that rises through the roof, it runs to the wall, over the wall flashing's cover, which is one of the Code's two ways to do it.
- **None** along valleys, the top edge of a skillion, or on a roof without roofing.

### Settings

None for now, as for wall flashings, so `schema.json` doesn't change. The cover could later be a setting, for windier sites.

### How it's built

- `roofRidgeFlashings` in `src/model/geom/roofFinishes.ts` gives a `ridgeFlashing` part for each plane, from `RoofGeometry.lines` and the planes either side of each. `roofFinishGeometry` draws them, as it does the other finishes. They're on the Roofs layer, and clicking one selects the roof.
- Where the planes' pitches differ, the steeper one's crests stand higher over the line. Every side of a roof's caps is drawn as high above its plane as the highest needs, so that they meet at the fold, a few millimetres clear of the crests on the shallower planes. Changed while building from moving the fold to where the raised planes meet, which would leave hips and ridges meeting at slightly different points.
- **Finishes shadow themselves:** `roofFinishGeometry` left some faces pointing into the board or sheet. Realistic light offsets shadows by the way a face points, so those faces were drawn in their own shadow, and a cap drawn that way was nearly black. They now all face outwards, which also lightened fascias, barge boards and the wall flashings' covers wherever they were wrongly dark.
- **Wall flashings' upstands still look nearly black** in realistic light where the wall is in shade. They show in the 35 mm slot below the cladding, and the sky's light is worked out on a 200 mm grid, too coarse for it. In simple light, or in sun, they're the roofing's colour. Left as it is.

### Checks

- Unit tests: a gable's ridge, a hip roof (ridge and hips joined, none overlapping), unequal pitches, a ridge cut by a storey above, and none along valleys or without roofing; and that finishes' faces point outwards.
- The visual tests' references changed where caps, fascias or barge boards show.

### Left for later

- A roll-top ridge, the Code's usual shape: a rounded bead along the fold.
- Flashings along verges, over the barge boards; valley gutters; ridge tiles, with concrete tiles.

## Gutters (approved and built 2026-12-20)

As built; additions made while building are noted. Gutters (spouting, in New Zealand) along the eaves, hung on the fascia. The user's own gutter, from a photo (2026-12-20), has an ogee front: a flat bottom, a small step, then a front that curves up and out. It's about the same white as the fascia, which shows below it, and hardly any of its brackets show.

### What is drawn

- **Where:** along every sloped edge, the same lines the fascia takes. None along verges. Gutters mitre where eaves meet at a corner, inside or outside. They're closed by a flat stop end in line with the barge board's outer face, and where a storey above cuts the roof away.
- **Profiles:** ogee, quarter round and box. Each is a thin open channel, 125 mm wide and 90 mm high unless set, with a small return along its front rim.
- **Position:** its back against the fascia and its rim 5 mm below the fascia's top, as the NZ Metal Roof and Wall Cladding Code of Practice describes for houses. With the built-in 200 mm fascia, about 105 mm of it shows below the gutter.
- **The roofing carries on 50 mm past the fascia**, so that it drains into the gutter. Now it stops at the fascia's face. Past a hip or valley, the two planes' roofing meets where the planes themselves do, so it joins between different pitches too. The hips' caps carry on with it. In a gutter less than 100 mm wide, it carries on half the width. Only where there is a gutter; without one the roof's edge doesn't change. BRANZ shows 50 mm for internal gutters; no figure was found for eaves gutters.
- **Level:** the Code asks for a fall of at least 2 mm in each metre, about 30 mm along the house's longest eaves, if it all fell one way. It isn't drawn.
- **No brackets,** as they're mostly hidden.

### Settings

`defaults.roof.gutter`, set by the plan, building and level scopes as the fascia is, so a shed can differ from its house (schema approved 2026-12-20):

- **`type`:** `none`, `ogee`, `quarterRound` or `box`. Built in: `ogee`, so roofs get gutters as they get fascias and soffits.
- **`width`** (built in 125 mm) and **`height`** (built in 90 mm).
- **`colour`**, which falls back within each scope to `exteriorTrim.colour`, then white, as the fascia's does.

They're in the defaults dialog's Roofs section, under a Gutters heading. The properties are optional, so the format version stays as it is. An edge can't have its own setting until something needs it.

The user's Shed has a 1 mm fascia and no soffit, so it would want `none`, set on that building. Until then it has ogee gutters, in the test plan too.

### How it's built

- The profile is a closed section, so that its faces point outwards and realistic light works on it. `roofGutters` in `src/model/geom/roofGutters.ts` works out where it runs along the eaves, with the mitres from the outline moved out, as the boards' are from the outline moved in, and `roofGuttersGeometry` in `src/graphics3d/roofMeshes.ts` sweeps it. `roofingPieces` in `src/model/geom/roofFinishes.ts` gives the planes' pieces with the strips into the gutters, for the roofing and the hips' caps; the planes themselves still stop at the eaves.
- Gutters are on the Roofs layer, and clicking one selects its roof. Nothing new in 2D, where the outline stays the fascia's line.

### Next

Downpipes, designed separately, as each needs a place: which eaves, how far along, and how it gets back to the wall under a soffit.

Later: half-round gutters, whose outside brackets are part of their look; gutters on single edges; valley gutters.

## The conservatory roof (approved and built 2026-12-21)

Approved with its schema changes on 2026-12-21, and built as described here, with the changes noted. The user's conservatory, from photos (2026-12-21): a lean-to of twin-wall polycarbonate on white aluminium bars, at a very low pitch. It starts just under the lower roof's gutter and falls to a small gutter on an aluminium beam along its front, with no overhang at its sides. Inside, the lower roof's level eaves soffit carries on back to the kitchen wall (dsWestExtWall3), and past the lower roof's fascia the room is open to the polycarbonate. The kitchen wall inside it is lined, as an interior wall (corrected by the user on 2026-12-22; first taken from the photos as weatherboarded). Its walls are aluminium glazing frames on a low block base; they come later (see Left for later), and nothing here waits for them.

Before this it was drawn as a weatherboard box with a plasterboard ceiling at the house's ceiling height, with the lower roof's eaves running across its inner part, and no roof of its own. The walls are named here as the user renamed them on 2026-12-21: conservatoryWestWall (the front), conservatoryNorthWall, conservatorySouthWall, and dsWestExtWall3 (the kitchen wall).

### How the roof is described

An ordinary roof, over the conservatory's own walls: conservatoryWestWall (the front) sloped, and conservatorySouthWall, conservatoryNorthWall and dsWestExtWall3 gables with no overhang, which makes a skillion. It sits on Floor 0, as the lower roof does. Three things are new.

- **Eaves height:** a roof can set the height of its eaves, above its level's floor, in place of the level above's floor. It is the height of the roof's plane at the eaves line, the top of the fascia under the roofing, as the built-in height is now. The conservatory's front is well below Floor 0's plates. The pitch then comes from where the roof meets the lower roof, so the user's measurements give both. Rejected: a height at the roof's high edge (suggested 2026-12-17), as only a skillion has one, while every sloped roof has eaves.
- **Cut under another roof:** a roof is cut away under the outline of another roof of the building that it would run into: where, at the other roof's eaves line, it is between the bottom and the top of that roof's fascia. (As proposed it was only "higher than the bottom"; a roof above the other's fascia, as an upper roof over a lower one's eaves, must not be cut, and an existing test caught it.) Heights on different levels are compared by adding the heights of the levels between. The conservatory's roof is then described over its whole room, back to dsWestExtWall3, and stops at the face of the lower roof's fascia, under its gutter, and follows if the lower roof's eaves change. The lower roof isn't cut by the upper roof's eaves this way, as it passes well below their fascia, on to the upper storey's walls. Nothing is drawn along the cut: no flashing, no barge end. Its barge boards stop at it. Rejected: a virtual wall placed by hand on the fascia line, as it wouldn't follow the eaves, and would split the side walls.
- **The roof's own settings:** roofing, fascia, soffit and gutter are set by plan, building and level, so now the conservatory's roof would get the lower roof's tiles, fascia and soffit. A roof gets a scope of defaults of its own, nearest of all, as a room has. It holds only roof settings, without pitch and overhangs, which the roof already sets for itself. The roof's properties window gets **Defaults…**, which opens the defaults dialog on the roof, showing the Roofs section only, as a room shows only what a room can set.

### Walls meet the roof

This is the rule the earlier Proposed notes describe, built only as far as the conservatory needs. A wall of the roof's level under a roof, other than a virtual or attic wall, stops at the roof's underside wherever that is lower than the wall's top. Under a gable it is still raised to the roof, as now. So the conservatory's front wall is cut down to the low eaves, and its side walls are raked down with the roof from the lower roof's fascia to the front. On an ordinary roof nothing changes, as the roof is above the plates at every wall.

- **Where:** along the wall's centreline, as a gable is raised, under the parts of the roof that aren't cut away. Where two roofs cover a wall one after the other, as conservatoryNorthWall is under the lower roof's gable and then the conservatory's roof, each gives the wall's top for its own stretch. So conservatoryNorthWall is raised to the lower roof's rake back from its eaves, and steps down there to the conservatory's roof.
- **The roof's underside** is its plane, less the depth of the bars under polycarbonate. Rafters and purlins (Phase 4) would later go under it too.
- **Framing** is built as now, then cut along the top, with a top plate along the cut, raked where it slopes, as on a gable. Cladding and linings are cut along the same line. As built, the roof's profile is followed 150 mm past the wall's ends (`LOWERED_PAST_METRES`), for framing and cladding that reach round corners, and a wall whose top is higher than its plates nowhere is left alone.
- **Openings** are left as they are. One that reaches above the cut is drawn through it: windows in the conservatory's timber walls may need lowering until the glazed walls replace them.

### Polycarbonate roofing

A new roofing type, `polycarbonate`, beside `none` and `profiledMetal`:

- **The sheet:** a flat twin-wall sheet on the plane, 10 mm thick unless set, translucent and slightly milky, white unless set. It isn't painted with the roof's colour. Like window glass it lets light through: it casts no shadow, and the room under it gets the sky's light. As built, it is unlit and as bright as the daylight shining through it (`lighting.md`, Translucent sheets), as a lit surface looked dark grey from under it, lit only by the room. The faint rib lines weren't drawn; they can come with a texture later.
- **Bars:** aluminium glazing bars down the slope under the sheet, spaced evenly across each plane from edge to edge, no further apart than the set centres (600 mm unless set), so there is a bar along each side. Each is 50 mm wide and 60 mm deep unless set, with a flat cap on top over the sheet's joint. They are drawn in the bars' colour, white unless set, and they cast shadows.
- **Not drawn:** ridge and hip caps (polycarbonate roofs here have none; one with a ridge would show none until it's needed). Wall flashings are drawn where a wall cuts the roof, as on any roofing, but not along a cut under another roof.
- **Gutters and fascia** are the usual ones. The conservatory's roof sets a narrow fascia for the aluminium front beam, no soffit, and a small quarter-round gutter. The roofing reaches into the gutter as metal roofing does.

### Schema changes

Approved 2026-12-21, and in `schema.json` as shown. Each adds optional properties, so existing plans don't change, and the format version stays as it is.

```jsonc
// $defs/roof: two new properties
"eavesHeight": {
  "type": "number",
  "minimum": 0,
  "description": "Height of the roof's eaves above its level's floor, in millimetres: of its plane at the eaves line, the top of the fascia. Missing means the height of the level above's floor."
},
"defaults": { "$ref": "#/$defs/roofDefaults" }

// $defs/roofDefaults: new
"roofDefaults": {
  "type": "object",
  "description": "Default properties for a roof's own finishes, nearer than its level's",
  "unevaluatedProperties": false,
  "properties": {
    "roof": {
      "type": "object",
      "unevaluatedProperties": false,
      "properties": {
        "colour": { "$ref": "#/$defs/colourRef" },
        "roofing": { "$ref": "#/$defs/roofingDefaults" },
        "fascia": { "$ref": "#/$defs/roofProperties/properties/fascia" },
        "soffit": { "$ref": "#/$defs/roofProperties/properties/soffit" },
        "gutter": { "$ref": "#/$defs/roofProperties/properties/gutter" }
      }
    }
  }
}

// $defs/roofingDefaults: a new type, and its settings
"type": { "enum": ["none", "profiledMetal", "polycarbonate"], "default": "profiledMetal" },
"polycarbonate": {
  "type": "object",
  "description": "Twin-wall polycarbonate sheet on aluminium glazing bars running down the slope",
  "unevaluatedProperties": false,
  "properties": {
    "thickness": { "type": "number", "exclusiveMinimum": 0, "default": 10, "description": "Thickness of the sheet, in millimetres" },
    "colour": { "$ref": "#/$defs/colourRef", "description": "Tint of the sheet. Missing means white." },
    "bars": {
      "type": "object",
      "unevaluatedProperties": false,
      "properties": {
        "centreSpacing": { "type": "number", "exclusiveMinimum": 0, "default": 600, "description": "Distance between the bars' centres, in millimetres" },
        "width": { "type": "number", "exclusiveMinimum": 0, "default": 50, "description": "Width of each bar, in millimetres" },
        "depth": { "type": "number", "exclusiveMinimum": 0, "default": 60, "description": "Depth of each bar under the sheet, in millimetres" },
        "colour": { "$ref": "#/$defs/colourRef", "description": "Colour of the bars and their caps. Missing means white." }
      }
    }
  }
}
```

The fascia, soffit and gutter definitions move out of `roofProperties` into `$defs` of their own, so that both can reference them. The defaults dialog's Roofs section gets the polycarbonate settings under Roofing, shown when it's the type.

### The user's plan

Done once this is built, not by the code:

- **A Conservatory roof:** edges conservatoryWestWall (sloped), conservatoryNorthWall, dsWestExtWall3 and conservatorySouthWall (gables, overhang 0), with its eaves height and pitch from the user's measurements, and in its own defaults polycarbonate roofing, a fascia about 120 mm deep for the front beam, no soffit, and a quarter-round gutter about 100 mm wide.
- **The Conservatory room marked Outdoors:** proposed so that the lower roof's soffit would carry on inside back to dsWestExtWall3, as over the verandahs. Not done: the user set the room's ceiling lining to none instead, as the kitchen wall is lined inside, which marking it outdoors would have clad. That left the eave open to the lower roof's joists inside the room; see The soffit across rooms under an eave, below.
- **The lower roof is unchanged.** conservatoryNorthWall stays one of its edges: it closes its outline, and the house's gable carries on over the conservatory's side to the eaves, weatherboarded, as the photos show.
- **Measurements wanted:** the height of the top of the front beam above the conservatory's floor, and the height of the polycarbonate where it meets the lower roof, under its gutter.

### Checks

- Unit tests: the eaves height; the cut under another roof (a lean-to against a house's eaves, cut at a pitch that meets the fascia and not at pitches that pass under or over it); the roof's defaults scope, its saving, validation and colours; the eaves height in the editor; polycarbonate sheet and bars. Walls cut down are drawing code, checked in renders and to be covered by the visual test.
- The visual test waits for the user's plan: the test plan is the user's own, so the conservatory roof will be in it once the user sets it up and the test plan is refreshed. Views of it from outside and inside are then added. The existing references didn't change.
- Renders of the user's conservatory, set up in a copy of the plan.

### Left for later

- **Glazed aluminium walls:** proposed in `docs/glazed-walls.md`.
- **A lean-to against a wall** (set aside 2026-12-17) still isn't needed: a roof that runs into a wall below another roof's eaves would stop at it.
- Glass roofing, and opal or tinted polycarbonate, as colours of the same sheet.

## The soffit across rooms under an eave (approved and built 2026-12-22)

Approved by the user as designed (2026-12-22), with the soffit left out over a room with a ceiling, and built as described here, with the notes under How it's built.

Asked for by the user once their plan had the conservatory roof. The conservatory's ceiling lining is none, so inside the room, between the lower roof's eaves line (dsWestVirtualWall2) and the kitchen wall (dsWestExtWall3), you look up into the lower roof's joists and a dark cavity, where the real room has the lower roof's soffit carried on back to the kitchen wall. Marking the room outdoors would carry the soffit in, as on a verandah, but would clad the kitchen wall, which is lined inside.

The user's point (2026-12-22): a soffit is there whether or not the room under it is outdoors, and whether or not it has a ceiling, unless someone takes it down. A room built under an eave doesn't remove it; a ceiling put in below only hides it. So the rule depends on neither.

### The rule

- **Which rooms:** every room of the roof's level that one of the roof's eaves lines crosses or runs along: a sloped edge on a virtual wall, as the house's walls carry on past it under the eave. In the user's plan that is the conservatory (crossed by dsWestVirtualWall2), the verandah (along verandahVirtualWall1 and 2) and the mini-verandah (along dsWestVirtualWall1). The garage, open to its trusses, has no eaves line through it and keeps its exposed joists, which was why a rule for rooms with no ceiling was rejected before.
- **Outdoor rooms under the roof keep the soffit even with no eaves line through them**, as now, such as a porch recessed under the main roof: it has no ceiling of its own, and the soffit is what lines it. So nothing changes for outdoor rooms. This is the only place the outdoor setting still counts, and only for rooms the rule above doesn't reach.
- **Where:** as on the verandahs now: the part of the room under the roof, back to its walls, joined to the eaves soffit outside across the eaves line's virtual wall, less the walls' framing. It is level with the rest of the eaves soffit, at its height. Past the roof's fascia the room is open to whatever is above, as the conservatory is to its polycarbonate.
- **Not over a ceiling:** where the room has a ceiling drawn, its soffit isn't drawn, as the ceiling hides it, and the two would lie a few millimetres apart (in the user's house the soffit is at 2435 mm and the ceilings at 2400 mm). Outdoor rooms have no ceiling, so they always get it.
- **Walls under it:** where the soffit is over a room, the walls' faces against it run up to the soffit's underside: cladding, as on the verandahs now, and now linings too, as on the kitchen wall in the conservatory, which stops at the room's 2400 mm ceiling height today, 35 mm short of the soffit. Framing is unchanged.

The schema doesn't change: there is no setting, and the user's plan needs nothing more than it has. The room's ceiling lining stays none.

### How it's built

- `soffitRooms` in `roofFinishes.ts` gives the rooms a roof's eaves soffit is carried across, and `roofEdgeFinishes` carries it across them as it did across verandahs. A room is crossed where, somewhere along an eaves line's virtual wall, the room is on both sides of it, so a virtual wall that only meets a room's edge doesn't count.
- `indoorSoffitHeights` gives the indoor ones with the soffit's height. Their linings run up to it, past the framing's top if need be (in the user's house the framing stops at 2410 mm, 25 mm under the soffit), and realistic lighting counts the room as reaching up to the soffit (`planLights`). Found while building: lighting counts a surface above its room's ceiling height as outside, so the strip of lining above 2400 mm was lit as if outdoors in the soffit's shadow, and showed as a black line.

### What changes in the user's plan

Only the conservatory: the lower roof's soffit across the strip between dsWestVirtualWall2 and the kitchen wall, about 1.1 m deep, and the kitchen wall's lining and the side walls' linings run up to it in that strip. The verandahs and mini-verandah are drawn as now. No other room is crossed by an eaves line.

### Checks

- Unit tests in `roofFinishes.test.ts`: the soffit carried across an indoor room an eaves line crosses; not over that room when it has a ceiling; not into an indoor room with no eaves line through it (the garage case); outdoor rooms as now.
- The visual tests: the existing references didn't change. A view inside the conservatory, looking up at the soffit and the polycarbonate, is added (`3d-realistic-conservatory-day`), as planned when the user's plan had the roof.
- A render inside the conservatory before and after.

### Rejected

- **A ceiling lining type "roof soffit"** chosen per room (proposed 2026-12-22): it needs a schema change and a choice the user must know to make, when the soffit is there anyway.
- **A ceiling only under the roof above, at a set height:** more general, but the user would have to match the soffit's height and lining by hand.
- **Marking the room outdoors, with a wall face set to interior:** the conservatory's own walls would then be clad inside, and it would lose its skirting and cornices.

## The cornice along a soffit (approved and built 2026-12-22)

Asked for by the user (2026-12-22): in the real conservatory, a cornice runs along the top of three of its four walls, wherever they meet the lower roof's soffit, which is the kitchen wall's whole length and each side wall back to the fascia line. None runs under the polycarbonate, and the front wall has none. The fascia's own overlap, which looks a little like it, is the fascia and is already drawn.

### The rule

- **The soffit counts as the ceiling for cornices.** In an indoor room that an eaves soffit is carried across (`soffitRooms`, so a room with no ceiling), the room's cornice runs along its lined wall faces where the soffit is over them, its top against the soffit's underside (2435 mm in the user's house). It stops where the soffit ends, with a square end, as runs already end at openings. Elsewhere in the room, with no ceiling, there is none.
- **Settings:** the room's usual cornice settings, so the House's (bevelled, 40 mm by 20 mm) carry through, and a room can set its own. A cornice otherwise needs a ceiling lining; along the soffit, the soffit stands in for it, so only a wall lining is needed (`resolveCorniceUnderSoffit`). The room's defaults window offers the cornice fields in a room that a roof's soffit would be carried across.
- Rooms with ceilings, and outdoor rooms, are unchanged. No schema change.

### How it's built

- `indoorSoffits` in `roofFinishes.ts` gives each indoor room a soffit is carried across, with the soffit's height and its plan (the eaves soffit's polygons). `trimRuns` takes them, sets such a room's cornice at the soffit's height, and keeps only the parts of its runs inside the soffit's plan (`keepInside`), before cutting them at openings as before. The faces are the linings' inner faces, which the soffit covers, as only the framing is taken out of it.
- `soffitWouldCross` tells the defaults window whether a room is under an eaves line, ignoring its ceiling, so that its cornice fields show when the room's edits leave it with no ceiling.

### Checks

- Unit tests in `trimRuns.test.ts`: in a sunroom built under an eave, one open run along the house's wall and out along each side wall to the back of the fascia, at the soffit's height; none without the soffit, in a room with no ceiling.
- `3d-realistic-conservatory-day` shows it; a render inside the conservatory.

### Left for later

- When the conservatory's side walls become glazed aluminium frames, they have no lining, and the real cornice sits on the frame's head. The glazed-wall design must keep it there.

## Dragging a roof's pitch (approved and built 2026-12-21)

Approved by the user as designed, to try out (2026-12-21), and built as described here, with the notes under How it's built. Asked for by the user after setting up the conservatory roof: typing a pitch and an eaves height until the roof meets the lower roof's fascia was awkward, as missing by a little gives absurd geometry. Dragging the roof in 3D, seeing it move, is more satisfying than entering values. The schema doesn't change: a drag sets the same `pitch` and `eavesHeight` the properties window does.

### Where

In the 3D view, on a selected roof, as the 2D plan has handles on a selected wall. Not in the 2D plan, as a roof whose edges have the same pitch looks the same from above whatever it is. Handles show unless the roofs layer is hidden. Rejected: a section diagram in the properties window, like the opening editor's, as it would show the slope but not what it meets, which is the point.

### Handles

- **Pitch:** a red arrow on each sloped plane, a little up the slope from the middle of its eaves, pointing up it. Dragging it turns the plane about its eaves line, the handle staying under the pointer: the pointer's ray meets the upright plane across the eaves through the handle, and the pitch is the angle from the eaves to that point. The edge's pitch is what changes: its own if it sets one, otherwise the roof's. So on an ordinary roof every plane moves together, and on a roof whose edges set their own pitches only that plane does.
- **Eaves height:** a red dot on the fascia, in the middle of a sloped edge, for roofs on any level. Dragging it up or down moves the whole roof, keeping its pitch, along the upright line through the dot. Dragging it back to the level above's floor, or to the highest that lets the soffit fit under the trusses where that is lower, clears `eavesHeight`, so the roof follows the level again.
- Optional, left out unless wanted: a handle at the end of a gable's ridge, raising the ridge and working out the pitch from it, for roofs set out by ridge height.

### Snapping

As walls snap in the 2D plan, within 10 pixels, with a magenta guide and a label of what it snapped to. Hold Alt to drag without snapping.

- **Whole degrees,** and half degrees under 5°. The pitch shows beside the handle as it changes, as "10.0°".
- **Meeting another roof:** the pitch, or eaves height, at which the roof's highest point under another roof's eaves line meets the bottom of that roof's fascia, under its gutter, labelled "Meets Lower roof". This is the conservatory's case: drag the eaves to the front beam's height, then the pitch until it snaps to the lower roof.
- **Eaves height:** the height it is without one set, which is the level above's floor or, where that is lower, the highest that lets the soffit fit under the trusses (clearing it); whole 10 mm steps otherwise.
- **The same pitch** as another roof of the building, labelled with its name.

### While dragging

- The roof and its finishes are worked out again and drawn each frame. The walls cut down or raised under it, and the other roofs it cuts, follow on release, as working out the whole plan each frame would be too slow on a phone. Realistic light is worked out again after release, as after any change.
- One undo step per drag, described as editing the roof's pitch or eaves height ("Edit Conservatory roof: pitch").
- Escape, or a second finger, cancels the drag and puts the roof back.
- Touch: the handles have the larger hit areas the 2D handles have, and take a one-finger drag that starts on them in place of turning the camera.

### How it's built

- The handles are drawn over the 3D canvas, in screen space, from their 3D points projected through the camera, as an overlay like the 2D plan's, so they stay the same size at any distance and are hit-tested in pixels. Hidden handles (behind the roof, or off screen) aren't drawn.
- A small module, like `lineHandles.ts`, holds the handles' positions, hit-testing and the drag's maths, with unit tests: the pitch from a pointer ray, the eaves height from one, and each snap.
- `PlanView3D` gets a drag state; the roof's meshes are swapped for a preview while dragging, and `PlanEditor.updateRoof` is called once on release.
- As built: the maths and snaps are in `src/graphics3d/roofHandles.ts`, and drawing, hit-testing and dragging in `roofHandleControls.ts`, which `PlanView3D` wires to its pointer events. A roof's meshes are drawn by `roofMeshGroup` in `planGeometry.ts`, in a group of their own that notes what they were drawn from, so that the dragged roof alone is drawn again; `Lighting.addToPlan` lights the new meshes with the light already worked out. Where another roof's eaves pass over a roof is `eavesMeetings` in `roofGeometry.ts`, shared with the cut under another roof. A free drag keeps pitches to 0.1° and eaves heights to 10mm; a snap to another roof is kept to 0.01° or 1mm, and meets the other roof 5mm above the bottom of its fascia, so that rounding leaves it cut away under it. Losing the pointer or the window also puts the roof back.

### Checks

- Unit tests for the maths and snaps (`roofHandles.test.ts`). Dragging was tried in the app, on the GPU, with the user's conservatory: the roof follows the arrow and dot, snaps to the lower roof's fascia with its guide, and is changed once on release.
- Not done: a visual test of the handles, as the visual tests copy only the 3D canvas, and the handles are drawn on another over it.

## The test plan's roofs

Read from a street view, an aerial photo and photos of two corners, and confirmed by the user (2026-12-17). Pitches aren't known; the test plan uses a guess, and the user's own plan will set them.

- **Upper roof:** a hip roof over the upper storey, with a short ridge, sitting on Floor 1's wall plates, with wide eaves all round, lined underneath with a level soffit, and a fascia carrying spouting.
- **Lower roof:** one roof over the whole ground floor, sitting on Floor 0's wall plates, cut into by the upper storey, leaving a skirt that slopes down and out from the upper storey's walls to eaves along the ground floor's outside walls. Its ends are gables: the end walls are clad up to the roof with the weatherboards, and the verge overhangs, with a barge board and a lined soffit under it. At one end the upper storey's wall is in line with the gable wall below, and the barge runs up to it. The roof covers the front verandah, held up by its posts. The Lower Attic (on Floor 1, between the upper storey's outer walls and the attic walls over the ground floor's outline) is the space under it.
- **Roofing:** concrete tiles, painted green, on both.
- **Conservatory:** a glazed lean-to at a very low pitch against the house's gable end wall, from just under the lower roof's eaves down to spouting along its front. The house's ground floor wall behind it stops at the eaves, and the Lower Attic's wall carries on above as the gable. Its front wall is lower than Floor 0's plates, and its side walls are raked to the roof. Its walls are aluminium glazing frames, and its roof twin-wall polycarbonate between aluminium bars (corrected 2026-12-21 from glass, from photos). See The conservatory roof.
- **Pergola** over the back doors: out of scope for now.
- **Shed:** corrugated iron, a low-pitched skillion or gable, to be confirmed.

What this asks of the design:

- **Several roofs per building,** each sitting on its own level.
- **Gable walls** clad up to the roof, and verges with barge boards and lined soffits.
- **Faces against the Lower Attic** become exterior above the lower roof and inside it below, which cladding.md is already waiting for: the upper storey's outer walls are clad down to the roof.
- **Attic walls** (`Wall.attic`, Home Designer's walls under a roof, such as the Lower Attic's outer walls over the ground floor's outline) are cut to the roof's underside, rather than cutting the roof.
- **Concrete tiles** as a roofing type, as well as profiled metal.
- **A lean-to against a wall** for the conservatory, lower than the roof above it, and glazed roofing.
- Later: roofs with no roofing (a pergola's rafters).

## Open

- Which shapes beyond those must be supported.
- **Geometry:** outlines that aren't rectangles, with edges of different pitches, need a weighted straight skeleton, the hardest piece, which needs thorough tests. Edges at different heights (a split-level eaves line) complicate it further.

## Phase 4: trusses and rafters (approved 2026-12-24; stage 1, trusses and purlins, built)

The timber that holds a roof up, seen from an attic, or in 3D with the roofs hidden. Like a floor's joists and a wall's studs, it is worked out from a few settings, not placed piece by piece. It is a model of how the roof is built, not a structural design.

### Decisions

- **The framing hangs under the roof's planes, and never moves them.** The roofing lies on the plane; purlins are under it, and the trusses' top chords or the rafters under those. This settles the question Phase 1 left open. Worked out for the user's house, with 45 mm purlins and 90 mm chords: under the upper roof (25°, 440 mm eaves) the top chord comes down onto the bottom chord at the wall, overlapping it by about 25 mm, as a real heel does. Under the lower roof (16°) there is a gap between them at the wall, of about 110 mm at the back and 360 mm at the front, where the eaves are 1300 mm. The bottom chord runs on past the wall until the two meet, about 1.25 m out at the front.
- **Where it doesn't fit, say so.** A low pitch with little overhang leaves no room over the plates: the Shed's rafters would be about 130 mm into its walls. The roof's properties then say so, with a **Fit to framing** button that sets the roof's `eavesHeight` to rest the framing on the plates. Rejected: raising the roof by itself, as choosing a rafter depth would then move the fascia, gutters and gable walls, and a set `eavesHeight` would mean something else.
- **One kind of framing for each roof,** `trusses` or `rafters`, inherited like the roofing: from the plan, building, level or the roof's own defaults. It is `none` unless set, as floor joists are, so existing plans don't change. A roof under a building set to trusses can set `none`, as the conservatory's will, since its glazing bars hold its sheet up.
- **The shape of each truss comes from the roof.** Nobody chooses "hip truss" or "half truss": the roof is cut across at each truss's position, and the truss fills the shape of the cut.

### Trusses

- **Direction:** across the roof's longest ridge, or down the slope of a roof without one. A `direction` can be set, as for joists, for a roof where that guess is wrong.
- **Positions:** from the gable wall at one end, at the set centres, with the last bay left shorter, as studs are. The gable wall's own raised framing stands in for a truss there. In a hip roof they are set out from the girder truss at one end.
- **The bottom chord** is on the plates of the walls, at the full depth all along, and carries on past them until it runs into the underside of the top chord, or to the back of the fascia if they don't meet before it, where a short upright joins them. Corrected 2026-12-24 from the user's photos of the garage's trusses, whose bottom chords run well past the wall to a nail plate near the eaves; it was first built stopping at the walls. Verandahs' trusses are drawn the same way, held at their outer ends by a beam that isn't drawn. That is assumed, as the photos don't show them.
- **Full truss:** two top chords, a bottom chord and webs.
- **Half truss:** where the storey above cuts the roof, a truss stops against that wall's framing, with an upright there. Most of the user's lower roof is these, front and back; only the last 2.7 m or so at the north end has full trusses.
- **Hip ends:** between the ridge's end and the girder, trusses with flat tops, each lower than the last. From the girder out to the end wall, short jack trusses run the other way, with a hip member under each hip and shorter jacks against it. The girder stands `hipGirderDistance` in from the end wall, and is drawn as two trusses side by side.
- **Webs** are chosen from the truss's size: an upright for a small truss, a W for a middling one, and more bays for a longer one, so that no stretch of top chord is longer than about 2.4 m. They are there to look right; a truss maker's design would differ.

### Rafters (stage 2, not yet built)

- **Common rafters** down each plane at the set centres, from the ridge to the back of the fascia, notched over the plate.
- **Ridge board, hip and valley rafters** along the roof's lines, which the roof already works out. The common rafters are cut against them.
- **Ceiling joists** beside the rafters, unless the level above has floor joists of its own there.
- Rafters follow each plane on its own, so they suit any outline, with valleys and all.

### Purlins

Under the roofing, square to the slope, on both kinds of framing: a row at the eaves, one at the ridge, and others between at no more than the set centres. They run past a gable wall to the back of the barge board. Tile battens can be described the same way, smaller and closer.

### Data

A new optional `framing` in `defaults.roof` and in a roof's own defaults. The format version stays as it is. Lengths are in millimetres. The values shown are the built-in ones, except that `type` is `none`:

```json
"framing": {
  "type": "trusses",
  "colour": "pine",
  "trusses": {
    "centreSpacing": 900,
    "thickness": 45,
    "chordDepth": 90,
    "webDepth": 70,
    "hipGirderDistance": 2400
  },
  "purlins": { "type": "timber", "centreSpacing": 900, "width": 70, "depth": 45 }
}
```

- **Rafters** will add `rafters` as a `type`, and a group with `centreSpacing` (900), `thickness` (45), `depth` (140) and `ceilingJoistDepth` (140). They are left out of the schema until they are built, as a plan could otherwise choose them and nothing would be drawn.
- `direction` (0 to 180, as for joists) is optional in `trusses`, with no built-in value.
- `purlins.type` can be `none`, and the chords then come up to the roofing.
- **Where the values come from:** search summaries of BRANZ's pages, which couldn't be opened to check, give trusses at up to 900 mm centres under heavy roofs and 1200 mm under light ones, and 70 × 45 or 90 × 45 purlins at 900 to 1200 mm centres for long-run metal. The timber sizes of trusses and rafters and the girder's distance are estimates.

### Drawing and editing

- **3D:** a Roof framing layer under Structure, shown by default and separate from Roofs, so that hiding the roofs uncovers it. Clicking a member selects the roof.
- **2D:** a layer of the same name, hidden by default: each truss or rafter as a strip, on the levels the roof is drawn on. It has an id of its own (`trusses`, the 3D one being `roofFraming`), as a layer in both views has one default for both.
- **Editing:** a Framing section in a roof's properties window, and Roof framing in the defaults editor, each beside the roof's other settings. No tool, and no editing of single trusses.
- **The Lower Attic's joists,** which the user's plan has turned off, can stay off: the bottom chords are what is there.

### As built (stage 1)

`roofFraming` (`src/model/geom/roofFraming.ts`) works out the members from `RoofGeometry`, each as a convex shape in an upright plane with a thickness, and the purlins as plan outlines with sloping heights.

- A top chord is under the plane across its whole thickness, so where it runs across the slope (at a hip end, or with a `direction` set) it sits a little lower.
- The top chords' tails are trimmed along their underside where they would come through the eaves' soffit. The bottom chords aren't: where they come through it, the soffit is too high (Soffit height, below).
- A room's ceiling can be no higher than fits under the trusses over it, or without framing, under the roof's planes (`Level.highestRoomCeiling`). Before, a room with only a roof over it was checked as if the space went up to the next level's floor. A room without a ceiling lining isn't checked against the roof.
- A ridge that is nearly level, as between walls slightly out of square, counts as a ridge when choosing the direction.
- A truss that would stand in line with the end of a storey's wall is moved by up to its own thickness, so that it isn't cut in two along its length.
- While a roof's pitch or eaves height is dragged, its framing is hidden, and it is worked out again when the drag ends.
- Nothing yet says when trusses don't fit over the plates, as on the Shed. That comes with **Fit to framing**.

### Soffit height (approved and built 2026-12-24)

On the user's house, ceiling joists or battens run below the bottom chords in the eaves, and the soffit is fixed to them, so it is lower than the chords. But it was placed only from the roof's height: down from the eaves by the fascia's depth, less the lip. On the lower roof that puts it at 2435 mm, 25 mm above the chords' underside.

- **`soffit.height`** is the height of the eaves soffit's underside above the floor of the roof's level. The eaves height is worked out up from it (`Roof.inheritedEavesHeight`), as a level's height is from its ceiling height: the soffit's height, less the lip, plus the fascia's depth. So a lower soffit lowers the whole roof. It has no effect on a roof without a soffit.
- **A set `eavesHeight` wins,** as a set `totalHeight` does. The lip along the eaves is then what is left (`Roof.eavesLip`), which the roof's properties give where it isn't the one set. Verge soffits keep the set lip. If the fascia stops above the soffit, loading warns and the editors refuse the change.
- **Without it,** the soffit is placed down from the eaves height. With neither set, the eaves are at the level above's floor, or lower where the soffit wouldn't otherwise fit under the trusses' bottom chords (`Roof.placedEavesHeight`; decided 2026-12-24): the limit below, less the lip, plus the fascia's depth. So turning trusses on can lower a roof: on the user's lower roof, from 2620 to 2589 mm. Eaves height in the roof's properties says so, as the highest that fits. A roof without trusses has no chords to fit under, so it stays at the floor. Before, the eaves stayed at the floor and the soffit was warned of, though nothing had been set. Meant as a first case of a principle still being worked out: what isn't set should give a valid result.
- **While none is set,** the field in a roof's properties shows the height the soffit is placed at; in the defaults editor, which has no one roof, it shows "automatic".
- **Its limit** is the ceiling's: under trusses, the chords' underside less the lining (6 mm) (`Roof.highestSoffit`). Lower leaves a gap, where battens or joists are assumed but not drawn, as in a room whose ceiling is lower than its level's. A set height above it is warned of on loading, and refused by the editors. A soffit placed too high by a set eaves height is only warned of, on loading and in the roof's properties, as refusing it would stop trusses being turned on.
- **The diagram** (built 2026-12-25; `RoofSection.tsx`) is a section through the eaves in the roof's properties, as the opening editor has one through a window: beside the settings whichever section is shown, above them on narrower screens, and at the top of Shape on a phone. It draws the roof as the pending edits would leave it, with the framing from the code that draws the 3D view (`eavesTruss`), and labels the heights of the eaves, soffit, fascia's bottom, wall's top, ceiling and floor above. Under it are the sums that give them. A soffit that is too high is red, with its limit. Clicking a part shows and focuses its setting, and the setting in use is highlighted. It is to scale, and goes 700 mm in from the fascia, or just past the wall if the overhang is too long for that, so that the truss is seen sitting on the wall (600, 850 and 1000 mm were tried: less leaves little inside the wall, and more makes the parts small). Rejected: widths squeezed to fit, which made the roof look about three times too steep; only the fascia's end, which left out the wall; and leaving out a stretch of the overhang between break lines. It is at the whole roof's pitch and overhang, or an edge's own where every sloped edge has one. Gutters aren't drawn.
- **Dragging the eaves** in 3D changes the soffit's height, in the roof's own defaults, where the eaves follow it, and stops at the limit.
- **Cladding where a storey cuts the roof away:** a wall in line with the storey's is clad all the way up there, as it has no soffit. It stopped at the soffit's height, which showed the framing once the soffit was lower than its top.
- **Rejected:** settings for the joists below the chords, as the gap says enough; and placing the soffit by the chords by default, which would move existing roofs.

### Stages

1. **Trusses and purlins** for roofs without valleys: full, half and hip-end trusses. This covers the House.
2. **Rafters** for any roof, and **Fit to framing**. This covers the Shed.
3. **Trusses where roofs meet in a valley,** as on an L-shaped house: the smaller wing's trusses, and the small ones that sit on the main roof. Until then a roof with a valley set to trusses has only its purlins drawn, and its properties say so (they will suggest rafters once those are built).
4. **Later:** soffit joists fixed to the chords' tails, binders and bracing, beams over verandahs, raked ceilings, and openings such as skylights.

### Tests

Unit tests of truss shapes, positions and supports for a gable, a hip and a roof cut by a storey; that no member comes through the roofing, soffit or ceiling; and saving. One new visual test, of the test plan's framing with its roofs hidden.
