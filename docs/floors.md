# Floors and ceilings

How levels are divided vertically, and how ceilings, joists, decking and floor coverings are described. Discussed with the user on 2026-12-08 and 2026-12-09. "Decided" items were agreed. Planned work is summarised in todo.md.

## Decided

- **A level's 0 is its bare structural floor surface:** the top of the decking or slab, before any covering. Opening heights (`distanceFromFloor`) and the ceiling height are measured from it. The heights in the user's plan were measured from the finished floor, so they need a one-off correction once coverings are set.
- **A level owns everything from its 0 up to the next level's 0:** its walls, its ceiling lining, the joists the ceiling hangs from, and the decking on those joists, which is the floor of the level above. Nothing of a level hangs below its 0, apart from items set into the floor, such as a floor socket. The structure under the ground floor belongs to a level below it, such as a subfloor level for a house on piles. Rejected: the floor structure belonging to the level above, hanging down from its 0, which made the ground floor a special case and left the decking below 0 whichever level owned the joists; and 0 at the top of the joists, which would make heights differ from the surface stood on.
- **totalHeight becomes optional,** worked out as the ceiling height plus the ceiling lining and the structure above (joists and decking). A set value overrides it; a larger value leaves a cavity, and a smaller one is reported by the plan check.
- **Roofs will belong to the building,** as separate roof planes, each naming a level for visibility, because a roof often crosses levels (rafters over a vaulted room and an attic, a single-storey wing). A room's ceiling will either be flat, under the joists, or follow the roof. Not needed yet.
- **Floor coverings:** none, carpet and vinyl to start with, set by room, sitting on top of 0.
- **A room can be lower than its level,** such as a garage about 100 mm down, with a room floor offset rather than a separate level. There is no step object: a doorway into the garage has its bottom at the house's 0, which is a step down on the garage side.
- **The structure above** (`structureAbove`) is what a level holds above its ceiling: `defaults.structureAbove`, a sibling of `ceiling`, with a `type` of `none` or `joists`, and the type's properties grouped under it, as for wall linings (approved 2026-12-09). Joists have a depth, width, centre spacing (`centreSpacing`, from one joist's centre to the next, not the gap between them), direction (degrees anticlockwise from the plan's x axis, 0 to 180) and colour, and decking with its own type (`none`, `particleboard` or `plywood`), thickness and colour. Between floors, it is joists and decking; below an attic, joists with no decking. A concrete slab could later be another type of structure above, held by a foundation level.
- **The ceiling lining** is `defaults.ceiling.lining`, with the same shape as `interiorWall.lining` (type `none` or `plasterboard`, and its thickness and colour). `ceiling.colour` stays the colour of the finish.
- **Rooms can override the ceiling height** (decided 2026-12-09). totalHeight is worked out from the level's ceiling height, never a room's. A lower room ceiling leaves a cavity below the structure above. A room whose ceiling height, ceiling lining and structure above don't fit within totalHeight is reported with a warning; the value is kept, not dropped, and the ceiling is drawn as high as it fits, as conflicting but valid values are elsewhere (overlapping opening items, openings clipped to their wall). The editors refuse a value that doesn't fit.
- **Rooms can override the structure above and the ceiling lining,** for example a different joist direction or no decking above part of a level. The worked-out totalHeight uses the level's values; a room whose structure above needs more depth than that is reported.

## Not yet decided

- Whether a concrete slab is held by a foundation level or is a special case of the ground level.
- How stairwells and other voids in a structure above are described.
- Choices for the structure above that follow rooms on the level above, such as plywood under an upstairs bathroom.
- **Reconsidering who owns the joists (2026-12-09):** where an attic overhangs the floor below to form eaves, there is no room on the lower level to give those joists, so the joists may need to be set by the room above, or by either. This work is on the `joists-above-floor` branch until that is settled.
