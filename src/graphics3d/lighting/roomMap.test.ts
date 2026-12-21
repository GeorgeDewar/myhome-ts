import { describe, expect, it } from "vitest";
import { Plan } from "../../model/Plan";
import { mapRooms, planOpenings, type MappedRoom } from "./roomMap";
import { planLights } from "./planLights";
import { spreadLight } from "./bounceSpread";

/** A room 3m square whose nearest corner is `x` metres along. */
const room = (x: number, floor: number, ceiling: number): MappedRoom => ({
  polygon: [
    { x, y: 0 },
    { x: x + 3, y: 0 },
    { x: x + 3, y: 3 },
    { x, y: 3 },
  ],
  floor,
  ceiling,
  lumens: 1000,
});

/** Looks up a map as the shaders do: in the highest layer at or below a point. */
const layerAt = (map: ReturnType<typeof mapRooms>, height: number) =>
  map.layerBottoms.findLastIndex((bottom) => height > bottom);
const cellAt = (map: ReturnType<typeof mapRooms>, x: number, y: number, height: number) =>
  (layerAt(map, height) * map.height + Math.floor((y - map.min.y) / map.cell)) * map.width +
  Math.floor((x - map.min.x) / map.cell);

describe("mapRooms", () => {
  // A house, and a flat beside it whose upper floor is lower than the house's ceiling
  const rooms = [room(0, 0, 2.4), room(0, 2.7, 5.1), room(10, 0, 1.8), room(10, 2, 4.4)];

  it("finds rooms at every height when buildings' floors are at different heights", () => {
    const map = mapRooms(rooms, []);
    const roomAt = (x: number, height: number) => map.rooms[cellAt(map, x, 1.5, height)];
    expect([0.1, 1.9, 2.3].map((height) => roomAt(1.5, height))).toEqual([1, 1, 1]);
    expect([2.8, 5].map((height) => roomAt(1.5, height))).toEqual([2, 2]);
    expect([0.1, 1.7].map((height) => roomAt(11.5, height))).toEqual([3, 3]);
    expect([2.1, 2.8, 4.3].map((height) => roomAt(11.5, height))).toEqual([4, 4, 4]);
    expect(roomAt(6, 1)).toBe(0);
  });

  it("finds an opening at every height it reaches, but not on the floor above it", () => {
    const door = { from: { x: 1, y: 0 }, to: { x: 2, y: 0 }, thickness: 0.1, floor: 0, top: 2.1 };
    const map = mapRooms(rooms, [door]);
    const openingAt = (height: number) => map.nearestOpenings[cellAt(map, 1.5, 0.1, height) * 2];
    expect([1, 2.05, 2.8].map(openingAt)).toEqual([1, 1, 0]);
  });

  it("spreads light only on the layer each room's floor is on", () => {
    const { roomLayers, spread } = mapRooms(rooms, []);
    expect(roomLayers).toEqual([0, 2, 0, 1]);
    const layerSize = spread.width * spread.height;
    rooms.forEach((_, index) => {
      const layers = new Set(
        [...spread.rooms].flatMap((at, cell) => (at === index + 1 ? [Math.floor(cell / layerSize)] : [])),
      );
      expect([...layers]).toEqual([roomLayers[index]]);
    });
  });
});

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

describe("a room with a lower floor", () => {
  // A lounge and a garage 100mm lower to its east, with a doorway between them and a garage door down to its floor
  const plan = () => {
    const wall = (id: string, start: [number, number], end: [number, number], openings?: object[]) => ({
      id,
      type: "timberFramed",
      start,
      end,
      ...(openings ? { openings } : {}),
    });
    return Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                wall("north", [0, 0], [7000, 0]),
                wall(
                  "between",
                  [4000, 0],
                  [4000, 3000],
                  [{ id: "doorway", width: 800, height: 2000, distanceAlongWall: 1500 }],
                ),
                wall(
                  "east",
                  [7000, 0],
                  [7000, 3000],
                  [{ id: "garageDoor", width: 2400, height: 2100, distanceAlongWall: 1500, distanceFromFloor: -100 }],
                ),
                wall("south", [7000, 3000], [0, 3000]),
                wall("west", [0, 3000], [0, 0]),
              ],
              rooms: [
                { name: "Lounge", walls: ["north", "between", "south", "west"].map((ref) => ({ ref })) },
                {
                  name: "Garage",
                  defaults: { floor: { offset: 100 } },
                  walls: ["north", "east", "south", "between"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
        },
      ],
    });
  };

  it("lights it from its own floor, up to a ceiling measured from the level's", () => {
    const [lounge, garage] = planLights(plan()).rooms;
    expect([lounge.floor, lounge.ceiling]).toEqual([0, 2.4]);
    expect(garage.floor).toBeCloseTo(-0.1);
    expect(garage.ceiling).toBeCloseTo(2.4);
    // The face of the step down from the lounge is in the garage, all the way down to its floor
    const map = mapRooms([lounge, garage], []);
    expect([-0.09, -0.05, 0.05].map((height) => map.rooms[cellAt(map, 4.1, 1.5, height)])).toEqual([2, 2, 2]);
    expect(map.rooms[cellAt(map, 3.9, 1.5, 0.05)]).toBe(1);
  });

  it("puts an opening on the floor its wall stands on", () => {
    const [doorway, garageDoor] = planOpenings(plan());
    expect([doorway.floor, doorway.top]).toEqual([0, 2]);
    expect(garageDoor.floor).toBeCloseTo(-0.1);
    expect(garageDoor.top).toBeCloseTo(2);
  });

  it("shares bounce light through the doorway, the same on both its layers", () => {
    const map = mapRooms(planLights(plan()).rooms, planOpenings(plan()));
    const { spread } = map;
    const field = new Float32Array(spread.rooms.length);
    spreadLight(spread, [100, 10], 1.5, field);
    const shown = (x: number, height: number) => {
      const layer = layerAt(map, height);
      const index =
        (layer * spread.height + Math.floor((1.5 - map.min.y) / spread.cell)) * spread.width +
        Math.floor((x - map.min.x) / spread.cell);
      const from = spread.shown.cells[index];
      return { room: spread.shown.rooms[index], light: from < 0 ? 0 : field[from] };
    };
    // Either side of the doorway, much less of a step than between the rooms
    const lounge = shown(3.7, 1);
    const garage = shown(4.3, 1);
    expect([lounge.room, garage.room]).toEqual([1, 2]);
    expect(lounge.light - garage.light).toBeLessThan(25);
    // The garage is lit alike below the lounge's floor and above it
    expect(shown(4.3, -0.05)).toEqual(garage);
  });
});
