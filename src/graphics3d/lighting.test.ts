import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import { planOpenings } from "./lighting";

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
