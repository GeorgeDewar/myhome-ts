import { describe, expect, it } from "vitest";
import { Plan } from "../../model/Plan";
import { mapRooms, planOpenings, type MappedRoom } from "./roomMap";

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
