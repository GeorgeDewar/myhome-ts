# Ids and names

The principles, and that ids are unique per type, were settled with the user on 2026-12-26. All of it is built except merging (`src/model/ids.ts`, `itemNames.ts`, `json/upgradeIds.ts` and `src/gui/NameDialog.tsx`).

## Principles

- **Everything that can be referred to has an id,** unique among items of its type in the whole plan. A room and a building can both be `shed`, but two rooms can't both be `closet`, even on different levels. Ceiling and wall lights count as one type, as do the doors, windows and posts in openings. References always say what type they point to, so ids needn't be unique across types; they are unique across levels and buildings so that an item can move, or be matched when merging, without its id changing.
- **An item given a name when it is created gets its id from the name:** Family Room becomes `family-room`, with `-2` and so on added if that is taken.
- **An item created without a name gets a generated id:** its type and six random characters, such as `wall-7k2m9x`. Random characters mean that two devices adding walls at the same time don't both make `wall10`.
- **Changing a name never changes the id.** Nor does adding one later.
- **An id can be changed,** as an option for those who read the JSON. It is under Advanced in the item's properties, and every reference to it is updated.
- **Names needn't be unique.** Items without a name are described by where they are, which is worked out when shown and never stored.

## Each type of item

| Item                               | Name                      | Id when created                | Shown as, without a name             |
| ---------------------------------- | ------------------------- | ------------------------------ | ------------------------------------ |
| Building                           | Required                  | From its name                  |                                      |
| Level                              | Required                  | From its name                  |                                      |
| Room                               | Required                  | From its name                  |                                      |
| Roof                               | Required                  | From its name                  |                                      |
| Colour                             | Required                  | From its name                  |                                      |
| Wall                               | Optional                  | `wall-…`                       | Wall between Lounge and Hallway      |
| Opening                            | Optional                  | `opening-…`                    | Door from Hallway to Lounge          |
| Fence                              | Optional                  | `fence-…`                      | Fence 2                              |
| Ceiling or wall light              | Optional                  | `light-…`                      | Ceiling light in Kitchen             |
| Measurement                        | None; it has a note       | `measurement-…`                | Its room and the walls it is between |
| Door, window or post in an opening | None; its opening has one | `door-…`, `window-…`, `post-…` | Window 2 in Lounge front window      |

- **Items without either:** the plan itself (known by its file or repository), roof edges and a room's list of walls (which point to walls), panes and glazing bars, defaults, and the map position.
- **Walls formed by a roof's edges** aren't saved, and keep ids that are worked out, such as `lower-roof.wall30`. Ids can't contain a full stop, so these can't clash with a saved one.
- **Schedule marks** (D01, W12) are separate from ids and names. See schedules.md.

## Naming when creating

Buildings, levels and colours ask for a name. Rooms and roofs do too, in one dialog that both use:

- **Name** starts empty, and is needed before Add can be pressed.
- **ID** fills itself in from the name as it is typed, marked Auto, with Edit to type another, as in the Colours dialog.
- **Cancel** goes back to the areas picked, so that they aren't lost.

**Rooms:** the Room tool picks areas, where it used to add a room at each tap:

1. Tap an area to pick it, and tap others to add them. Most rooms are one area; the conservatory is two. Tapping a picked area leaves it out.
2. Press Add room in the hint bar. It is available while the areas join up without holes.
3. Name the room. The tool stays active for the next one.

Areas that a room already covers can't be picked. The first tap picks one area, unlike the Roof tool's, which picks everything the walls enclose.

**Roofs:** areas are picked as before, and Add roof opens the dialog.

## References

- A roof's `level` is the level's id; before format 6 it was its number. The number only gives the order of the levels.
- Links and bookmarks give the level's id (`level=floor-1`). Older ones, with the building's name and level number (`level=House:1`), still open.
- Rooms, roof edges and measurements refer to walls by id, as before.

## Merging

Items are matched by id when two devices' changes are merged (plan-storage.md). Two items added separately can still have the same id if they were given the same name, such as two rooms both named Office. The one merged in later then gets a new id, with its references updated.

## Schema

`formatVersion` went from 5 to 6, as existing plans have to be rewritten.

A new definition, used for every id below:

```json
"id": {
  "type": "string",
  "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]*$",
  "description": "Unique among the ids of items of the same type in the plan"
}
```

| Object                                                                  | Change                                                                                                                |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Building                                                                | Add `id`, required                                                                                                    |
| Level                                                                   | Add `id`, required                                                                                                    |
| Room                                                                    | Add `id`, required                                                                                                    |
| Standard door, sliding door, window and post in an opening's `contents` | Add `id`, required                                                                                                    |
| Wall, opening, fence, ceiling light, wall light                         | `id` uses the definition; add `name`, an optional string                                                              |
| Roof                                                                    | `id` uses the definition; `level` changes from an integer to a string: "ID of the level whose walls the roof sits on" |
| Measurement                                                             | `id` uses the definition                                                                                              |
| Colour                                                                  | No change                                                                                                             |

JSON Schema can't check that ids are unique for each type across the plan, so loading does, keeping the first and leaving out the rest with a warning. Building names, and the names of a building's levels, no longer have to be unique.

## Upgrading existing plans

- **Existing ids stay,** unless they clash. In the user's plan the only clashes are the shed's `wall1` and `roof1`, which become `wall1-2` and `roof1-2`.
- **Buildings, levels and rooms get ids from their names,** in that order: `house`, `floor-0`, `lounge`, `closet` to `closet-5`. The shed and its room are both `shed`. Apostrophes are dropped, so Sophie's Room is `sophies-room`.
- **Doors, windows and posts get ids worked out from their opening's id and their place in it,** in the same form as generated ones. They aren't random, so that two copies of a plan upgraded separately still match.
- **Ids that were chosen by hand become names too:** `loungeFrontWindow` is named Lounge front window. `ds`, `us`, `Ext`, `Int` and `Dbl` are written out, and a part that matches a room's name is spelled as the room is. This names 22 walls, 53 openings and 5 fences. Ids such as `wall10`, `window23` and `door18` don't give names.
