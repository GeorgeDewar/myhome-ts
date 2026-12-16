# Wall layers: lining, cladding and paint

How walls get their lining and cladding, and the surfaces that are painted. Discussed with the user on 2026-12-05. "Decided" items were agreed; the rest are proposed. Planned work is summarised in todo.md.

## Decided

- **A wall's width is its framing** (stud depth, such as 90 mm), with lining and cladding added outside it, as walls are built and specified. Changing a lining then leaves the structure where it is and moves the finished face, as relining a real wall does. Rejected: width as the finished thickness, with the framing left over, which would make framing sizes odd and change them silently whenever a lining changed.
- **Naming:** "lining" already means an opening's lining. Say "wall lining" and "opening lining" in the UI, nest the new setting as `interiorWall.lining`, and rename `defaults.lining` to `openingLining` (done 2026-12-05, as plan format 2).

- **Types, not named build-ups.** A wall has a `type` for its core (its structure), such as `timberFramed`, and a wall lining has a `type`, such as `plasterboard` or `none`. The type decides which other properties apply, as for opening items, so later types can have their own (stud spacing for timber framing, reinforcement for concrete, profile and cover for weatherboards). Named build-ups, defined once like colours, were rejected for now: the defaults already let a value be changed in one place. (Decided 2026-12-06.)
- **Every wall states its type,** so that the schema can check its properties against it; a type-specific property never changes meaning because an inherited type changed. Changing a wall's type discards the properties that don't belong to the new type. Wall faces can't override the lining yet: rooms set it, and each stretch of a face takes the lining of the room it is in, so room defaults are right even where a face spans several rooms. Wall faces' own settings (`faceA` and `faceB`, with a colour and whether the face is exterior) were removed from the format too, as nothing in the app set them (so the upgrade needn't remove any): overrides for a whole face or one room's stretch of it return with surfaces, as a whole, along with room IDs to key them by. (Decided 2026-12-06.)
- **Defaults are grouped by type,** as one scope can hold values for walls or linings of different types: `defaults.wall.timberFramed.width` and `.colour`, and `defaults.interiorWall.lining.plasterboard.thickness` and `.colour`. Width, thickness and colour are all under the type, as their defaults differ by type. The lining's type is itself inherited (plan, building, level and room), which is how a room such as a garage has none. On a wall, the type's properties sit beside `type` directly.
- **Lookup:** a wall's width or colour is its own, then the nearest scope's value for its type, then the type's built-in (timber framing 90 mm). A face's lining, for the stretch against each room, is that room's inherited lining type, with each value from the nearest scope that sets it for that type, then the built-in (plasterboard 10 mm). The built-in lining type is none, so plans don't change shape until a lining is chosen.
- **Colours:** a type's colour is the bare material's (framing, plasterboard), shown where nothing covers it, such as when linings are hidden. The finish (paint) stays separate as the existing `interiorWall.colour`, as unlined walls can be painted and paint changes independently of the lining. Wallpaper and textures may later go in the colour library, so that any colour can be one.
- **Format 3** adds `"type": "timberFramed"` to every wall and moves `wall.width` to `wall.timberFramed.width` in each scope. The built-in width changes from the made-up 100 mm to 90 mm; plans that relied on it would change, but the user's plan, the only one, sets its own.
- **Scope for now:** timber framing and plasterboard (or none) on interior faces only. Cladding, other core types, an explicit "bare" finish (so that, say, a brick wall doesn't inherit the house's paint), several layers within a lining (battens, cavities) and patterns come later.

## Proposed

- **The wall's line** stays at the centre of its width, which is now the framing's centre line. Finished faces needn't be equally far from it, as cladding is usually thicker than lining.
- **Entering finished sizes:** the editor accepts an overall thickness and works out the framing, and room sizes can be shown and entered to finished faces, as an existing house is measured.
- **Defaults, not an outside room:** `interiorWall` gets a lining (plan, building, level and room), `exteriorWall` a cladding (plan, building and level, and outdoor rooms such as verandahs), and a wall face can override either. Rejected: a room for the outside with negative area, as some home design software has: faces with no room against them are already exterior, and such a room would be awkward with several buildings, courtyards or a site boundary.
- **Drawing:** each lined face gets a band of its thickness beside the framing, trimmed to the room so that linings meet at corners, in 2D and 3D (floor to ceiling, with holes for openings). A Layers option hides linings, showing the framing in its colour. Lined faces show their finish colour.
- **Surfaces:** each wall face is split into surfaces, one for each stretch with a different room, or the outside, against it, as a long wall can have a hallway and a bedroom against it, or be partly under a verandah. Each surface has its own lining or cladding and paint. Today a face is one surface, found by probing a single point.
- **Paint** belongs to a surface's finish: a colour now, and a product and sheen later. Surfaces give the areas to paint, less openings.
- **Openings:** the opening lining spans the framing and both layers; the hole in the framing is the rough opening. Door hinges sit at the finished face.
- **Junctions:** where walls meet, the framing butts and each lining stops at the other wall's lining; a room's finished outline is its framing outline moved in by each face's lining.
- **Height:** lining from floor to ceiling, cladding from the foundation to the soffit; full height to start with, gables later.
- **Ceilings and floors** can later use the same approach, with room defaults.

## The test plan

Its walls used a made-up 100 mm default. The house has 90 mm framing and 10 mm plasterboard linings, and is mostly clad in weatherboards of unknown size, well over 10 mm overall. Until they're measured, the weatherboards get a placeholder thickness. The overall thickness at an exterior door or window, less 100 mm, gives the cladding.

## Order

1. Wall linings (built 2026-12-06): the schema (approved first), model, format 3 upgrade and defaults editor; drawing in 2D and 3D with the Layers option; opening reveals to the finished faces. The test plan has 90 mm framing and 10 mm plasterboard, with the Shed unlined. Built as proposed under Drawing, Openings (reveals and hinges) and Junctions, with linings full height; see as-built.md.
2. Cladding (weatherboards built 2026-12-16): see cladding.md and as-built.md.
3. Faces split into surfaces by room.
4. Paint on surfaces, with areas, replacing the wall face colours.
