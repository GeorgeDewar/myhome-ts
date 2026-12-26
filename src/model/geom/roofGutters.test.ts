import { describe, expect, it } from "vitest";
import { roofGuttersGeometry } from "../../graphics3d/roofMeshes";
import type { JsonPlan, JsonRoof, JsonWall } from "../json/Document";
import { Plan } from "../Plan";
import { roofGeometry } from "./roofGeometry";
import { roofGutters, type RoofGutters } from "./roofGutters";

const loop = (prefix: string, corners: [number, number][]): JsonWall[] =>
  corners.map((start, index) => ({
    id: `${prefix}${index}`,
    type: "timberFramed",
    start,
    end: corners[(index + 1) % corners.length],
  }));
const rectangle = (width: number, depth: number): [number, number][] => [
  [0, 0],
  [width, 0],
  [width, depth],
  [0, depth],
];
// A 10m by 4m box of 90mm walls, whose first wall is along y = 0
const box = loop("w", rectangle(10000, 4000));

const geometryOf = (walls: JsonWall[], { gables = [] as number[], roof = {}, upper = false } = {}) => {
  const edgesOf = (of: JsonWall[], gabled: number[]) =>
    of.map(({ id }, index) => (gabled.includes(index) ? { ref: id, type: "gable" as const } : { ref: id }));
  // A 6m by 4m storey over the west end, its walls in line with those below
  const storey = loop("u", rectangle(6000, 4000));
  const roofs: JsonRoof[] = [{ id: "r", name: "Roof", level: "ground", pitch: 30, edges: edgesOf(walls, gables) }];
  if (upper) roofs.push({ id: "u", name: "Upper", level: "upper", pitch: 30, edges: edgesOf(storey, []) });
  const plan = Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500, gableOverhang: 300, ...roof } },
    buildings: [
      {
        id: "test",
        name: "Test",
        levels: [
          { id: "ground", number: 0, name: "Ground", totalHeight: 2400, walls },
          { id: "upper", number: 1, name: "Upper", totalHeight: 2400, walls: storey },
        ],
        roofs,
      },
    ],
  } as JsonPlan);
  return roofGeometry(plan.buildings[0].roofs[0])!;
};

/** The volume inside the gutters' surface: that of their sheet, if it is closed and faces outwards. */
const volume = (gutters: RoofGutters) => {
  const position = roofGuttersGeometry(gutters, 0).getAttribute("position");
  let total = 0;
  for (let i = 0; i < position.count; i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map((j) => [position.getX(j), position.getY(j), position.getZ(j)]);
    total +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  return total;
};

describe("roofGutters", () => {
  it("runs round a hip roof's eaves, mitred at the corners, with its rim just below the fascia's top", () => {
    const geometry = geometryOf(box);
    const gutters = roofGutters(geometry)!;
    expect(gutters.runs).toHaveLength(4);
    expect(gutters.runs.flatMap(({ stops }) => stops)).not.toContain(true);
    gutters.runs.forEach(({ end }, index) => {
      const { start } = gutters.runs[(index + 1) % 4];
      end.forEach((point, at) => {
        expect(point.x).toBeCloseTo(start[at].x);
        expect(point.y).toBeCloseTo(start[at].y);
      });
    });
    const heights = gutters.profile.map(({ height }) => height);
    expect(Math.max(...heights)).toBeCloseTo(geometry.base - 0.005);
    expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(0.09);
    expect(Math.max(...gutters.profile.map(({ out }) => out))).toBeCloseTo(0.125);
  });

  it("is closed, facing outwards, in every shape", () => {
    for (const type of ["ogee", "quarterRound", "box"]) {
      const gutters = roofGutters(geometryOf(box, { roof: { gutter: { type } } }))!;
      const { section } = gutters;
      // The sheet's volume is its section swept along the eaves, each part of it as far round as it is out
      let expected = 0;
      section.forEach((p, index) => {
        const q = section[(index + 1) % section.length];
        const twice = p.out * q.height - q.out * p.height;
        expected += (twice / 2) * (2 * (11.09 + 5.09)) + (twice / 6) * (p.out + q.out) * 8;
      });
      expect(expected).toBeGreaterThan(0);
      expect(volume(gutters)).toBeCloseTo(expected, 5);
    }
  });

  it("stops at the verges of a gable roof, closed by plates", () => {
    const gutters = roofGutters(geometryOf(box, { gables: [1, 3] }))!;
    expect(gutters.runs.map(({ stops }) => stops)).toEqual([
      [true, true],
      [true, true],
    ]);
    const xs = gutters.runs.flatMap(({ start, end }) => [...start, ...end].map(({ x }) => x));
    expect(Math.min(...xs)).toBeCloseTo(-0.345);
    expect(Math.max(...xs)).toBeCloseTo(10.345);
  });

  it("turns an inside corner of the eaves", () => {
    const corners: [number, number][] = [
      [0, 0],
      [10000, 0],
      [10000, 4000],
      [4000, 4000],
      [4000, 9000],
      [0, 9000],
    ];
    const gutters = roofGutters(geometryOf(loop("w", corners)))!;
    expect(gutters.runs).toHaveLength(6);
    expect(gutters.runs.flatMap(({ stops }) => stops)).not.toContain(true);
    expect(volume(gutters)).toBeGreaterThan(0);
  });

  it("stops where a storey above cuts the eaves away", () => {
    const gutters = roofGutters(geometryOf(box, { upper: true }))!;
    const south = gutters.runs.find(({ out, end }) => out.y < -0.5 && end[0].x > 10)!;
    for (const { x } of south.start) expect(x).toBeCloseTo(6.045);
    expect(south.stops).toEqual([true, false]);
  });

  it("can be left out", () => {
    expect(roofGutters(geometryOf(box, { roof: { gutter: { type: "none" } } }))).toBeUndefined();
  });
});
