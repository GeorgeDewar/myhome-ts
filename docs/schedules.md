# Schedules

Proposed 2026-12-21; nothing here is agreed yet. Open questions are at the end.

A schedule is a table of one kind of item in the plan, one row per item and one column per property, as architects and builders use them: a room schedule, a door schedule, a window schedule. Schedules are shown in the app and exported as Excel workbooks or CSV files. "Schedule" is the usual term in the trade, so the menus use it ("Door schedule"), with "list" only in descriptions.

## What it's for

- **Seeing the plan as a whole:** every window and its size at once, to check the measurements or spot one entered wrongly. Sorting by width puts the odd one out at the top or bottom.
- **Getting quotes and ordering:** a window or door schedule for a joiner, with sizes, types, handing and colours.
- **Energy and code calculations:** the glazing area of each room and which way it faces (for H1 energy calculations), and the glass and openable areas against the floor area (for G7 natural light, 10% of the floor area, and G4 ventilation, 5%). The project brief plans for thermal calculations and health checks, which can build on this.
- **Insurance, valuation and selling:** room areas and the total floor area.

## Where it lives

**A third view beside 2D Plan and 3D View** (proposed), a "Schedules" tab, reached from View → Schedules or the tab itself. It uses the full width of the view, as a table needs. A drop-down at the top chooses the schedule, as the Layers panel's presets drop-down does. This adds no dialog and one menu item. `App` already keeps a list of views (`ViewDescriptor`), so this would be another kind of view.

Alternatives considered:

- **A dialog:** it would cover the plan, and the app tries to keep dialogs few.
- **A panel docked under the 2D plan:** both would show at once, but both would be cramped, and it would need its own layout handling. It could come later, as a "show beside the plan" option, if switching tabs turns out to be tiresome.

The table works with the other views as the plan tree does:

- Clicking a row selects the item, which is highlighted in the 2D and 3D views when they are shown. Selecting an item elsewhere highlights its row and scrolls to it.
- Double-clicking a row, or Enter, opens the item's editor: the property window for a room, the opening editor with the item selected for a door or window. The context menu is the item's usual one.
- Ctrl-click and Shift-click select several rows. Several doors or windows in the opening editor can then be edited together, as the editor already allows for items in one opening. Doing this across openings would be a later change to the editor.
- The table updates as the plan changes, including undo and redo.

On a phone, the tab becomes a full-screen page from the menu. The table scrolls sideways with the first column (the mark or name) fixed. Tapping a row selects the item and a double tap edits it, as in the other views.

## Using the table

- **Sorting:** click a column heading to sort by it; click again to reverse. The default order is building, level, then the item's position in the plan.
- **Filtering:** a Building and Level drop-down, defaulting to All, plus a search box that matches any text column. Filters for a single column can come later.
- **Columns:** each schedule has a default set. A Columns… menu shows or hides the others and drags them into order. Kept settings are covered under Saving settings below.
- **Totals:** a footer row adds up the columns where a sum makes sense (areas, counts, lengths), and counts the rows.
- **Grouping identical items** (a drop-down: "Each item" or "Grouped"): grouped, rows with the same values in the shown columns become one row with a count, such as "4 × awning 1200 × 900". This is the form joiners and suppliers want. A grouped row expands to show its items.
- **Inherited values** show the value resolved through the defaults. Values that come from defaults are in the editors' placeholder grey, and values set on the item are in normal text, so the table also shows which windows set their own sash colour, say. Exports have the values only.
- **Copy:** Ctrl+C copies the selected rows, or all of them with nothing selected, as tab-separated text with the headings. It pastes into Excel or Google Sheets as cells. This costs little and is often quicker than exporting.
- **Warnings:** a row whose item has a problem, such as unsupported joists, shows the same warning sign as the 2D plan.

## Units and numbers

- Lengths are in millimetres, areas in m² to two decimal places, and volumes in m³ to one decimal place. The unit goes in the heading ("Width (mm)"), not in each cell, so exported numbers stay numbers.
- Dimensions are whole millimetres as stored. Computed areas are rounded only for display: exports keep full precision in Excel, formatted to two places, and two places in CSV.
- Sizes are separate width and height columns, so each can be sorted and summed. A combined "1200 × 900" column is an extra column, off by default.

## Identifying items: marks

Schedules usually give each door and window a mark, such as D01 or W12, which also goes on drawings. In the plan, though, doors and windows have only an ID, which is generated and not meant to be read (ids-and-names.md); the opening they are in can have a name.

Proposed:

1. **Phase 1:** marks are worked out when shown: W and D numbered by building, level, then along the walls in plan order. Each row also shows its opening's name, or where it is, and the item's place in it ("Lounge front window, 2 of 3"). Worked-out marks change when items are added or removed, so the schedule says so in a note.
2. **Later:** an optional stored `mark` on doors and windows (a schema change, for approval), which the opening editor can set and a "Number marks" action can fill in. Stored marks would then come before worked-out ones.

## The first schedules

Proposed for phase 1: rooms, doors and windows. Each column marked * is on by default.

### Rooms

- Building, Level*, Name*
- Kind: indoor, outdoor or attic*
- Floor area (m²)*: by default the finished floor area inside the wall linings. The outline less the framing and linings of its walls, using the same clipping as `wallLiningPieces`. Other measures would be extra columns: the area to the wall centrelines (the room's outline as stored), and to the inside of the framing.
- Perimeter (m), measured on the finished faces
- Ceiling height (mm)*, Volume (m³)
- Floor offset (mm), when lowered
- Floor structure (joists, slab or none), ceiling lining, wall lining
- Wall area to paint (m²): the finished wall faces up to the ceiling, less openings
- Doors, Windows: counts*
- Glass area (m²)* and glass as a percentage of floor area*
- Openable area (m²): awning sashes and doors to outside. Its percentage of floor area is an extra column. Openable area depends on how far an awning opens, which isn't modelled; the whole sash is counted for now and the heading says so.
- Interior wall, ceiling and trim colours

The footer totals the floor area, by kind, so the indoor area isn't inflated by verandahs.

### Doors

- Mark*, Building, Level*, Opening (ID)
- Between*: the rooms on each side, named as the opening editor names faces ("Lounge / Hall", "Kitchen / Outside")
- Kind*: hinged or sliding (from `StandardDoor` and `SlidingDoor`)
- Leaf width and height (mm)*, Thickness (mm)
- Handing*: hinge side and swing, as left or right, in or out, seen from the outside, or from face A between two rooms. How handing is described varies by country and trade, so this needs agreeing (see open questions).
- Glazed, Lites
- Exterior: yes when either face is exterior*
- Colour of each face and the edges
- Opening clear width and height (mm), and the rough opening: the hole in the framing, the clear size plus the linings, which a builder needs when replacing a door
- Lining thickness and colour

### Windows

- Mark*, Building, Level*, Opening (ID), Room*: the room against its interior face
- Facing*: the compass direction of the exterior face (N, NE, …), and the bearing in degrees as an extra column. This needs the plan's georeference, and is blank without one.
- Type*: awning, fixed or direct
- Width and height (mm)*
- Sill height and head height (mm)*: from the floor to the bottom and the top of the window
- Lites*
- Glass area (m²)*: inside the sash, or the whole window for direct glazing, less glazing bars
- Sash width, depth and colour; glazing bar width
- Opening clear size and rough opening, as for doors
- Lining thickness and colour

Glass type (single or double glazing, low-E) and frame material are not modelled. They are needed for energy calculations, so they're natural next properties for windows, but they are not part of this design.

## Later schedules

Each one reuses the same table and exports:

- **Openings:** one row per opening, with its contents summarised, for openings with no items yet or posts.
- **Walls:** length, height, area, framing, lining, cladding, interior or exterior.
- **Roofs:** roofing area (on the slope), pitch, and lengths of gutter, fascia, ridge and hip.
- **Colours (a paint schedule):** each colour, where it is used and the areas painted, from `colourUses`.
- **Fences:** length, height and colour.
- **Quantities (take-offs):** cladding and lining areas, sheet counts, and framing lengths and stud counts from `wallFraming`. This is a different kind of schedule, by material rather than by item, and would be designed separately.

## Exporting

An Export button on the schedule view offers:

- **Excel workbook (.xlsx):** the schedule shown, or "All schedules", with one sheet each. Numbers are stored as numbers with their formats, headings are bold, the heading row is frozen, columns are sized to fit, and autofilter is on. A first sheet gives the plan's name, the date and the filters applied.
- **CSV (.csv):** the schedule shown, as filtered and sorted, with the columns shown.
  - UTF-8 with a byte-order mark, so that Excel reads macrons (Māori room names) correctly.
  - Quoted as RFC 4180 describes. Decimal points are always ".".
  - A text cell starting with `=`, `+`, `-` or `@` gets a leading `'`, so that a room named "=SUM(…)" can't run as a formula when opened.
- File names follow the plan, such as `McKeefry door schedule 2026-12-21.xlsx`. They are saved as downloads, or through the save dialog in the desktop app.

The .xlsx files would be written by our own small writer: an .xlsx file is a zip of a few XML files, and `fflate`, already used for plan files, makes the zip. Loaded only when exporting, it would add a few kilobytes. The alternatives:

- **SheetJS:** its npm package is years out of date, and current versions come only from its own site.
- **ExcelJS:** about 1 MB, for formatting we don't need.

Reading spreadsheets back in (editing in Excel and importing) is not proposed.

## Saving settings

Column choices, order, sorting and grouping for each schedule are kept in local storage, as layer presets are, with named presets per schedule if wanted. This works with every plan, but not on other devices. Keeping them in the plan would need a schema change, and could follow if schedules are shared with others.

## How it's built

- **`src/model/schedules/`**, with no React, so that the table, the exports and tests share it:
  - A registry of schedules. Each lists its rows (the items, with their building and level) and its columns.
  - Each column has an id, a label, a unit, a kind (text, number, area, count), a format, whether it is shown by default, whether it is totalled, and a function giving its value and, for inherited settings, its source (`resolveSetting` already gives both for opening settings).
  - Like the opening settings registry (`openingSettings.ts`).
- **New measurements** go in `src/model/geom/` with tests:
  - room areas and perimeters on the finished faces
  - glass areas
  - the rough opening
  - compass directions from the georeference
- **`src/gui/ScheduleView.tsx`:** the table, with its own CSS following the plan tree's and property windows' styles. With a few hundred rows at most, it needs no virtual scrolling.
- **`src/export/`:** `csv.ts` and `xlsx.ts`, taking a schedule's rows and columns, tested by reading the results back (the xlsx with `unzip` in a Node test, as plan files are).

## Phases

1. **First:**
   - The model layer and the room, door and window schedules, with default columns
   - The Schedules view: sorting, Building and Level filters, totals, selection kept in step, editing
   - Copying, and CSV and Excel export
2. **Next:**
   - Choosing columns
   - Grouping identical items
   - Search
   - Saved settings
   - The openings, walls, roofs, colours and fences schedules
   - Stored marks
3. **Later, each to be designed:**
   - Editing values in the table, through `PlanEditor`, such as renaming rooms or changing many windows' colours at once
   - Quantities
   - Checks against G7 and G4, shown as warnings in the room schedule
   - Printing
   - Comparing design alternatives, once they exist

## Open questions

- A Schedules tab beside the 2D and 3D views, or a panel beside the plan?
- Worked-out marks first, with stored marks later? Or stored marks from the start, with the schema change that needs?
- Which floor area by default: finished (inside the linings), inside the framing, or to the centrelines?
- How door handing should be written: left or right, in or out, seen from outside; or another convention the user's joiner uses?
- Rooms, doors and windows first, or a different first set?
- Should settings and presets stay in local storage, as layer presets do?
