import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import { pointInPolygon } from "../model/geom/roomPolygon";
import { lightPosition, planOpenings } from "./roomLights";

describe("plan openings for light", () => {
  it("has doorways and virtual walls, but not windows", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  width: 100,
                  openings: [
                    { id: "door", width: 800, height: 2000, distanceAlongWall: 1000, contents: [] },
                    {
                      id: "window",
                      width: 1000,
                      height: 1000,
                      distanceFromFloor: 900,
                      distanceAlongWall: 2500,
                      contents: [],
                    },
                  ],
                },
                { id: "virtual", start: [0, 0], end: [0, 3000], virtual: true },
              ],
            },
          ],
        },
      ],
    });
    const openings = planOpenings(plan);
    expect(openings).toHaveLength(2);
    const [door, virtual] = openings;
    expect(door.from.x).toBeCloseTo(0.6);
    expect(door.to.x).toBeCloseTo(1.4);
    expect(door.from.y).toBeCloseTo(0);
    expect(door.top - door.floor).toBeCloseTo(2);
    expect(door.thickness).toBeGreaterThan(0.1);
    expect(virtual.from.y).toBeCloseTo(0.05);
    expect(virtual.to.y).toBeCloseTo(2.95);
  });
});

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
