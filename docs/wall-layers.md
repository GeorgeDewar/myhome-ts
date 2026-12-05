# Wall layers: lining, cladding and paint

How walls get their lining and cladding, and the surfaces that are painted. Discussed with the user on 2026-12-05. "Decided" items were agreed; the rest are proposed. Planned work is summarised in todo.md.

## Decided

- **A wall's width is its framing** (stud depth, such as 90 mm), with lining and cladding added outside it, as walls are built and specified. Changing a lining then leaves the structure where it is and moves the finished face, as relining a real wall does. Rejected: width as the finished thickness, with the framing left over, which would make framing sizes odd and change them silently whenever a lining changed.
- **Naming:** "lining" already means an opening's lining. Say "wall lining" and "opening lining" in the UI, nest the new setting as `interiorWall.lining`, and rename `defaults.lining` to `openingLining` (done 2026-12-05, as plan format 2).

## Proposed

- **The wall's line** stays at the centre of its width, which is now the framing's centre line. Finished faces needn't be equally far from it, as cladding is usually thicker than lining.
- **Entering finished sizes:** the editor accepts an overall thickness and works out the framing, and room sizes can be shown and entered to finished faces, as an existing house is measured.
- **Defaults, not an outside room:** `interiorWall` gets a lining (plan, building, level and room), `exteriorWall` a cladding (plan, building and level, and outdoor rooms such as verandahs), and a wall face can override either. Rejected: a room for the outside with negative area, as some home design software has: faces with no room against them are already exterior, and such a room would be awkward with several buildings, courtyards or a site boundary.
- **Named build-ups,** defined once in the plan like colours and referred to by ID: for example "10 mm plasterboard", "Lath and plaster", "Bevel-back weatherboard 180 × 18 on 20 mm cavity" and "Brick veneer, 50 mm cavity". Each lists its layers with thicknesses, ending in the finished surface. Weatherboards have a profile, board size, cover and direction.
- **Surfaces:** each wall face is split into surfaces, one for each stretch with a different room, or the outside, against it, as a long wall can have a hallway and a bedroom against it, or be partly under a verandah. Each surface has its own lining or cladding and paint. Today a face is one surface, found by probing a single point.
- **Paint** belongs to a surface's finished layer: a colour now, and a product and sheen later. Surfaces give the areas to paint, less openings. This replaces the wall face colours.
- **Openings:** the opening lining spans the framing and both layers; the hole in the framing is the rough opening.
- **Junctions:** where walls meet, the framing butts and each lining stops at the other wall's lining; a room's finished outline is its framing outline moved in by each face's lining.
- **Height:** lining from floor to ceiling, cladding from the foundation to the soffit; full height to start with, gables later.
- **Ceilings and floors** can later use the same named build-ups with room defaults.

## The test plan

Its walls use a made-up 100 mm default. The house has 90 mm framing and 10 mm plasterboard linings, and is mostly clad in weatherboards of unknown size, well over 10 mm overall. Until they're measured, the weatherboards get a placeholder thickness. The overall thickness at an exterior door or window, less 100 mm, gives the cladding.

## Order (proposed)

1. Framing width, named build-ups as defaults and face overrides, drawn in 2D and 3D, and the test plan's widths worked out.
2. Faces split into surfaces by room.
3. Paint on surfaces, with areas, replacing the wall face colours.
