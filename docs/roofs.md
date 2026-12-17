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
- **Phases:** (1) hip, gable and skillion surfaces, gable walls, the 2D outline and corrugated roofing; (2) roof edge walls, for attics; (3) fascia, barge boards, soffits, spouting; (4) rafters or trusses, raked ceilings, attic faces exact; (5) dormers, Dutch gables, mansards, curved (bullnose) verandah roofs.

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
- **Cut by the storey above:** each plane is cut away inside the outside faces of the walls under the roofs of the building's higher levels, which leaves the lower roof as a skirt round the upper storey. Where an upper wall is near this roof's outline, as one in line with a gable wall below, the cut carries out past the overhang beside it, so no verge is left standing against it. Polygon clipping is snapped to the micrometre, as floors are, as polygon-clipping has failed on the house's outlines before.
- **Gable walls** under a gable edge are raised to the roof along the wall's centreline: framing (studs at the wall's centres up to a raked top plate) and cladding, with the cladding made up to the peak and cut to the rake (the cut faces are left open). Not linings, as the attic side is unlined. Where the roof is cut, as under the storey above, the wall isn't raised.
- **Attic walls** covered by a roof aren't drawn in 3D, as the roof and the raised gable walls stand in for them. They stay in 2D and still bound their rooms.

### Drawing and editing

- **3D:** each plane's roofing is a corrugated sheet, with its corrugations running down the slope: the plane is cut into strips at the wave's points and each strip raised by the wave there, so hips and valleys cut the corrugations cleanly. Its underside is flat. Paint, then the sheet's colour, as for cladding. Clicking a roof selects it. A Roofs layer hides roofs in 2D and 3D; gable walls stay raised. Realistic lighting takes roofs into account in its shadows and sky light without changes, as it works from the scene's meshes.
- **2D:** each roof's planes, outlined in dashes, so the outline, ridges, hips, valleys and cuts all show, on its own level and the levels above it, on the Roofs layer. Clicking near one of its lines selects it.
- **Add → Roof:** the roof tool shades every area the walls on the shown level enclose, rooms or not (`wallAreas`, from the Room tool's tracing). The first click picks every area of the group of joined walls clicked in, so the roof follows their outline; clicking an area inside it leaves it out, as a conservatory with a roof of its own, and clicking it again puts it back. The outline previews in red, and **Add roof** in the tool hint, or Enter, adds a roof over it with every edge sloped, named Roof 1, Roof 2 and so on. Picked areas must join up without holes. Changed while building from a single click on a group's outline, as the conservatory needed leaving out. **Change outline…** in a roof's properties window picks its areas again the same way; edges over walls it keeps keep their settings.
- **Properties:** a selected roof shows its name, pitch and overhang (blank to inherit), and a table of its edges, each with its type, pitch and overhang. Changed while building from selecting an edge by clicking near it in 2D, so there is one place to edit a roof and nothing new to aim at on a phone. The defaults dialog has a Roofs section with the roof settings. Roofs are listed under their level in the plan tree, and deleting a wall deletes the roofs over it, as it does rooms.

### Test plan and checks

- The House gets an upper hip roof on Floor 1 and a lower roof on Floor 0 with gables at both ends, at a guessed 20°, roofed in corrugated iron as a stand-in for its concrete tiles until tiles are built. The Shed waits until its roof's shape is known.
- Unit tests for the model, the skeleton and the cuts, the editor and the 2D tool; new visual tests of the roofs, and the existing references accepted where roofs change them.
- as-built.md and this document updated.

## Phase 2: roof edge walls (outlined 2026-12-17)

- **Each of a roof's edges shows up as a wall** on the level above the roof's level, generated from the roof rather than saved, with an id made from the roof's and the wall's, such as `lowerRoof.wall30` (with a number added where a wall appears twice in the outline). Rooms reference them like any other wall, so an attic room, or several dividing the space, can be bounded by them and by ordinary walls, such as the storey above's outside walls. The Room tool finds spaces they enclose.
- **Where they stand:** a sloped edge's wall stands on the roof's outline at the fascia line, so the attic includes the space under the eaves; a gable edge's stands over the gable wall, as the space under a verge is outside the gable. They aren't drawn in 3D, like virtual walls; the roof and the raised gable walls are what show.
- **The attic follows its roof:** changing an overhang or moving a wall under the roof moves them, and the rooms with them. Dragging one could later set its edge's overhang.
- **Loading:** rooms are read after roofs, so that their references resolve. A room that references an edge its roof no longer has is reported, as one referencing an unknown wall is now.
- **The test plan's Lower Attic** then uses them in place of its attic walls (wall50, wall65, wall66, wall67) and the virtual walls along the eaves (wall62, wall64), which are removed.
- Its floor structure stops at the outside faces of the walls below; the floor of the space under the eaves is the soffit, which belongs to the roof (Phase 3).

## The test plan's roofs

Read from a street view, an aerial photo and photos of two corners, and confirmed by the user (2026-12-17). Pitches aren't known; the test plan uses a guess, and the user's own plan will set them.

- **Upper roof:** a hip roof over the upper storey, with a short ridge, sitting on Floor 1's wall plates, with wide eaves all round, lined underneath with a level soffit, and a fascia carrying spouting.
- **Lower roof:** one roof over the whole ground floor, sitting on Floor 0's wall plates, cut into by the upper storey, leaving a skirt that slopes down and out from the upper storey's walls to eaves along the ground floor's outside walls. Its ends are gables: the end walls are clad up to the roof with the weatherboards, and the verge overhangs, with a barge board and a lined soffit under it. At one end the upper storey's wall is in line with the gable wall below, and the barge runs up to it. The roof covers the front verandah, held up by its posts. The Lower Attic (on Floor 1, between the upper storey's outer walls and the attic walls over the ground floor's outline) is the space under it.
- **Roofing:** concrete tiles, painted green, on both.
- **Conservatory:** a glazed lean-to at a very low pitch against the house's gable end wall, from just under the lower roof's eaves down to spouting along its front. The house's ground floor wall behind it stops at the eaves, and the Lower Attic's wall carries on above as the gable. Its front wall is lower than Floor 0's plates, and its side walls are raked to the roof. Its walls are aluminium glazing frames, and its roof glass between aluminium bars.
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
