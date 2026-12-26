import { PLAN_FORMAT_VERSION } from "./json/upgrades";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import schema from "../../schema.json";
import { cellOpening, frameCells, FramePart } from "./glazedFrame";
import type { JsonPlan } from "./json/Document";
import type { SlidingDoor } from "./Opening";
import { Plan } from "./Plan";

const round = (value: number) => Math.round(value * 1e6) / 1e6;

describe("glazed wall frames", () => {
  it("lay out rows from the bottom up and columns from the start, sharing what is left among parts without sizes", () => {
    const frame = FramePart.fromJson({
      columns: [
        { size: 1000, rows: [{ size: 500 }, {}] },
        { columns: [{}, {}] },
        { size: 600, item: { type: "Window", windowType: "awning" } },
      ],
    });
    const cells = frameCells(frame, { left: 0.05, right: 3.05, bottom: 0.05, top: 2.05 }, 0.05);
    expect(cells.map(({ path, left, right, bottom, top }) => [path, ...[left, right, bottom, top].map(round)])).toEqual(
      [
        // 3m less 600mm, 1000mm and two members leaves 1.3m for the middle column, split in two around a member
        ["0.0", 0.05, 1.05, 0.05, 0.55],
        ["0.1", 0.05, 1.05, 0.6, 2.05],
        ["1.0", 1.1, 1.725, 0.05, 2.05],
        ["1.1", 1.775, 2.4, 0.05, 2.05],
        ["2", 2.45, 3.05, 0.05, 2.05],
      ],
    );
    expect(cells[4].part.filling.type).toBe("Window");
    // Plain glass is a direct-glazed window, the same one each time
    expect(cells[0].part.filling).toMatchObject({ type: "Window", windowType: "direct" });
    expect(cells[0].part.filling).toBe(cells[0].part.filling);
  });

  it("glaze their doors unless the door itself is solid, whatever the defaults say of doors in other walls", () => {
    const wall = Plan.fromJson({
      defaults: { door: { glazing: { type: "none" } } },
      buildings: [
        {
          name: "B",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "w",
                  type: "glazed",
                  start: [0, 0],
                  end: [3000, 0],
                  frame: {
                    columns: [
                      { item: { type: "SlidingDoor" } },
                      { item: { type: "SlidingDoor", glazing: { type: "none" } } },
                    ],
                  },
                },
              ],
              rooms: [],
            },
          ],
        },
      ],
    } as unknown as JsonPlan).buildings[0].levels[0].walls[0];
    const cells = frameCells(wall.frame!, { left: 0, right: 3, bottom: 0, top: 2 }, 0.05);
    const glazed = cells.map((cell) => cellOpening(wall, cell).doorGlazed(cell.part.filling as SlidingDoor));
    expect(glazed).toEqual([true, false]);
  });

  it("are saved as they were loaded, on a glazed wall, which takes its member width from its material", () => {
    const json = {
      formatVersion: PLAN_FORMAT_VERSION,
      defaults: { wall: { glazed: { width: 92, material: "timber" } } },
      buildings: [
        {
          id: "b",
          name: "B",
          levels: [
            {
              id: "ground",
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "w",
                  type: "glazed",
                  start: [0, 0],
                  end: [3000, 0],
                  frame: {
                    rows: [
                      { size: 2000, columns: [{ size: 1700, item: { type: "SlidingDoor" } }, {}] },
                      { columns: [{}, { item: { type: "Window", windowType: "awning" } }] },
                    ],
                  },
                },
                { id: "v", type: "glazed", start: [0, 0], end: [0, 3000], material: "aluminium", memberWidth: 40 },
              ],
            },
          ],
        },
      ],
    } as JsonPlan;
    const plan = Plan.fromJson(json);
    expect(plan.loadWarnings).toEqual([]);
    const [wall, other] = plan.buildings[0].levels[0].walls;
    expect(wall.glazed).toBe(true);
    expect(wall.width.metres).toBeCloseTo(0.092);
    expect(wall.material).toBe("timber");
    expect(wall.memberWidth.metres).toBeCloseTo(0.065);
    expect(wall.colour).toBe("white");
    expect(other.memberWidth.metres).toBeCloseTo(0.04);
    expect(other.liningAt("A")).toBeUndefined();
    expect(plan.toJson()).toEqual(json);
    expect(new Ajv2020({ strict: false }).validate(schema, plan.toJson())).toBe(true);
    // The cells stand in for openings, with no lining and the frame's colour for their doors
    const cell = frameCells(wall.framePart, { left: 0, right: 3, bottom: 0, top: 2.4 }, 0.065)[0];
    const opening = cellOpening(wall, cell);
    expect(opening.liningThickness("head")).toBe(0);
    expect(opening.faceOffset("A")).toBeCloseTo(0.046);
    expect(opening.doorColour(cell.part.item as never, "A")).toBe("white");
  });

  it("are checked by the schema: rows or columns, never both, and neither with an item; and only on glazed walls", () => {
    const validate = new Ajv2020({ strict: false }).compile({ ...schema.$defs.wall, $defs: schema.$defs });
    const wall = (extra: object) => ({ id: "w", type: "glazed", start: [0, 0], end: [1000, 0], ...extra });
    expect(validate(wall({ frame: { rows: [{}, { size: 100 }] } }))).toBe(true);
    expect(validate(wall({ frame: { rows: [{}, {}], columns: [{}, {}] } }))).toBe(false);
    expect(validate(wall({ frame: { rows: [{}, {}], item: { type: "Window", windowType: "fixed" } } }))).toBe(false);
    expect(validate(wall({ frame: { item: { type: "Window", windowType: "fixed", x: 0 } } }))).toBe(false);
    expect(validate(wall({ openings: [{ id: "o", width: 900, distanceAlongWall: 500 }] }))).toBe(false);
    expect(validate(wall({ type: "timberFramed", frame: {} }))).toBe(false);
    expect(validate(wall({ type: "timberFramed", studCentreSpacing: 400 }))).toBe(true);
  });
});
