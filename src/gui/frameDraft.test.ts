import { describe, expect, it } from "vitest";
import type { JsonFramePart } from "../model/json/Document";
import {
  addPartAfter,
  fillPart,
  frameProblems,
  joinPart,
  partAt,
  partName,
  removePart,
  sizePart,
  splitPart,
} from "./frameDraft";

describe("frame edits", () => {
  it("split a part into rows or columns, size, fill and name them, and join them again", () => {
    let frame: JsonFramePart = {};
    frame = splitPart(frame, "", "columns", 3);
    frame = splitPart(frame, "2", "rows", 2);
    frame = sizePart(frame, "2.0", 760);
    frame = fillPart(frame, "2.1", "awning");
    expect(frame).toEqual({
      columns: [{}, {}, { rows: [{ size: 760 }, { item: { type: "Window", windowType: "awning" } }] }],
    });
    expect(partName(frame, "2.1")).toBe("Column 3, row 2");
    // A window changing type keeps its other settings
    frame = fillPart(sizePart(frame, "2.1", 500), "2.1", "fixed");
    expect(partAt(frame, "2.1")).toEqual({ size: 500, item: { type: "Window", windowType: "fixed" } });
    expect(joinPart(frame, "2")).toEqual({ columns: [{}, {}, {}] });
  });

  it("add and remove parts, a pair becoming the part that is left", () => {
    const frame: JsonFramePart = { size: 900, rows: [{ size: 400, item: { type: "SlidingDoor" } }, {}] };
    expect(addPartAfter(frame, "0")).toEqual({ size: 900, rows: [frame.rows![0], {}, {}] });
    // The part left takes the place of the pair, with the pair's size
    expect(removePart(frame, "1")).toEqual({ size: 900, item: { type: "SlidingDoor" } });
    const nested: JsonFramePart = { columns: [frame, {}] };
    expect(removePart(nested, "0.0")).toEqual({ columns: [{ size: 900 }, {}] });
  });

  it("warn of sizes that leave too little room, and of columns that don't fill it", () => {
    const frame: JsonFramePart = { columns: [{ size: 1000 }, { size: 1000, rows: [{ size: 2500 }, {}] }] };
    // 2000 of columns and a member between them leave 50 of 2100 unfilled, and the rows want more than 2100 less a member
    expect(frameProblems(frame, 2100, 2100, 50)).toEqual([
      "The frame's columns add up to 2000 mm, not the 2050 mm there is: leave one blank to fill the rest.",
      "Column 2's rows add up to 2500 mm, more than the 2050 mm there is.",
    ]);
  });
});
