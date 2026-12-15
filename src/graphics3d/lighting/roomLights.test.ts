import { describe, expect, it } from "vitest";
import { pointInPolygon } from "../../model/geom/roomPolygon";
import { lightPosition } from "./roomLights";

describe("lightPosition", () => {
  it("is the centre of a room with space around it", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    expect(lightPosition(square, { x: 2, y: 2 })).toEqual({ x: 2, y: 2 });
  });

  it("is inside an L-shaped room whose centre is outside it, clear of its walls", () => {
    const passage = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 1.2 },
      { x: 1.2, y: 1.2 },
      { x: 1.2, y: 6 },
      { x: 0, y: 6 },
    ];
    const { x, y } = lightPosition(passage, { x: 1.9, y: 1.9 });
    expect(pointInPolygon({ x, y }, passage)).toBe(true);
    // The walls' middles are the room's edges
    for (const [dx, dy] of [
      [0.4, 0],
      [-0.4, 0],
      [0, 0.4],
      [0, -0.4],
    ])
      expect(pointInPolygon({ x: x + dx, y: y + dy }, passage)).toBe(true);
  });
});
