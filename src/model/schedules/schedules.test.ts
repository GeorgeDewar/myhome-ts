import { describe, expect, it } from "vitest";
import type { JsonPlan } from "../json/Document";
import { Plan } from "../Plan";
import { schedules } from ".";
import { cellText, scheduleTable, sortedRows, type ScheduleId } from "./schedule";
import type { WallRow } from "./wallSchedule";

const wall = (id: string, start: [number, number], end: [number, number], extra: object = {}) => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...extra,
});
const refs = (...ids: string[]) => ids.map((ref) => ({ ref }));
const square = { widthTop: 50, widthRight: 50, widthBottom: 50, widthLeft: 50 };

// Up the plan is north. A lounge 4 m wide and a garage 3 m wide, side by side with 100 mm walls lined 10 mm thick, both
// 3 m deep, with the garage's floor 100 mm lower. The front (south) wall faces outside with its face A.
const house = (extra: object = {}): Plan =>
  Plan.fromJson({
    formatVersion: 6,
    georeference: { latitude: -41, longitude: 174, bearing: 0 },
    defaults: {
      wall: { timberFramed: { width: 100 } },
      interiorWall: { lining: { type: "plasterboard" } },
      ceiling: { height: 2400, lining: { type: "plasterboard" } },
      window: { sash: square },
    },
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            walls: [
              wall("north", [7000, 0], [0, 0]),
              wall("west", [0, 0], [0, 3000]),
              wall("south", [0, 3000], [7000, 3000], {
                openings: [
                  {
                    id: "side",
                    distanceAlongWall: 5500,
                    width: 1000,
                    height: 1000,
                    distanceFromFloor: 900,
                    contents: [{ id: "small", type: "Window", windowType: "direct" }],
                  },
                  {
                    id: "front",
                    name: "Front windows",
                    distanceAlongWall: 2000,
                    width: 2000,
                    height: 1200,
                    distanceFromFloor: 800,
                    contents: [
                      { id: "right", type: "Window", windowType: "fixed", x: 1000, width: 1000 },
                      {
                        id: "left",
                        type: "Window",
                        windowType: "awning",
                        x: 0,
                        width: 1000,
                        lites: { columns: 2 },
                        glazingBars: { width: 20 },
                      },
                    ],
                  },
                ],
              }),
              wall("east", [7000, 0], [7000, 3000], {
                openings: [
                  {
                    id: "back",
                    distanceAlongWall: 1500,
                    width: 800,
                    height: 2000,
                    contents: [{ id: "backDoor", type: "StandardDoor", hingeSide: "left", swingDirection: "out" }],
                  },
                ],
              }),
              wall("middle", [4000, 0], [4000, 3000], {
                openings: [
                  {
                    id: "between",
                    distanceAlongWall: 1500,
                    width: 800,
                    height: 2000,
                    contents: [{ id: "inner", type: "StandardDoor", hingeSide: "left", swingDirection: "in" }],
                  },
                ],
              }),
            ],
            rooms: [
              { id: "lounge", name: "Lounge", walls: refs("north", "west", "south", "middle") },
              {
                id: "garage",
                name: "Garage",
                walls: refs("north", "middle", "south", "east"),
                defaults: { floor: { offset: 100 } },
              },
            ],
          },
        ],
      },
    ],
    ...extra,
  } as JsonPlan);

const table = (plan: Plan, id: ScheduleId) =>
  scheduleTable(
    schedules.find((schedule) => schedule.id === id)!,
    plan,
  );

/** Each row's values as shown, by column. */
const shown = (plan: Plan, id: ScheduleId) => {
  const { columns, rows } = table(plan, id);
  return rows.map((row) =>
    Object.fromEntries(columns.map((column) => [column.id, cellText(column, column.value(row))])),
  );
};

describe("the room schedule", () => {
  it("measures rooms inside the linings and from their own floors, with the glass that faces outside", () => {
    expect(shown(house(), "rooms")).toEqual([
      {
        name: "Lounge",
        level: "Ground",
        kind: "Indoor",
        // 3.88 m by 2.88 m
        area: "11.17",
        perimeter: "13.52",
        ceiling: "2400",
        doors: "1",
        windows: "2",
        // 900 by 1100, twice, less a 20 mm bar 1100 high
        glass: "1.96",
        glassShare: "18",
      },
      {
        name: "Garage",
        level: "Ground",
        kind: "Indoor",
        area: "8.29",
        perimeter: "11.52",
        ceiling: "2500",
        doors: "2",
        windows: "1",
        glass: "1.00",
        glassShare: "12",
      },
    ]);
  });

  it("totals indoor floors, and counts a door between two rooms once", () => {
    const { columns, rows } = table(house(), "rooms");
    const total = (id: string) => columns.find((column) => column.id === id)!.total!(rows);
    expect(total("area")).toBe("19.47 indoor");
    expect(total("doors")).toBe("2");
  });
});

it("lists windows along each wall with the way they face and their heights above the room's floor", () => {
  const rows = shown(house(), "windows");
  expect(rows.map(({ mark, room, opening }) => [mark, room, opening])).toEqual([
    ["W01", "Lounge", "Front windows"],
    ["W02", "Lounge", "Front windows"],
    ["W03", "Garage", ""],
  ]);
  expect(rows[0]).toMatchObject({
    facing: "S",
    type: "Awning",
    width: "1000",
    height: "1200",
    sill: "800",
    head: "2000",
    lites: "2",
    glass: "0.97",
  });
  // The garage's floor is 100 mm lower
  expect(rows[2]).toMatchObject({ type: "Direct glazed", sill: "1000", head: "2000", glass: "1.00" });
});

it("leaves out the way windows face when the plan isn't on a map", () => {
  const { columns } = table(house({ georeference: undefined }), "windows");
  expect(columns.map(({ id }) => id)).not.toContain("facing");
});

it("describes doors from outside, or from the first of two rooms", () => {
  expect(shown(house(), "doors")).toMatchObject([
    // Face A of the east wall is towards the garage, so the door is described from face B
    { mark: "D01", between: "Outside / Garage", hinges: "Right", opensInto: "Outside", exterior: "Yes" },
    { mark: "D02", between: "Lounge / Garage", hinges: "Left", opensInto: "Lounge", exterior: "No" },
  ]);
});

it("lists what is in a glazed wall's frame, and counts its plain glass in the room's", () => {
  const plan = house();
  const json = plan.toJson();
  const west = json.buildings![0].levels[0].walls![1];
  Object.assign(west, {
    type: "glazed",
    width: 100,
    memberWidth: 50,
    frame: { columns: [{ size: 1000 }, { item: { type: "Window", windowType: "awning" } }] },
  });
  const glazed = Plan.fromJson(json);
  const windows = shown(glazed, "windows");
  // The corner, where the wall that comes first runs through, is taken off the frame's length
  expect(windows[0]).toMatchObject({ mark: "W01", room: "Lounge", facing: "W", type: "Awning", sill: "50" });
  const glass = (row: Record<string, string>) => Number(row.glass);
  const before = glass(shown(plan, "rooms")[0]);
  const after = glass(shown(glazed, "rooms")[0]);
  // A pane 1 m wide, inside a sill and head of 50 mm
  const pane = plan.buildings[0].levels[0].framingHeight.metres - 0.1;
  expect(after - before - glass(windows[0])).toBeCloseTo(pane, 1);
});

it("sorts by a column's values, with blanks last and equal rows in the plan's order", () => {
  const windows = table(house(), "windows");
  const ids = (column: string, descending: boolean) =>
    sortedRows(windows, { column, descending }).map(({ item }) => item.id);
  expect(ids("height", false)).toEqual(["small", "left", "right"]);
  expect(ids("height", true)).toEqual(["left", "right", "small"]);
  expect(ids("opening", true)).toEqual(["left", "right", "small"]);
});

describe("the wall schedule", () => {
  it("lists the walls that are built, with their sizes, finishes and areas less openings", () => {
    const json = house().toJson();
    const [ground] = json.buildings![0].levels;
    ground.walls!.push({ id: "divide", type: "timberFramed", start: [2000, 0], end: [2000, 3000], virtual: true });
    const rows = shown(Plan.fromJson(json), "walls");
    // To the top of the framing: the ceiling and its lining
    const height = Number(rows[0].height) / 1000;
    expect(height).toBeCloseTo(2.41, 2);
    expect(rows).toHaveLength(5);
    expect(rows[1].name).toBe("Outside wall of Lounge 2");
    expect(rows[4].name).toBe("Wall between Lounge and Garage");
    expect(rows[2]).toMatchObject({
      kind: "Timber-framed",
      exterior: "Yes",
      facing: "S",
      length: "7000",
      width: "100",
      thickness: "110",
      lining: "Plasterboard, one side",
      openings: "2",
      area: (7 * height).toFixed(2),
      // 1 m by 1 m, and 2 m by 1.2 m
      netArea: (7 * height - 3.4).toFixed(2),
    });
    expect(rows[4]).toMatchObject({ exterior: "No", facing: "", thickness: "120", lining: "Plasterboard, both sides" });
  });

  it("follows a gable up to the roof", () => {
    const json = house().toJson();
    json.buildings![0].roofs = [
      {
        id: "roof",
        name: "Roof",
        level: "ground",
        pitch: 45,
        edges: [{ ref: "north" }, { ref: "east", type: "gable" }, { ref: "south" }, { ref: "west", type: "gable" }],
      },
    ];
    const plan = Plan.fromJson(json);
    const [north, west] = table(plan, "walls").rows as WallRow[];
    expect(plan.buildings[0].roofs).toHaveLength(1);
    // At 45 degrees over a wall 3 m long, the peak is 1.5 m above the roof's height at the wall's ends
    const ends = west.area / west.length - 0.75;
    expect(west.height).toBeCloseTo(ends + 1.5, 6);
    expect(west.height).toBeGreaterThan(north.height + 1);
    expect(north.area).toBeCloseTo(north.length * north.height, 6);
  });
});
