import { describe, expect, it } from "vitest";
import { spreadGrid, spreadLight } from "./bounceSpread";

// Two rooms side by side, 10 cells wide each and 10 deep, with the wall between them at x = 10
const twoRooms = (doorway: boolean) => {
  const width = 20;
  const height = 10;
  const rooms = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) rooms[j * width + i] = i < 10 ? 1 : 2;
  const openings = doorway ? [{ level: 0, from: { x: 10, y: 4 }, to: { x: 10, y: 8 }, across: 1 }] : [];
  return spreadGrid(rooms, width, height, 1, 0.2, openings);
};
const at = (field: Float32Array, i: number, j: number) => field[j * 20 + i];

describe("spreadLight", () => {
  it("keeps each closed room's own light", () => {
    const field = new Float32Array(200);
    spreadLight(twoRooms(false), [100, 10], 1.5, field);
    expect(at(field, 9, 6)).toBeCloseTo(100, 1);
    expect(at(field, 10, 6)).toBeCloseTo(10, 1);
  });

  it("changes smoothly through a doorway, and shares the light", () => {
    const field = new Float32Array(200);
    spreadLight(twoRooms(true), [100, 10], 1.5, field);
    // Across the doorway, much less of a step than between the rooms
    expect(at(field, 9, 6) - at(field, 10, 6)).toBeLessThan(20);
    // Beside the doorway, the wall still keeps the light apart
    expect(at(field, 9, 1) - at(field, 10, 1)).toBeGreaterThan(30);
    // Each room's light in all is what it puts in, as no light is lost through the doorway
    const total = Array.from(field).reduce((sum, value) => sum + value, 0);
    expect(total).toBeCloseTo((100 + 10) * 100, -1);
  });
});
