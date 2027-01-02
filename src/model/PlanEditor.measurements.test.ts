import { describe, expect, it, vi } from "vitest";
import {
  faceTowards,
  fitChoices,
  fitToMeasurement,
  linesToSurfaces,
  measurementHolds,
  planDistance,
  spanAcross,
  spanAlongSwipe,
  spanInPlan,
  spanMovedAlong,
  tiedWalls,
} from "./geom/measurements";
import { distanceInPlan } from "./geom/openingMeasurements";
import { roofGeometry } from "./geom/roofGeometry";
import { roomPolygon } from "./geom/roomPolygon";
import type { JsonLevel, JsonMeasuredFace, JsonPlan } from "./json/Document";
import { validatePlanJson } from "./json/validatePlan";
import { Point2D } from "./geom/Point2D";
import { measurePickAlong, measurePickAt } from "../graphics2d/measurementLines";
import { itemName } from "./itemNames";
import type { Level } from "./Level";
import type { MeasuredSpan } from "./Measurement";
import { losesDataOnSaving, Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";
import testPlan from "../testData/McKeefry.json";

const wall = (id: string, start: [number, number], end: [number, number], more = {}) => ({
  id,
  type: "timberFramed" as const,
  start,
  end,
  ...more,
});
const room = (name: string, ...walls: string[]) => ({
  id: name.toLowerCase(),
  name,
  walls: walls.map((ref) => ({ ref })),
});

// Three rooms side by side, 4m, 3m and 2m wide between centre lines. The first partition meets the outside walls
// partway along them, and the second stands between the ends of two walls.
const walls = [
  wall("north1", [0, 0], [7000, 0], { openings: [{ id: "window", width: 800, distanceAlongWall: 5500 }] }),
  wall("north2", [7000, 0], [9000, 0]),
  wall("east", [9000, 0], [9000, 3000]),
  wall("south", [9000, 3000], [0, 3000]),
  wall("west", [0, 3000], [0, 0]),
  wall("partition1", [4000, 0], [4000, 3000]),
  wall("partition2", [7000, 0], [7000, 3000]),
];
const setup = ({ measurements, ...extra }: Partial<JsonLevel> & Pick<JsonPlan, "measurements"> = {}) => {
  const json: JsonPlan = {
    measurements,
    defaults: {
      wall: { timberFramed: { width: 90 } },
      interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 10 } } },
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
            walls,
            rooms: [
              room("Lounge", "north1", "partition1", "south", "west"),
              room("Hall", "north1", "partition2", "south", "partition1"),
              room("Study", "north2", "east", "south", "partition2"),
            ],
            ...extra,
          },
        ],
      },
    ],
  };
  const plan = Plan.fromJson(json);
  const notify = vi.fn();
  const editor = new PlanEditor(plan, notify);
  const level = plan.buildings[0].levels[0];
  const find = (id: string) => level.walls.find((candidate) => candidate.id === id)!;
  const ends = (id: string) => [find(id).from.toJson(), find(id).to.toJson()];
  const across = (x: number, y = 1.5) => spanAcross(level.walls, { x, y })!;
  return { plan, editor, notify, level, find, ends, across };
};

describe("measuring", () => {
  it("measures straight across a room from the nearest wall, between finished surfaces", () => {
    const { across } = setup();
    const lounge = across(0.5);
    expect([lounge.from.wall.id, lounge.to.wall.id]).toEqual(["west", "partition1"]);
    expect(planDistance(lounge)).toBe(4000 - 110);
    expect(planDistance({ ...lounge, from: { ...lounge.from, surface: "core" } })).toBe(4000 - 100);
    const depth = across(2, 0.2);
    expect([depth.from.wall.id, depth.to.wall.id]).toEqual(["north1", "south"]);
    expect(planDistance(depth)).toBe(3000 - 110);
  });

  it("looks through virtual walls", () => {
    const { across, find } = setup();
    find("partition1").virtual = true;
    expect(across(0.5).to.wall.id).toBe("partition2");
  });

  it("measures the way a swipe goes, however close it is to a wall beside it", () => {
    const { level } = setup();
    const swipe = (start: [number, number], end: [number, number]) => {
      const span = spanAlongSwipe(level.walls, { x: start[0], y: start[1] }, { x: end[0], y: end[1] });
      return span && [span.from.wall.id, span.to.wall.id, span.distanceAlongWall];
    };
    // Just inside the north wall, and drifting towards it
    expect(swipe([1, 0.3], [2, 0.06])).toEqual(["west", "partition1", 2820]);
    expect(swipe([2, 0.06], [1, 0.3])).toEqual(["partition1", "west", 180]);
    expect(swipe([0.1, 1], [0.15, 1.5])).toEqual(["north1", "south", 125]);
    // From one wall to the other, a little beyond both
    expect(swipe([-0.1, 1.5], [4.2, 1.5])).toEqual(["west", "partition1", 1500]);
    // Nothing to measure to outside
    expect(swipe([-3, 1.5], [-2, 1.5])).toBeUndefined();
  });

  it("measures the outside of a building, and a wall's thickness", () => {
    const { find } = setup();
    const [west, east] = [find("west"), find("east")];
    const outside: MeasuredSpan = {
      from: { wall: west, face: faceTowards(west, { x: -1, y: 1 }), surface: "finished" },
      to: { wall: east, face: faceTowards(east, { x: 10, y: 1 }), surface: "finished" },
    };
    expect(planDistance(outside)).toBe(9090);
    const partition = find("partition1");
    expect(
      planDistance({
        from: { wall: partition, face: "A", surface: "finished" },
        to: { wall: partition, face: "B", surface: "finished" },
      }),
    ).toBe(110);
  });

  it("moves along its walls, staying beside both, without moving them", () => {
    const { editor, level, notify, ends, across, find } = setup();
    // From the north wall, which is 7m long, to a wall beside only part of it
    const span = { ...across(2, 0.2), to: { wall: find("south"), face: "A" as const, surface: "finished" as const } };
    const saved = editor.addMeasurement(level, span, { distance: 2900 });
    if (!saved.ok) throw new Error(saved.error);
    const { item } = saved;
    expect(spanMovedAlong(item, 0.5)).toBe(2500);
    // 500 mm past the outsides of the walls it meets: the west wall's framing, and the second partition's lining
    expect([spanMovedAlong(item, -5), spanMovedAlong(item, 9)]).toEqual([-545, 7555]);
    const between = { ...across(0.5), distanceAlongWall: 1000 };
    find("partition1").from = Point2D.fromJson([4000, 500]);
    // The west wall is drawn upwards from 3m down, so this is 500 mm past the partition's end, 2.5m along it
    expect(spanMovedAlong(between, 3)).toBe(3000);

    notify.mockClear();
    const before = ends("north1");
    expect(editor.moveMeasurement(item, 2500).ok).toBe(true);
    expect([item.distanceAlongWall, item.distance]).toEqual([2500, 2900]);
    expect(ends("north1")).toEqual(before);
    expect(notify).toHaveBeenCalledOnce();

    // Beside the corner, it is still on both walls' surfaces, and further out it has lines back to them
    expect(editor.moveMeasurement(item, -45).ok).toBe(true);
    expect(spanInPlan(item)!.start.x).toBeCloseTo(-0.045);
    expect(linesToSurfaces(item)).toEqual([]);
    expect(editor.moveMeasurement(item, -300).ok).toBe(true);
    const lines = linesToSurfaces(item);
    expect(lines.map(({ start, end }) => [start.x, end.x].map((x) => Math.round(x * 1000)))).toEqual([
      [-45, -300],
      [-45, -300],
    ]);
  });

  it("can't measure between walls at an angle", () => {
    const { find } = setup();
    expect(
      spanInPlan({
        from: { wall: find("west"), face: "A", surface: "finished" },
        to: { wall: find("north1"), face: "A", surface: "finished" },
      }),
    ).toBeUndefined();
  });
});

describe("fitting walls to a measurement", () => {
  it("moves a wall that meets others partway along, as one change", () => {
    const { editor, level, notify, ends, across, find } = setup();
    const result = editor.addMeasurement(level, across(0.5), { distance: 3915, method: "laser" }, "to");
    expect(result.ok && measurementHolds(result.item)).toBe(true);
    expect(ends("partition1")).toEqual([
      [4025, 0],
      [4025, 3000],
    ]);
    expect(ends("north1")).toEqual([
      [0, 0],
      [7000, 0],
    ]);
    expect(find("north1").openings[0].distanceAlongWall.toJson()).toBe(5500);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0][0].detail).toBe(
      "Add measurement of Lounge: West to Partition 1 on Ground, moving Partition 1",
    );
  });

  it("moves the other end instead, keeping openings where they are", () => {
    const { editor, level, ends, across, find } = setup();
    editor.addMeasurement(level, across(0.5), { distance: 3990 }, "from");
    expect(ends("west")).toEqual([
      [-100, 3000],
      [-100, 0],
    ]);
    expect(ends("north1")[0]).toEqual([-100, 0]);
    expect(ends("south")[1]).toEqual([-100, 3000]);
    expect(find("north1").openings[0].distanceAlongWall.toJson()).toBe(5600);
  });

  it("turns a wall at an angle to follow the corner it meets", () => {
    const angled = [
      wall("north", [0, 0], [6000, 0]),
      wall("west", [0, 4000], [0, 0]),
      // Its door is as near the corner as it can be
      wall("across", [6000, 2000], [3000, 2000], { openings: [{ id: "near", width: 800, distanceAlongWall: 2540 }] }),
      wall("down", [3000, 2000], [3000, 4000]),
      wall("angled", [2000, 0], [3000, 2000], { openings: [{ id: "door", width: 800, distanceAlongWall: 1000 }] }),
    ];
    const { editor, level, ends, across, find } = setup({ walls: angled, rooms: [] });
    const span = across(4.5, 1);
    const result = editor.addMeasurement(level, span, { distance: planDistance(span)! + 100 }, "to");
    expect(result.ok && measurementHolds(result.item)).toBe(true);
    expect(ends("across")[1]).toEqual([3000, 2100]);
    expect(ends("down")[0]).toEqual([3000, 2100]);
    expect(ends("angled")).toEqual([
      [2000, 0],
      [3000, 2100],
    ]);
    expect(find("angled").openings[0].distanceAlongWall.toJson()).toBe(1000);
    const [near] = find("across").openings;
    expect([near.distanceAlongWall.toJson(), near.width.toJson()]).toEqual([2540, 800]);
  });

  it("moves the walls tied to an end with it, and offers those not tied to the start corner first", () => {
    const { editor, level, ends, across } = setup();
    editor.addMeasurement(level, across(6.5), { distance: 2890 });
    const lounge = across(0.5);
    expect(tiedWalls(level)(lounge.to.wall)).toMatchObject({ lines: 2 });
    expect(fitChoices(level, lounge)).toEqual(["to", "from"]);
    editor.addMeasurement(level, lounge, { distance: 3900 }, "to");
    expect(ends("partition1")[0]).toEqual([4010, 0]);
    expect(ends("partition2")[0]).toEqual([7010, 0]);
    expect(ends("north1")[1]).toEqual([7010, 0]);
    expect(ends("north2")).toEqual([
      [7010, 0],
      [9000, 0],
    ]);
    expect(level.measurements.every(measurementHolds)).toBe(true);
  });

  describe("with an opening in the way", () => {
    const window = (level: Level) => {
      const [opening] = level.walls.find(({ id }) => id === "north1")!.openings;
      return [opening.distanceAlongWall.toJson(), opening.width.toJson()];
    };

    it("moves the opening just clear of a wall that would run into it", () => {
      const { editor, level, across } = setup();
      const lounge = across(0.5);
      const fit = fitToMeasurement(level, lounge, 5000, "to");
      expect(fit).toMatchObject({ ok: true, adjusted: [{ delta: [55, 0], narrowed: 0, width: 800 }] });
      expect(window(level)).toEqual([5500, 800]);
      editor.addMeasurement(level, lounge, { distance: 5000 }, "to");
      expect(window(level)).toEqual([5555, 800]);
    });

    it("moves it away from the end of its wall", () => {
      const { editor, level, across } = setup();
      editor.addMeasurement(level, across(7.5), { distance: 3100 }, "from");
      expect(window(level)).toEqual([5345, 800]);
    });

    it("narrows it only by what there isn't room for", () => {
      const { editor, level, across } = setup();
      editor.addMeasurement(level, across(0.5), { distance: 6090 }, "to");
      expect(window(level)).toEqual([6600, 710]);
    });

    it("refuses to make it less than half as wide", () => {
      const { level, across } = setup();
      expect(fitToMeasurement(level, across(0.5), 6490, "to")).toMatchObject({ ok: false });
    });
  });

  it("offers the smaller group first when neither is tied to the start corner", () => {
    const { editor, level, across } = setup();
    editor.addMeasurement(level, across(8), { distance: 1890 });
    expect(fitChoices(level, across(5.2))).toEqual(["from", "to"]);
  });

  it("only records a measurement between walls that others already tie together", () => {
    const { editor, level, ends, across } = setup();
    editor.addMeasurement(level, across(0.5), { distance: 3890 });
    const again = across(0.6);
    expect(fitChoices(level, again)).toEqual(["spread"]);
    expect(editor.addMeasurement(level, again, { distance: 3950 }, "to").ok).toBe(false);
    const result = editor.addMeasurement(level, again, { distance: 3950 });
    expect(result.ok && measurementHolds(result.item)).toBe(false);
    expect(ends("partition1")[0]).toEqual([4000, 0]);
  });

  it("fits again when a measurement is corrected, though it ties the walls itself", () => {
    const { editor, level, ends, across } = setup();
    const result = editor.addMeasurement(level, across(0.5), { distance: 3890 });
    if (!result.ok) throw new Error(result.error);
    expect(editor.updateMeasurement(result.item, { distance: 3870 }, "to").ok).toBe(true);
    expect(ends("partition1")[0]).toEqual([3980, 0]);
    // A finished measurement of a wall while it is open is to its framing
    editor.updateMeasurement(result.item, { surfaces: { from: "core", to: "core" } });
    expect(planDistance(result.item)).toBe(3890);
  });

  it("changes a wall's width to match its thickness", () => {
    const { editor, level, find } = setup();
    const partition = find("partition1");
    const span: MeasuredSpan = {
      from: { wall: partition, face: "A", surface: "finished" },
      to: { wall: partition, face: "B", surface: "finished" },
    };
    expect(fitChoices(level, span)).toEqual(["width"]);
    expect(editor.addMeasurement(level, span, { distance: 20 }, "width").ok).toBe(false);
    editor.addMeasurement(level, span, { distance: 120 }, "width");
    expect(partition.width.toJson()).toBe(100);
  });

  it("changes nothing when the walls can't move that far", () => {
    const { editor, level, notify, ends, across } = setup();
    // Beyond the end of the wall it meets, and then too narrow for the window to fit
    expect(editor.addMeasurement(level, across(0.5), { distance: 7500 }, "to").ok).toBe(false);
    expect(editor.addMeasurement(level, across(8.8), { distance: 6500 }, "to").ok).toBe(false);
    expect(ends("partition1")[0]).toEqual([4000, 0]);
    expect(ends("north1")[1]).toEqual([7000, 0]);
    expect(level.measurements).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses to pull a wall off the end of one it meets partway along", () => {
    const { editor, level, notify, across } = setup({
      walls: [...walls.slice(0, 6), wall("stub", [4000, 1500], [9000, 1500])],
      rooms: [],
    });
    const span = across(6, 1.4);
    expect(span.from.wall.id).toBe("stub");
    const down = editor.addMeasurement(level, span, { distance: 4000 }, "from");
    expect(down).toMatchObject({ ok: false, error: "That would pull Stub away from East." });
    expect(level.measurements).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("checks what is entered", () => {
    const { editor, level, across } = setup();
    expect(editor.addMeasurement(level, across(0.5), { distance: 12.5 })).toMatchObject({ field: "distance" });
    expect(editor.addMeasurement(level, across(0.5), { distance: 10, tolerance: -1 })).toMatchObject({
      field: "tolerance",
    });
  });
});

describe("keeping measurements", () => {
  const measurements = [
    {
      id: "measurement1",
      from: { wall: "west", face: "A" as const, distanceAlong: 1200 },
      to: { wall: "partition1", face: "A" as const, surface: "core" as const },
      distance: 3900,
      method: "laser" as const,
      tolerance: 3,
      date: "2026-12-26",
      note: "Above the skirting",
    },
  ];

  it("saves them as they were, with walls' new ids", () => {
    const { editor, plan, find } = setup({ measurements });
    expect(plan.toJson().measurements).toEqual(measurements);
    editor.updateWall(find("west"), { id: "front" });
    expect(plan.toJson().measurements![0].from).toMatchObject({ wall: "front" });
  });

  it("has a tolerance for its method", () => {
    const { level } = setup({
      measurements: [undefined, "tape" as const, "laser" as const].map((method, index) => ({
        ...measurements[0],
        id: `m${index}`,
        method,
        tolerance: undefined,
      })),
    });
    expect(level.measurements.map((item) => item.tolerance)).toEqual([5, 5, 3]);
  });

  it("takes tolerances from the nearest defaults that set them for its method", () => {
    const { editor, plan, level, across } = setup();
    for (const method of ["laser", "tape"] as const) {
      editor.addMeasurement(level, across(0.5), { distance: 3900, method });
    }
    editor.addMeasurement(level, across(0.5), { distance: 3900, method: "laser", tolerance: 8 });
    const tolerances = () => level.measurements.map((item) => item.tolerance);
    expect(editor.updateDefaults(plan, { measurement: { laser: { tolerance: 4 }, tape: { tolerance: 6 } } }).ok).toBe(
      true,
    );
    expect(tolerances()).toEqual([4, 6, 8]);
    editor.updateDefaults(level, { measurement: { laser: { tolerance: 0 }, tape: {} } });
    expect(tolerances()).toEqual([0, 6, 8]);
    expect(editor.updateDefaults(level, { measurement: { laser: { tolerance: -1 } } }).ok).toBe(false);
  });

  it("breaks one when a wall is moved beyond its tolerance", () => {
    const { editor, level, find } = setup({ measurements: [{ ...measurements[0], tolerance: undefined }] });
    const [measurement] = level.measurements;
    const move = (x: number) =>
      editor.moveLine({ kind: "translate", item: find("partition1"), delta: [x, 0], perpendicular: true });
    expect(planDistance(measurement)).toBe(3900);
    move(3);
    expect(measurementHolds(measurement)).toBe(true);
    move(1);
    expect(measurementHolds(measurement)).toBe(false);
  });

  it("deletes those to a wall with it", () => {
    const { editor, plan, find, notify } = setup({ measurements });
    editor.deleteWall(find("partition1"));
    expect(plan.measurements).toEqual([]);
    expect(notify.mock.calls[0][0].detail).toContain("and a measurement to it");
  });

  it("isn't saved over a plan with ones it can't read yet", () => {
    const face = (wall: string) => ({ wall, face: "B" as const });
    const diagonal = {
      id: "diagonal",
      from: { corner: [face("west"), face("north1")] as [JsonMeasuredFace, JsonMeasuredFace] },
      to: { wall: "partition1", face: "A" as const, distanceAlong: 900 },
      distance: 5000,
    };
    const { plan } = setup({ measurements: [...measurements, diagonal] });
    expect(plan.measurements.map(({ id }) => id)).toEqual(["measurement1"]);
    expect(losesDataOnSaving(plan)).toBe(true);
    expect(losesDataOnSaving(setup({ measurements }).plan)).toBe(false);
  });

  it("ignores ones in a plan file that don't make sense, with a warning", () => {
    const level = {
      id: "ground",
      number: 0,
      name: "Ground",
      walls: [wall("west", [0, 0], [0, 3000]), wall("east", [4000, 0], [4000, 3000])],
    };
    const measurements = [
      { id: "good", from: { wall: "west", face: "A" }, to: { wall: "east", face: "B" }, distance: 3900 },
      { id: "good", from: { wall: "west", face: "A" }, to: { wall: "east", face: "B" }, distance: 3900 },
      { id: "gone", from: { wall: "west", face: "A" }, to: { wall: "north", face: "B" }, distance: 3900 },
      { id: "itself", from: { wall: "west", face: "A" }, to: { wall: "west", face: "A" }, distance: 90 },
      { id: "zero", from: { wall: "west", face: "A" }, to: { wall: "east", face: "B" }, distance: 0 },
    ];
    const buildings = [{ id: "house", name: "House", levels: [level] }];
    const { document, warnings } = validatePlanJson({ buildings, measurements });
    expect(document.measurements!.map(({ id }) => id)).toEqual(["good"]);
    expect(warnings).toHaveLength(4);
  });
});

describe("fitting the test plan", () => {
  it(
    "fits any room to a slightly different measurement without pulling walls apart or losing a roof",
    { timeout: 30_000 },
    () => {
      // Without its own measurements, which would fix most of its walls
      const load = () => Plan.fromJson({ ...testPlan, measurements: [] } as unknown as JsonPlan);
      const names = load().buildings.flatMap((building, b) =>
        building.levels.flatMap((level, l) => level.rooms.map((_, r) => [b, l, r] as const)),
      );
      let fitted = 0;
      const refused: string[] = [];
      for (const [b, l, r] of names) {
        for (const [horizontal, side] of [
          [true, "to"],
          [true, "from"],
          [false, "to"],
          [false, "from"],
        ] as const) {
          const plan = load();
          const level = plan.buildings[b].levels[l];
          const target = level.rooms[r];
          const xs = roomPolygon(target).map(({ x }) => x);
          const ys = roomPolygon(target).map(({ y }) => y);
          const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          const point = horizontal ? { x: left + 0.1, y: (top + bottom) / 2 } : { x: (left + right) / 2, y: top + 0.1 };
          const span = spanAcross(level.walls, point);
          const plain = span && planDistance(span);
          if (!plain) continue;
          const corners = level.rooms.map((item) => roomPolygon(item).length);
          const noRoof = level.building!.roofs.filter((roof) => !roofGeometry(roof)).map(({ name }) => name);
          const distance = Math.round(plain) + 20;
          const result = new PlanEditor(plan, () => undefined).addMeasurement(level, span, { distance }, side);
          if (!result.ok) {
            refused.push(`${target.name}, ${side}: ${result.error}`);
            continue;
          }
          fitted++;
          expect(Math.abs(planDistance(result.item)! - distance), target.name).toBeLessThanOrEqual(1);
          expect(level.rooms.map((item) => roomPolygon(item).length)).toEqual(corners);
          expect(level.building!.roofs.filter((roof) => !roofGeometry(roof)).map(({ name }) => name)).toEqual(noRoof);
        }
      }
      expect(refused).toEqual([]);
      expect(fitted).toBeGreaterThan(80);
    },
  );
});

describe("measuring between levels", () => {
  // The storey above is set in from the south, so its south wall is over the rooms below
  const twoLevels = () => {
    const { plan: ground } = setup();
    const json = ground.toJson();
    json.buildings![0].levels.push({
      id: "upper",
      number: 1,
      name: "Upper",
      walls: [
        wall("upNorth", [0, 0], [9000, 0]),
        wall("upEast", [9000, 0], [9000, 1800]),
        wall("upSouth", [9000, 1800], [0, 1800]),
        wall("upWest", [0, 1800], [0, 0]),
      ],
      rooms: [room("Bedroom", "upNorth", "upEast", "upSouth", "upWest")],
    });
    const plan = Plan.fromJson(json);
    const [lower, upper] = plan.buildings[0].levels;
    const find = (id: string) => plan.buildings[0].levels.flatMap(({ walls }) => walls).find((item) => item.id === id)!;
    return { plan, lower, upper, find, editor: new PlanEditor(plan, () => {}) };
  };
  const pick = ({ lower, upper }: ReturnType<typeof twoLevels>, start: [number, number], end: [number, number]) =>
    measurePickAlong(
      lower.walls,
      { x: start[0], y: start[1] },
      { x: end[0], y: end[1] },
      { ghostWalls: upper.walls, tolerance: 0.05 },
    );

  it("measures to the outside of a wall of the ghost level only when a drag ends on it", () => {
    const levels = twoLevels();
    expect(pick(levels, [2, 2.98], [2, 1.8])).toMatchObject({
      kind: "span",
      span: { from: { wall: { id: "south" }, face: "B" }, to: { wall: { id: "upSouth" }, face: "B" } },
    });
    expect(pick(levels, [2, 2.98], [2, 1.5])).toMatchObject({
      kind: "span",
      span: { from: { wall: { id: "south" } }, to: { wall: { id: "north1" } } },
    });
    // It would belong to the other level
    expect(pick(levels, [2, 1.8], [2, 0.3]).kind).toBe("span");
    expect(pick({ ...levels, lower: { walls: [] } as unknown as Level }, [2, 1.8], [2, 0]).kind).toBe("refused");
  });

  it("picks faces of both levels by clicking", () => {
    const { lower, upper } = twoLevels();
    const first = measurePickAt(lower.walls, { x: 2, y: 3.04 }, 0.05, undefined, upper.walls);
    if (first?.kind !== "start") throw new Error("Expected a start");
    const second = measurePickAt(lower.walls, { x: 2, y: 1.84 }, 0.05, first.start, upper.walls);
    if (second?.kind !== "span") throw new Error("Expected a span");
    expect(second.span).toMatchObject({ from: { face: "B" }, to: { wall: { id: "upSouth" }, face: "B" } });
    expect(distanceInPlan(second.span)).toBe(1200);
  });

  it("records one, moving nothing and leaving each level's own measurements as they are", () => {
    const { plan, lower, upper, find, editor } = twoLevels();
    const span: MeasuredSpan = {
      from: { wall: find("south"), face: "B", surface: "finished" },
      to: { wall: find("upSouth"), face: "B", surface: "finished" },
      distanceAlongWall: 4000,
    };
    expect(fitChoices(lower, span)).toEqual([]);
    expect(editor.addMeasurement(lower, span, { distance: 1210 }, "to").ok).toBe(false);
    plan.buildings[0].defaults = { measurement: { tape: { tolerance: 7 } } };
    lower.defaults = { measurement: { tape: { tolerance: 20 } } };
    const added = editor.addMeasurement(lower, span, { distance: 1210 });
    if (!added.ok) throw new Error(added.error);
    expect(find("upSouth").from.toJson()).toEqual([9000, 1800]);
    expect(added.item.tolerance).toBe(7);
    expect(measurementHolds(added.item)).toBe(false);
    expect([lower.measurements, upper.measurements, lower.measurementStart]).toEqual([[], [], undefined]);
    expect(plan.buildings[0].measurementsBetweenLevels).toEqual([added.item]);
    expect(editor.updateMeasurement(added.item, { distance: 1201 })).toEqual({ ok: true });
    expect(itemName(added.item)).toMatch(/\(Ground\) to .*\(Upper\)$/);

    const { document, warnings } = validatePlanJson(plan.toJson());
    expect(warnings).toEqual([]);
    expect(Plan.fromJson(document!).toJson()).toEqual(plan.toJson());
    editor.deleteWall(find("upSouth"));
    expect(plan.measurements).toEqual([]);
  });
});
