# Wall cladding

How exterior wall faces get their cladding. Proposed 2026-12-15 and agreed 2026-12-16, with the answers recorded under Decided; weatherboards were built on 2026-12-16 (as-built.md, Wall cladding). It follows the decisions in wall-layers.md: a wall's width is its framing, and cladding, like a wall lining, is added outside the framing, with a `type` that decides its other properties. The first type is weatherboards; the design must also take fibre-cement sheets, corrugated iron and, later, brick veneer, plaster and vertical boards without being reshaped.

## Settings

- **Where it is set:** `exteriorWall.cladding` in the defaults, beside the existing `exteriorWall.colour` (the paint), just as `interiorWall.lining` sits beside `interiorWall.colour`. Plan, building and level can set it, and so can a room that makes faces exterior (an outdoor room, such as a verandah or deck, or an attic space), which means `roomDefaults` gains `exteriorWall`. A face takes the cladding of the outdoor room or attic against it, or the level's scopes where there is no room. Faces against an indoor room have none, and virtual walls have none. This is the lookup `Wall.faceDefaultsScopes` already does.
- **Type first, values grouped by type,** as for linings and floor structures: `type` is `none` (the built-in, so plans don't change until a cladding is chosen) or `weatherboard`, and each type's values sit under its name, so one scope can hold values for several types. Later types are added to the enum with their own group, for example `fibreCementSheet`, `profiledMetal` (corrugated iron and trapezoidal profiles), `brickVeneer` and `plaster`.
- **Cavity:** the gap between the framing and the back of the cladding, made by battens (20 mm in modern NZ practice; none for direct fixing, as on older houses; 40–50 mm for brick veneer). It sits under each type like everything else, since its usual value differs by type. The battens themselves aren't drawn at first.
- **Colour:** each type has a `colour` for the bare material (built in: Pine for weatherboards). As with linings, the paint is separate (`exteriorWall.colour`), and the 3D view draws a clad face in its paint, or else in the cladding's colour.

Weatherboards are described by what can be measured from outside, as an existing house is (decided 2026-12-16):

| Value          | Meaning                                                                                             | Built-in    |
| -------------- | --------------------------------------------------------------------------------------------------- | ----------- |
| `profile`      | The board's section: `bevelBack` first; `rusticated` and `shiplap` (flat with a channel) later      | `bevelBack` |
| `cover`        | Height of each course: the spacing of the shadow lines, as measured up the wall                     | 150 mm      |
| `thickness`    | How far the bottom edge of a board stands out from the back of the cladding (its deepest point)     | 25 mm       |
| `topThickness` | How far the face stands out where it disappears under the board above, giving the slope of the face | 10 mm       |
| `cavity`       | As above                                                                                            | 0 mm        |
| `colour`       | The bare boards                                                                                     | Pine        |

Profile-specific values, if a later profile needs them (a rusticated board's groove, say), go under the profile's name, as the trim's `bevelled` values do.

Profiled metal (`profiledMetal`, built 2026-12-17) is described the same way, by what can be measured from outside. The sheet's shape is a separate definition in the schema (`$defs/profiledMetalSheet`) and the model (`src/model/profiledMetal.ts`), as roofs will use the same sheet:

| Value       | Meaning                                                                                    | Built-in    |
| ----------- | ------------------------------------------------------------------------------------------ | ----------- |
| `profile`   | The sheet's section: `corrugate` (a sine wave) first; trapezoidal profiles later           | `corrugate` |
| `pitch`     | The spacing of the crests                                                                  | 76 mm       |
| `depth`     | From the bottom of a trough to the top of a crest, on the outside of the sheet             | 17 mm       |
| `direction` | Wall cladding only: `vertical`, with the corrugations running up the wall, or `horizontal` | `vertical`  |
| `cavity`    | Wall cladding only: as above, to the bottoms of the troughs                                | 0 mm        |
| `colour`    | Wall cladding only: the bare metal                                                         | Grey        |

The built-in sizes are standard New Zealand corrugate. The sheet's thickness (about 0.5 mm) isn't a setting, as it can't be seen and the sheet is drawn as its face alone.

An illustration of the JSON, not yet the schema:

```json
"exteriorWall": {
  "colour": "white",
  "cladding": {
    "type": "weatherboard",
    "weatherboard": { "profile": "bevelBack", "cover": 150, "thickness": 25, "topThickness": 10 }
  }
}
```

No format version change is needed: the values are optional and the built-in type is none.

## Model

- `resolveWallCladding(scopes)` returns the resolved cladding or undefined, like `resolveWallLining`; `Wall.claddingAt(face, along)` gives a face's cladding where it is exterior.
- **Overall depth:** each type says how far its outermost face is from the framing (cavity plus thickness). `Wall.finishedOffset` adds it on exterior faces, as it adds the lining on interior ones. Opening linings (reveals), door hinges, sash and post setbacks, and exterior lining projections then reach the cladding's face without further changes.
- **A type-independent section:** each type gives the geometry code a repeating section, so that the drawing code never needs to know about weatherboards:
  - _courses:_ a profile repeated up the wall and run along it (weatherboards; brick veneer later, with recessed mortar joints);
  - _ribs:_ a profile repeated along the wall and run up it (vertical corrugated iron, approximated by a polyline; vertical boards and battens later). Horizontal corrugated iron is courses of the same profile;
  - _flat:_ a plain slab (fibre-cement sheets and plaster, with sheet joints added later as shallow ribs).

  A new type then only needs its settings, its resolution and its section. The same sections could later serve wall linings, such as tongue-and-groove boards inside.

## Geometry and drawing

- **Pieces:** `wallCladdingPieces(level)` (`src/model/geom/wallCladding.ts`) works out each stretch, as `wallLiningPieces` does for linings: a band of the cladding's overall depth beside the framing, for every non-virtual wall face where it is exterior, clipped to the region on that side: outside every room, or inside an outdoor room or attic. A face that is partly under a verandah is then clad by the verandah's settings where it is under it, and by the level's elsewhere.
- **Corners:** where two walls' cladding meets, at outside or inside corners, the bands are cut where they are equally far from both walls' framing, so they mitre. Corner boxes, which are planned as exterior trim, will cover the joint; they don't change the cladding. A wall end that isn't joined to another wall ends square with its framing.
- **Height:** each level's cladding runs up to the top of its framing. At the bottom it depends on the floor structure under the face: over joists, it runs down to the bottom of the joists, so storeys stack without gaps and the cladding covers the joist ends; over a slab, it stops a little below the slab's top, overlapping its edge as cladding does on a slab house (50 mm, fixed for now; a setting can be added if needed); with no floor structure, at the level's 0. The ground floor's bearers, piles and perimeter foundation (floors.md, not yet decided) will later decide how far it reaches towards the ground. Gables wait for roofs. Courses are set out from the lowest cladding on the building's lowest clad level, with the bottom and top courses of each stretch cut to fit, so that they line up round the building and where one storey's cladding carries on from another's (changed 2026-12-19 from setting them out from the bottom of each wall's cladding, as the user's house showed a step in the boards beside the lower roof); lining courses up with window heads or sills is left out.
- **Openings:** cut through the cladding as through the lining, at the outside of the opening lining. Once exterior facings are built, the hole widens by the facing where weatherboards butt against them, as on older NZ houses, or the facings sit on the cladding, as on newer ones (a facing setting, not a cladding one).
- **2D plan:** the band at its overall depth, like a lining's, cut at openings, selecting its wall.
- **3D view:** for courses, each course is a strip of the profile extruded along the wall, broken where openings cross it (arches by their widest within each course). Ribs are the same turned 90°. Each stretch is one mesh, selecting its wall; a typical wall is a few hundred triangles.
- **Layers:** a Cladding layer of its own, beside Wall linings, covering both views, so that either can be hidden to show what is behind it (decided).
- **Floors:** unchanged. They already stop at the framing's outer face under exterior walls, and the cladding now covers that face.

## Editing

The defaults editor's Walls and ceilings section gains Cladding below Wall lining: a type drop-down (None, Weatherboards, Profiled metal), then each type's fields, prefixed with what they belong to ("Weatherboard cover", "Sheet pitch") as all types' fields are shown, as for linings, with the usual inherited placeholders and sources. A room shows it only when it is outdoors or an attic space; other rooms leave it out. Overrides for a single wall or stretch come with surfaces (wall-layers.md, Order step 2), as for linings.

## The test plan

The House's defaults set weatherboards, painted white as the photos show, with the built-in dimensions as placeholders until measured (the overall thickness at an exterior door, less the 90 mm framing and 10 mm lining, gives the cladding's depth). The Lower Attic sets cladding to none, as it does its lining, since its walls are inside the roof. The verandahs inherit the weatherboards, as the photos show cladding under them. The Shed is left unclad until its cladding is known.

## Decided (2026-12-16)

- **Setbacks are from the finished surface,** as they already are, so sash and post setbacks move out with the cladding's face. The user's setbacks were measured from the finished surface, so they need no change.
- **Attics define their own cladding,** with no extra logic (changed 2026-12-18, when roofs could do it). A face against an attic space is clad above the roof, by its level's cladding, as that part is outside, and bare below the roof, inside the roof space (roofs.md, Phase 3). Attic rooms no longer show cladding settings.
- **Separate layers** for wall linings and cladding.
- **Weatherboards are described as measured from outside:** cover, thickness at a board's bottom edge, and thickness where its face goes under the next board. These can be measured without removing anything and are what the drawing needs, with no profile-specific calculation. Describing the board as sold (width, butt and tip thickness, lap) was rejected: its hidden dimensions can't be measured on an existing house, and each profile would need its own calculation of the visible shape. If quantities are wanted later, an optional board width can be added for counting boards alone, without a second source for the shape.

## Order

Built 2026-12-16: the schema (approved first), the model, the pieces and 2D plan with the layer, the 3D view with courses, the defaults editor and the test plan's values. Built 2026-12-17: profiled metal (corrugated iron), vertical as ribs and horizontal as courses, with its schema approved first. Flat sections come with the types that need them.

**Sheets are drawn as their face alone** (decided 2026-12-17). Corrugated iron was first drawn solid, back to the bottoms of its troughs, which closes the outline as a board's is. That gave vertical sheets about 30 triangles for every crest, all the way up the wall: 62,000 for the test plan, half again its whole scene. Drawing the face alone, seen from both sides, halves that, and is closer to the real thing, whose edges are wavy and as thin as the sheet. The faces of a section that meet at a shallow angle are shaded smoothly, so the wave looks round with 8 points to each crest.

## Known limits

- Room outlines meet at wall centrelines, so where an outdoor room with a different cladding (or none) meets a corner of the house, a sliver at the corner, up to half a wall's width plus the cladding's depth long, takes the cladding of the outside.
- Vertical sheets are set out from the start of each stretch, so their crests don't line up across walls in line.
- Corrugations far from the camera can show a moiré pattern, as each is much finer than a pixel there.
