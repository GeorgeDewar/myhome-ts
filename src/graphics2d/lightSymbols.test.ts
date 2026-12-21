import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import { CeilingLight, WallLight } from "../model/Light";
import { lightDragUpdate, lightNudge, lightPlacementAt } from "./lightSymbols";

// A 4m by 3m room, with wall w2 running down the screen on its east side
const plan = () =>
  Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              { id: "w1", type: "timberFramed", start: [0, 0], end: [4000, 0] },
              { id: "w2", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
              { id: "w3", type: "timberFramed", start: [4000, 3000], end: [0, 3000] },
              { id: "w4", type: "timberFramed", start: [0, 3000], end: [0, 0] },
            ],
            rooms: [{ name: "Room", walls: [{ ref: "w1" }, { ref: "w2" }, { ref: "w3" }, { ref: "w4" }] }],
          },
        ],
      },
    ],
  });

describe("placing lights", () => {
  it("puts a light on the face of a wall beside the point, or else on the ceiling of the room", () => {
    const level = plan().buildings[0].levels[0];
    const [, w2] = level.walls;
    // Just inside the room from w2, whose face A is on the west
    expect(lightPlacementAt(level.walls, level.rooms, { x: 3.9, y: 1.2 }, 0)).toEqual({
      kind: "wall",
      wall: w2,
      face: "A",
      distanceAlongWall: 1200,
    });
    // Just outside it
    expect(lightPlacementAt(level.walls, level.rooms, { x: 4.1, y: 1.2 }, 0)).toMatchObject({ wall: w2, face: "B" });
    expect(lightPlacementAt(level.walls, level.rooms, { x: 2, y: 1.5 }, 0)).toEqual({
      kind: "ceiling",
      level,
      position: [2000, 1500],
    });
    expect(lightPlacementAt(level.walls, level.rooms, { x: 6, y: 1.5 }, 0)).toBeUndefined();
  });

  it("drags and nudges a wall light along its wall, and a ceiling light anywhere", () => {
    const level = plan().buildings[0].levels[0];
    const w2 = level.walls[1];
    const wallLight = WallLight.fromJson({ id: "l", face: "A", distanceAlongWall: 1000 });
    wallLight.wall = w2;
    expect(lightDragUpdate(wallLight, { x: 3, y: 2.5 })).toEqual({ distanceAlongWall: 2500 });
    expect(lightDragUpdate(wallLight, { x: 3, y: 9 })).toEqual({ distanceAlongWall: 3000 });
    expect(lightNudge(wallLight, { x: 0, y: -1 }, 10)).toEqual({ distanceAlongWall: 990 });
    expect(lightNudge(wallLight, { x: 1, y: 0 }, 10)).toEqual({});

    const ceilingLight = CeilingLight.fromJson({ id: "c", position: [2000, 1500] });
    expect(lightDragUpdate(ceilingLight, { x: 1.2345, y: 2 })).toEqual({ position: [1235, 2000] });
    expect(lightNudge(ceilingLight, { x: 1, y: 0 }, 10)).toEqual({ position: [2010, 1500] });
  });
});
