import { describe, expect, it } from "vitest";
import type { JsonPlan } from "../json/Document";
import { Plan } from "../Plan";
import { glazedWallCells, eavesSoffits, glazedWallTop } from "./glazedWalls";
import { eavesSoffitHeight, gableGaps } from "./roofFinishes";
import { roofGeometry } from "./roofGeometry";
import { frame } from "./wallLinings";

const wall = (id: string, start: [number, number], end: [number, number], extra: object = {}) => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...extra,
});
const glazed = { type: "glazed" };

// A house 10m by 4m, and a sunroom 3m deep on its south side with glazed walls, built under the house's eave, whose
// eaves line is on a virtual wall a metre out, with a 500mm overhang
const sunroom = () =>
  Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500 } },
    buildings: [
      {
        id: "test",
        name: "Test",
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            totalHeight: 2400,
            walls: [
              wall("south", [0, 0], [10000, 0]),
              wall("east", [10000, 0], [10000, 4000]),
              wall("north", [10000, 4000], [0, 4000]),
              wall("west", [0, 4000], [0, 0]),
              wall("sEast", [10000, 0], [10000, -3000], glazed),
              wall("sSouth", [10000, -3000], [0, -3000], glazed),
              wall("sWest", [0, -3000], [0, 0], glazed),
              wall("eaves", [0, -1000], [10000, -1000], { virtual: true }),
            ],
            rooms: [
              { id: "house", name: "House", walls: ["south", "east", "north", "west"].map((ref) => ({ ref })) },
              {
                id: "sunroom",
                name: "Sunroom",
                walls: ["south", "sEast", "sSouth", "sWest"].map((ref) => ({ ref })),
                defaults: { ceiling: { lining: { type: "none" } } },
              },
            ],
          },
        ],
        roofs: [
          {
            id: "r",
            name: "Roof",
            level: "ground",
            pitch: 20,
            edges: ["eaves", "sEast", "north", "sWest"].map((ref) => ({ ref })),
          },
        ],
      },
    ],
  } as JsonPlan).buildings[0];

describe("glazed walls' tops", () => {
  it("stop at the underside of an eaves soffit that meets them, and are at the plates elsewhere", () => {
    const building = sunroom();
    const geometry = roofGeometry(building.roofs[0])!;
    const side = building.levels[0].walls.find((candidate) => candidate.id === "sEast")!;
    const length = frame(side).length;
    const { points, highest } = glazedWallTop(side, 0, length, [geometry], eavesSoffits([geometry]));
    const heightAt = (along: number) => {
      const index = points.findIndex(([x]) => x >= along);
      const [x0, y0] = points[Math.max(0, index - 1)];
      const [x1, y1] = points[index];
      return x1 === x0 ? y1 : y0 + ((along - x0) / (x1 - x0)) * (y1 - y0);
    };
    const plates = building.levels[0].framingHeight.metres;
    // The wall runs from the house out to the south; the soffit is carried across the sunroom 1.52m out
    expect(heightAt(0.5)).toBeCloseTo(eavesSoffitHeight(geometry)!);
    expect(heightAt(1.4)).toBeCloseTo(eavesSoffitHeight(geometry)!);
    expect(heightAt(2.5)).toBeCloseTo(plates);
    expect(highest).toBeCloseTo(Math.max(plates, eavesSoffitHeight(geometry)!));
  });

  it("leave the gables above them open, to be closed as where no wall stands", () => {
    const building = Plan.fromJson({
      buildings: [
        {
          id: "test",
          name: "Test",
          levels: [
            {
              id: "ground",
              number: 0,
              name: "Ground",
              totalHeight: 2400,
              walls: [
                wall("south", [0, 0], [6000, 0]),
                wall("east", [6000, 0], [6000, 4000], glazed),
                wall("north", [6000, 4000], [0, 4000]),
                wall("west", [0, 4000], [0, 0]),
              ],
              rooms: [{ id: "room", name: "Room", walls: ["south", "east", "north", "west"].map((ref) => ({ ref })) }],
            },
          ],
          roofs: [
            {
              id: "r",
              name: "Roof",
              level: "ground",
              pitch: 30,
              edges: [
                { ref: "south" },
                { ref: "east", type: "gable" },
                { ref: "north" },
                { ref: "west", type: "gable" },
              ],
            },
          ],
        },
      ],
    } as JsonPlan).buildings[0];
    const geometry = roofGeometry(building.roofs[0])!;
    const east = building.levels[0].walls[1];
    const { points } = glazedWallTop(east, 0, 4, [geometry], eavesSoffits([geometry]));
    // Not raised under the gable
    expect(Math.max(...points.map(([, height]) => height))).toBeCloseTo(building.levels[0].framingHeight.metres);
    // The east gable is open over the whole wall; the west one is closed by its timber wall
    const gaps = gableGaps(geometry);
    expect(gaps.some((gap) => gap.wall === east && gap.to - gap.from > 4)).toBe(true);
    expect(gaps.some((gap) => gap.wall.id === "west" && gap.to - gap.from > 1)).toBe(false);
    // Its frame is laid out up to the top
    const cells = glazedWallCells(east, 0, 4, 2.4);
    expect(cells).toHaveLength(1);
    expect(cells[0].top).toBeCloseTo(2.35);
  });
});
