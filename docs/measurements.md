# Measurements

The approach, the order of the stages and the schema for stage 1 were agreed on 2026-12-26. Stage 1 and the first part of stage 2 are built; see as-built.md (Measurements) for how it works.

## What it's for

- **Knowing what is confirmed:** much of a plan's geometry starts out drawn by hand, traced from a floor plan, or imported from a program whose own figures may not have been confirmed.
- **Entering what a tape measures:** the distance between two finished surfaces, where walls are stored by the centre lines of their framing.
- **Noticing when a change contradicts a measurement.**
- **Knowing what is left to measure,** so the user can get to 100% without keeping track themselves. This matters most.

## The idea

A measurement is a fact about the house, stored separately from the walls: "west wall's face to east wall's face, 4,215 mm". Walls keep their positions as now, and the plan is compared with its measurements:

- **Holds:** the plan agrees, to within the measurement's tolerance (see Method and tolerance).
- **Broken:** something has moved, and the plan no longer agrees.

Whether a wall is confirmed is worked out, never stored. A wall that no measurement reaches is unconfirmed, so nothing that is drawn, traced or imported needs a flag.

## Working out what is left

The walls that share a line are one unknown: where that line is, across the plan or up it. Each measurement links two lines. Lines linked directly or through others are a group, fixed relative to each other.

- **A level is complete when all its lines in each direction are in one group,** so it needs one fewer measurement than it has lines, in each direction.
- **The test plan** has 15 lines one way and 14 the other on Floor 0, so it needs 27 measurements, and 15 and 13 on Floor 1. With two to line the floors up, that is 55 for the House, before openings and heights. That includes lines of virtual walls, which progress leaves out.
- **The next measurement to suggest** can be taken within a room, and goes out from the start corner (see Starting from a corner).
- **A measurement within a group is a cross-check.** When a loop of measurements is out by more than its tolerances added together, they can't all be right, so the difference and the measurements in it are shown. The difference can be shared among them (see Cross-checks and accuracy).

A room's measurement reaches only the faces of its walls, so linking across a wall needs the wall's thickness. This is the thickness of its core and what covers it, which usually comes from the defaults.

## Starting from a corner

The user decided on 2026-12-26 that measuring starts at a corner taken as correct, by default the top left one in the 2D plan, and that walls move away from it by default. The user approved the rest of this section the same day, and it is built.

- **The top left corner** is where two solid walls meet, one across the plan and one up it, with the smallest x and y added together. The corner of the box around the level won't do, as there may be no wall there: the test plan's conservatory sticks out above the house.
- **A wall is confirmed when measurements link it to the start corner.** Measurements taken elsewhere count once something links them to it.
- **The end linked to the corner stays still,** and the other end moves, with what is tied to it. The user can still choose the other. When neither end is linked, the group with the most lines stays, as in stage 1.
- **The next measurement** goes from a confirmed wall to an unconfirmed one, by the fewest steps from the corner, so that errors add up least, and in the room last measured where there is a choice.
- **The start corner is saved with the level** once something is measured, so that it doesn't jump when walls are added, and can be changed.
- **Virtual walls aren't counted,** unless solid ones carry on their line.
- **A measurement that the plan disagrees with confirms nothing,** and its walls aren't suggested again until the plan or the measurement is put right.
- **Each level has its own start corner.**

Tried on the test plan (2026-12-26): every line of solid walls can be reached from the corner by measuring within rooms, except the angled wall on Floor 1. It takes 26 measurements on Floor 0, 22 on Floor 1 and 2 in the Shed. The longest chain is 7 measurements, on Floor 0.

Schema, optional, on a level:

```json
"measurementStart": { "walls": ["dsSouthExtWall", "dsWestExtWall1"] }
```

## Cross-checks and accuracy

Agreed and built on 2026-12-27, after the user measured all of downstairs. It takes in the loops of stage 3.

- **Sharing a difference:** a measurement between walls that others already place offers to share the difference over all those that check each other. Each takes a share in proportion to the square of its tolerance, so equal ones share evenly (weighted least squares). Only walls move, in whole millimetres. The figures measured stay as entered, and the start corner stays still. This is the default even when the check is within its tolerance, as it makes every wall it checks more accurate.
- **Mistakes aren't shared:** when any measurement would end up out by more than its tolerance, the plan is left alone and the most doubtful one is named, to be measured again. With a single loop, there is no telling which it is.
- **Fitting all the walls (2026-12-29):** the report can move every measured wall to fit all the measurements at once, from the start corner. It was asked for after the user's checks showed framing to be 94 mm rather than 90, which put 26 of 31 measurements out. Unlike sharing one check's difference, it isn't refused when one would still be out, as the rest would have to be fitted by hand, one by one. One that the others clearly show to be a mistake (three times its tolerance, allowing for how well it is checked) is left out, so that it doesn't warp the rest, and is named. In a single loop there is no telling which is wrong, so they share it. A mistake in a measurement that nothing checks can't be found. Fitting works from the figures and not from where walls are, so correcting a figure and fitting again puts walls back where they would have been. An opening can end up elsewhere along its wall, as it keeps its distance from whichever end stays still; Undo puts everything back.
- **Wall thickness:** walls of one kind share a thickness, so checks through several of them that are all out the same way point to the thickness. The report shows the best estimate from all the measurements with how far out it could be (its likely error), and marks it when the plan's thickness is further away than that, from two checks or more. It doesn't change it.
- **Accuracy report:** how closely the measurements agree, the likely error of the least certain wall each way, whether wall thickness has been tested, and the most useful check to take next. It opens from the View menu, which the user found enough, without a button on the Measurement tool's card.
- **Suggesting checks:** once every line on a level is placed, the card suggests the check that reduces errors most, including through doorways and along outside steps, until none would reduce them by 3%. The card calls them optional, numbers them, and says what each would gain (2026-12-29). The total is those already taken and those still worth taking, working out each as if the ones before it had been taken, as many would tell the same thing. Skipping steps through this list without changing it, so the number shows how soon the first comes round again; one that could replace a skipped check isn't offered. It says it's good enough to stop once all those left, even ones skipped, wouldn't together bring the worst error down by 1 mm. Lines of sight keep 100 mm clear of door jambs and side walls.
- **Swiping across walls:** a swipe measures from the wall nearest its start to the one nearest its end, whatever is between. It first had to go through doorways only, but on a phone a doorway is too small to hit.

**Uneven walls** are left for later. The first idea was one setting for the whole plan, but unevenness may vary wall by wall, and the user is thinking about how to handle it. Until then the report says that it isn't allowed for.

Tried on the user's plan (2026-12-27), taking wall thicknesses as good to ±3 mm: the 27 measurements downstairs have one loop, which is out by 3 mm. The least certain wall is likely within ±5 mm across the plan, but ±13 mm up it, as six measurements in a row lead there, one of them ±10 mm. Measuring the 970 mm step in the outside west wall would bring that to about ±7 mm. With walls uneven by ±5 mm at each measurement, the last two are ±19 and ±12 mm.

## Method and tolerance

A measurement records how it was taken, with a tape measure or a laser, and its tolerance: how far the true distance could be from the figure, either way.

- **Laser:** ±3 mm (the user's choice).
- **Tape measure:** ±5 mm, for measuring across a room between finished walls with a retractable tape. The tape's own markings are good to a millimetre or two over that distance. The rest is in using it: reading it where it bends into the corner or adding the length of its case, sag, play in the hook, and not holding it quite level and square. A short distance, such as a doorway's width, can be measured more closely, and its tolerance set to suit.
- **Not recorded:** the tape's tolerance, as for a figure confirmed from memory or old notes.

These are built in. The defaults of the plan, a building or a level can set others for each method (`measurement.tape.tolerance` and `measurement.laser.tolerance`, 2026-12-29), to allow for the user's own equipment and skill, and apply to all measurements that don't set their own. Either can be changed on a measurement. The Measure tool starts with the method last used.

- **Placing walls** uses the exact figure. Where the plan is already within the tolerance, the walls can be left where they are, and that is what is offered first.
- **At least 1 mm is always allowed,** as wall positions are whole millimetres.

## Sizes that come from defaults

Many sizes are the same all over a house, such as wall thickness, lining thickness and the height of doorways, and measuring every one isn't worth it for everyone. So a default can itself be marked as measured, and a size is in one of three states:

- **Measured:** by a measurement of that item.
- **From a measured default:** the item doesn't set its own value, and the default it inherits is marked as measured.
- **Unconfirmed:** anything else, including an item with its own value that hasn't been measured, as it is known to differ from the default.

Rules:

- **A measured default is enough unless the user says otherwise.** For each kind of size, the user can choose to measure each one instead. Progress always gives the two apart, such as "12 measured, 16 from a measured default", so 100% doesn't hide what was assumed.
- **Changing a default's value removes its mark,** until it is confirmed again.
- **Measuring an item that turns out to differ** sets that item's own value and leaves the default alone.
- **It never applies to positions,** which have no defaults.

An opening without a height is 2.1 m now, a constant in the code (`DEFAULT_OPENING_HEIGHT_METRES`). It has to become a default before a measurement can back it, probably with doorways and windows apart. That belongs to stage 4.

## Using it

1. Choose Measure, then swipe or drag across a room in the direction to measure, click inside it to measure from the nearest wall, or click two faces. The plan's distance between the finished surfaces is shown.
2. Type what the tape or laser says, or confirm the figure shown. The method and tolerance are beside it, already filled in.
3. A ghost shows what will move. The walls of a group move together, and the side tied to the start corner stays still unless the user picks the other.

It has to work well on a phone, as that is what is at hand when measuring.

The swipe was added after the user tried it on a phone (2026-12-26). Many measurements are taken close to a wall, where a tap measured from that wall instead of along it, and the direction of a swipe leaves no doubt.

## Decisions

- **Dragging a confirmed wall warns but isn't blocked,** so alterations can be tried out. Confirmed walls are held still only while a new measurement is applied. The project brief's "lock confirmed measurements" is met this way.
- **Changing the thickness of a lining or cladding** marks the finished measurements it breaks and offers to refit the walls, but doesn't move them itself.
- **Dragging a wall snaps to its measurements** that the plan doesn't agree with, only while the Measurements layer is on (asked for on 2026-12-29). A drag moves only that wall and what is joined to it, whichever end of the measurement it is, and fits one measurement at a time. Choosing a wall to move in the measurement's panel also carries the walls measured from it, and Fit walls to measurements shares out differences and keeps the start corner, so those are better once walls have several measurements.
- **Existing plans start unconfirmed.** Figures already measured are confirmed as they stand, without being typed again.

- **A measurement that leaves an opening without room** offers to move the opening by as much as it takes, and to narrow it only if that isn't enough (decided and built 2026-12-27).

## Schema for stage 1

Measurements have since moved to the plan, with `distanceAlongWall` moved to the `from` face; see "Measurements in the plan".

An optional `measurements` array on a level, beside the `walls` they are between. It is an addition, so `formatVersion` stays as it is.

```json
"measurements": [
  {
    "id": "measurement1",
    "from": { "wall": "wall12", "face": "A" },
    "to": { "wall": "wall15", "face": "B" },
    "distance": 4215,
    "method": "laser",
    "tolerance": 3,
    "distanceAlongWall": 1200
  }
]
```

- **`id`** (required): unique among the plan's measurements.
- **`from`, `to`** (required): a wall's ID and which `face` of it, `A` or `B`. An optional `surface` is `finished` (the default: the outside of the lining or cladding) or `core` (the framing, for a wall measured while it is open). Both faces of one wall measure its thickness.
- **`distance`** (required): what was measured, a whole number of millimetres above zero.
- **`method`** (optional): `tape` or `laser`.
- **`tolerance`** (optional): millimetres either way, zero or more. Missing means the default for its method, or the tape's when no method is recorded.
- **`distanceAlongWall`** (optional): where it was taken, in millimetres from the start of the `from` wall. It places the dimension on the plan, and says where to measure between walls that aren't quite parallel.
- **`date` and `note`** (optional): when it was taken, and anything worth remembering, such as "above the skirting".

Marks on defaults come with stage 2, and measurements between levels and of openings with stages 2 and 4, each with its schema approved first.

## Measurements in the plan

The user approved the schema on 2026-12-29. **Built (2026-12-29):** the storage, with format 7. The app only makes and reads measurements straight between walls, on one level or, since 2026-12-31, on two levels of one building (see Between levels). A plan with any other kind opens without it, with a warning, and can't be saved from there, so that nothing is lost. Measurements are in one `measurements` array at the top of the plan, where they were in each level before, beside `fences`, so that they can be between buildings, to fences, between levels, and later to other outdoor structures.

```json
"measurements": [
  {
    "id": "measurement-h7pevp",
    "from": { "wall": "wall12", "face": "A", "distanceAlong": 1200 },
    "to": { "wall": "wall15", "face": "B" },
    "distance": 4215
  },
  {
    "id": "measurement-k2m9xd",
    "from": { "corner": [{ "wall": "wall12", "face": "A" }, { "wall": "wall20", "face": "A" }] },
    "to": { "fence": "northFence", "face": "B" },
    "distance": 6350
  },
  {
    "id": "measurement-q4t7ab",
    "from": { "corner": [{ "wall": "shed-wall1", "face": "A" }, { "wall": "shed-wall2", "face": "A" }] },
    "to": { "fence": "northFence", "end": "start" },
    "distance": 8120
  }
]
```

**Each end** (`from`, `to`) is one of these, told apart by its properties:

| End            | Properties                                 | What it is                                                                         |
| -------------- | ------------------------------------------ | ---------------------------------------------------------------------------------- |
| Wall face      | `wall`, `face`, `surface`, `distanceAlong` | The face as a whole, or the point `distanceAlong` it                               |
| End of a wall  | `wall`, `end`                              | The free end of a wall that stops in open space, as a flat face square to the wall |
| Fence face     | `fence`, `face`, `distanceAlong`           | The same for a side of a fence, half its width from its line                       |
| Corner         | `corner`: two wall faces                   | The point where the two faces meet, inside or outside                              |
| End of a fence | `fence`, `end`                             | The middle of the fence at its `start` or `end`                                    |
| Opening's side | `opening`, `side`, `surface`               | Its `left`, `right`, `head` or `bottom` (see Openings)                             |
| Floor          | `floor`, `surface`                         | Below an opening, on one side of its wall (see Openings)                           |

`distanceAlong` is in millimetres from the start of the wall or fence. It takes the place of the measurement's `distanceAlongWall`, so that either end can be a point (asked for by the user, to measure at an angle from a point on a wall).

**The ends say how it was measured,** so there is no separate type:

- **Point to point:** straight between them, at any angle. Points are corners, ends of fences and points along faces.
- **Point to a whole face:** the shortest distance to it, square to the face. To a parallel wall, this is straight across, as most measurements are now.
- **Whole face to whole face:** straight across, midway along where they face each other. They must be within 2° of parallel, as now.

The end of a wall counts as a whole face. The app offers it only where no other wall meets it, as elsewhere the end is inside the other wall and the corner is what can be touched.

All distances are level, not along sloping ground. An angle in degrees isn't recorded: 1° out is 87 mm at 5 m, so a second distance places a point much better.

**Which defaults** give a measurement its tolerance: those of the nearest scope that holds both ends, so the level's within a level, the building's between its levels, and otherwise the plan's.

**Unchanged:** `measurementStart` stays on each level. Which level a measurement is in is worked out from its walls, so progress and accuracy for a level count the same ones as before.

**Deleting** a wall, fence, level or building deletes the measurements taken to it, after asking, as deleting a wall does now.

**Format 7:** the upgrade moves each level's measurements to the plan in order, keeping their ids, and moves `distanceAlongWall` to the `from` face as `distanceAlong`. Older versions of the app would drop them, so the format version has to go up; they open such a plan but don't save it.

Another structure later only needs another kind of end, which is an addition to the format.

**Not settled:** lining up levels whose walls are flush needs a distance of zero, which isn't allowed. That is left for when lining up levels is designed.

**In the app,** `Plan.measurements` holds them, and `Level.measurements` works out those between the level's own walls.

**Next, in order:** record and show measurements to other buildings and fences, moving nothing; then move buildings and fences to fit; then accuracy, progress and suggestions for the site. The first also needs `planDistance` to go by the ends as above: it is now always square to the `from` wall, which differs by up to 0.06% where walls aren't quite parallel.

### Between levels

Built on 2026-12-31, at the user's request, to measure from the outside wall downstairs to the one upstairs that is set in from it.

- **Only walls that show can be measured to:** those of the level being shown and of the ghost level, in one building. Where walls of both are in the same place, a click takes the shown level's.
- **Clicking two walls** measures between the faces on the sides clicked. **Dragging** takes a wall of the ghost level only when it starts or ends on it and on no wall of the shown level, so that showing the ghost level doesn't change other measurements. Two outside walls are measured between their outside faces, where both can be reached; other walls between the faces towards each other.
- **Two walls of the ghost level** can't be measured between, as that measurement would belong to the other level.
- **Nothing moves to fit one:** it is only compared with the plan, until lining up levels is designed. A level can be moved as a whole by hand.
- **It isn't part of either level's progress or accuracy.** Its tolerance comes from the building's defaults, or the plan's.
- **It shows on either of its levels while the other is the ghost level,** and is listed under its building in the hierarchy, in Measurements between levels.

## Openings

The user approved the schema and the order on 2027-01-02. **Built (2027-01-02):** widths, positions along walls, heights and heights above the floor, and suggesting which opening to measure next.

- **An end of a measurement can be a side of an opening,** `{ "opening": "frontDoor", "side": "left" }`. Left and right go by the wall's direction, viewed from face A, as for linings. Its surface is the inside of the lining, which is the edge of the opening's own size, or `core`, the framing around the lining. It is an addition, so the format version stays as it is: older versions of the app open such a plan, but don't save it.
- **Two sides of one opening** measure its width. **A side and a wall's face, or another opening's side,** measure where it is. Both openings have to be in one wall, and the wall on their level and square to it.
- **Walls never move to fit an opening.** A position moves the opening and keeps its width, unless its other side is already placed, when its width changes. A width keeps a side that is placed still, and otherwise the middle. Openings measured from one that moves go with it.
- **Moving walls warns** when it would put a measured opening out by more than its tolerance, in the measurement's panel and in the accuracy report.
- **Everything about one opening is measured together,** in its own panel, as that is how it is done in the house (asked for on 2027-01-02). Each figure is still a measurement of its own, and saving them is one change. The side from the nearest corner is fitted before the width, so that the side placed stays. Blank figures leave the opening unfinished. Each has its own method and tolerance, starting as the width's, as a side 35 mm from a wall is too close for a laser and can be measured better than usual with a tape. Sides go by what they are measured from, such as the garage's wall, and never by left or right, which depend on which way the wall is faced (both after trying it in the house).
- **The panel is a table with a diagram** (chosen from mock-ups on 2027-01-02, as notes and settings around each field were cluttered): a row for each figure, with what was measured, the plan's figure, and the method and tolerance. What a side or height is measured from is under its name, with a link to change it: to the other wall, or to the options for the floor. On a desktop the diagram is beside the table and the methods always show. On a phone it is above, and tapping a method opens its options under the row, one row at a time. Each row ends with whether to update the plan, after the method, as With means measured with and not updated with. The diagram shows an arched top, with the width and height inside the opening, where they are measured.
- **Each figure that differs from the plan can be fitted or not,** with a tick box (decided 2027-01-02). It is ticked at first even within the tolerance, as what was measured is better than an estimate, and no walls move. Left unticked, what was measured is still saved, and an opening that the plan disagrees with is suggested again last. Opening the panel again leaves a saved figure unticked if the plan agrees with it, so that saving something else doesn't undo that choice. The box is grayed out where there is no difference, and for a figure whose distance other measurements already fix, as fitting it would put those out.
- **Distances to an opening often end in half a millimetre,** and count as matching (left so on 2027-01-02). Walls are placed by their centreline, so the face of one with an odd thickness, such as 95 mm, is at a half, while openings are placed in whole millimetres. Placing openings by an edge instead of their centre wouldn't help, but allowing halves in `distanceAlongWall` would.
- **A low number waits for a pause in typing** (chosen by the user on 2027-01-02, in the panels for openings and for walls). One under half the plan's figure may be the first digits of a longer one, so it counts once typing stops for 0.7 seconds, or on leaving the field. Before, it was ignored for as long as its field was in use.
- **The floor is a place to measure from,** `{ "floor": "A" }`, directly below the opening on one side of its wall, as floors either side can differ. Its surface is the top of the floor covering, or `core`, the structural floor. Openings' heights in the plan stay from the structural floor.
- **The height above the floor is only asked for where it matters** (decided 2027-01-02): for windows, and doorways whose bottom isn't level with the structural floor on the side measured. A floor covering makes no difference. A doorway at floor level on either side is measured from that side, as from the garage for one down at the garage's floor, and its height goes from the floor to its head. A link adds the height above the floor to any other.
- **An opening is measured** once both of its sides are placed from walls, and its head and bottom from the floor. Openings in walls that meet no others squarely aren't counted.
- **Suggestions have a type,** chosen on the progress card and remembered by the device: walls, openings, checks, or everything, which is those in that order. The count is of the type chosen, and checks are never part of a percentage. Any can still be measured by hand. Openings go clockwise round the room last measured in, and then to the nearest in another. Those that the plan disagrees with come last.
- **Heights aren't drawn in the 2D plan,** as they can't be seen from above. They are in the plan's hierarchy.
- **Swiping along a wall from an opening** measures from its near side. Only a swipe that starts or ends on the opening itself does so, as one beside a wall is for measuring across the room.
- **From outside,** a corner is measured to its outermost surface, as that is what can be reached.

**Next:**

- **Measured defaults** (see Sizes that come from defaults), to avoid measuring every doorway.
- **Architraves** aren't in the plan, so a measurement to the outer edge of one can't be recorded.

## Stages

1. **Record and place (built):** the Measure tool, moving walls to fit, measurements on the 2D plan, and editing and deleting them.
2. **Progress:**
   - **From the start corner (built):** walls coloured by whether they are confirmed, a percentage for each level, and the next measurement to take.
   - **Next:** defaults marked as measured, and lining up one level with another.
3. **Checking:** broken measurements, with putting the wall back or removing the measurement, and loops that don't add up.
4. **Openings and heights** (openings built; see Openings): positions, widths, heights and sills of openings, and ceiling heights. The House has 56 openings, so this could be more measuring than its walls, which is where measured defaults help most. Ceiling heights aren't counted. When moving walls to fit a measurement would move or narrow an opening beyond the tolerance of its own measured position or size, a further warning has to say so (asked for on 2026-12-27). Built on 2027-01-02.

Later: walls at an angle (one on Floor 1), and diagonals to check that rooms are square.

## Found in stage 1

- **Moving a group** has its own code (`fitToMeasurement`), as `planLineMove` moves one line and carries only walls whose ends are at exactly the same position.
- **Walls at an angle:** one that shares a corner with a wall square to the moving one, as by the user's Master Bedroom, follows the corner and turns a little (built 2026-12-29). Before that, moving the wall was refused, as sliding the angled wall along its own line would take it off the corner. It is still refused where only the two of them meet, as nothing says which should turn.
- **Virtual walls nearly in line:** the test plan's verandah carries on the line of the house's north wall, but 5 mm off it. Moving only the house's wall put a step in the lower roof's outline, and the roof couldn't be drawn. So a virtual wall goes with a wall it carries on to within 10 mm. Dragging a wall doesn't do this yet, so it can still lose the roof.
- **Other levels stay where they are,** so moving an outside wall can leave the wall above it out of line, until levels can be lined up in stage 2.
- **Reversing or merging walls** isn't in the app. When it is, measurements have to keep the right faces.

## Questions

- **Weatherboards slope,** so where is an outside measurement taken to? Decided: the outermost point of the boards.
- **Do virtual walls count towards progress?** Decided: no, as they often mark an edge that can't be touched with a tape.
- **How a level's walls line up with the level below:** measured at a stairwell or an outside wall, or accepted as in line.
