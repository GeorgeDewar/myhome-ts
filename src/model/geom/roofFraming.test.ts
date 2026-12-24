import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import type { JsonPlan, JsonRoof, JsonRoofFramingDefaults, JsonWall } from "../json/Document";
import { heightAt } from "./roofFinishes";
import { hasNoValleys, roofFraming, type Truss } from "./roofFraming";
import { faceHeight, roofGeometry, type RoofGeometry } from "./roofGeometry";

const wall = (id: string, start: [number, number], end: [number, number], more = {}): JsonWall =>
  ({ id, type: "timberFramed", start, end, ...more }) as JsonWall;

// A 10m by 6m box of 90mm walls, with a storey over its west 6m, set back 2m from the south
const box = [
  wall("south", [0, 0], [10000, 0]),
  wall("east", [10000, 0], [10000, 6000]),
  wall("north", [10000, 6000], [0, 6000]),
  wall("west", [0, 6000], [0, 0]),
];
const storey = [
  wall("uSouth", [0, 2000], [6000, 2000]),
  wall("uEast", [6000, 2000], [6000, 6000]),
  wall("uNorth", [6000, 6000], [0, 6000]),
  wall("uWest", [0, 6000], [0, 2000]),
];
const all = ["south", "east", "north", "west"];

const framed = (
  gables: string[],
  {
    framing = {},
    walls = box,
    upper = [],
    refs = all,
    roof = {},
  }: {
    framing?: JsonRoofFramingDefaults;
    walls?: JsonWall[];
    upper?: JsonWall[];
    refs?: string[];
    roof?: Partial<JsonRoof>;
  } = {},
) => {
  const plan = Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500, gableOverhang: 300, pitch: 25, framing: { type: "trusses", ...framing } } },
    buildings: [
      {
        name: "Test",
        levels: [
          { number: 0, name: "Ground", totalHeight: 2400, walls },
          { number: 1, name: "Upper", totalHeight: 2400, walls: upper },
        ],
        roofs: [
          {
            id: "r",
            name: "Roof",
            level: 0,
            edges: refs.map((ref) => (gables.includes(ref) ? { ref, type: "gable" } : { ref })),
            ...roof,
          },
          // A storey cuts the roof where its own roof stands on it
          ...(upper.length > 0
            ? [{ id: "u", name: "Upper", level: 1, edges: upper.map(({ id }) => ({ ref: id })) }]
            : []),
        ],
      },
    ],
  } as JsonPlan);
  const geometry = roofGeometry(plan.buildings[0].roofs[0])!;
  return { geometry, pieces: roofFraming(geometry)! };
};

const middle = ({ outline: [ring] }: Truss) => ({
  x: (Math.min(...ring.map(([x]) => x)) + Math.max(...ring.map(([x]) => x))) / 2,
  y: (Math.min(...ring.map(([, y]) => y)) + Math.max(...ring.map(([, y]) => y))) / 2,
});
const ofKind = (trusses: Truss[], kind: Truss["kind"]) => trusses.filter((truss) => truss.kind === kind);
const membersOf = (truss: Truss, kind: string) => truss.members.filter((member) => member.kind === kind);

/** The corners of every member, at both sides of its thickness. */
const corners = (trusses: Truss[]) =>
  trusses.flatMap(({ members }) =>
    members.flatMap(({ origin, along, polygon, thickness }) =>
      polygon.flatMap(([distance, height]) =>
        [-0.5, 0.5].map((side) => ({
          x: origin.x + along.x * distance - along.y * side * thickness,
          y: origin.y + along.y * distance + along.x * side * thickness,
          height,
        })),
      ),
    ),
  );
/** How far under every plane the highest corner of the trusses is; a roof without valleys is the lowest of them. */
const clearance = (geometry: RoofGeometry, trusses: Truss[]) =>
  Math.min(
    ...corners(trusses).map(({ height, ...point }) =>
      Math.min(...geometry.faces.map((face) => faceHeight(geometry, face, point) - height)),
    ),
  );

describe("trusses", () => {
  it("are left out unless a type is set", () => {
    const { geometry } = framed(["east", "west"], { framing: { type: "none" } });
    expect(roofFraming(geometry)).toBeUndefined();
  });

  it("stand across a gable roof's ridge at set centres from one gable's wall, clear of both", () => {
    const { geometry, pieces } = framed(["east", "west"]);
    const positions = pieces.trusses.map((truss) => middle(truss).x).sort((a, b) => a - b);
    const gaps = positions.slice(1).map((position, index) => position - positions[index]);
    expect(positions).toHaveLength(11);
    for (const gap of gaps) expect(gap).toBeCloseTo(0.9);
    // One end is a full bay from its gable's wall, and the other bay is what is left
    const bays = [positions[0], 10 - positions.at(-1)!].sort((a, b) => a - b);
    expect(bays[0]).toBeCloseTo(0.1);
    expect(bays[1]).toBeCloseTo(0.9);
    // The tops are under the purlins, which are square to the slope
    expect(clearance(geometry, pieces.trusses)).toBeCloseTo(0.045 / Math.cos((25 * Math.PI) / 180));
  });

  it("sit on the walls, their bottom chords carried on past them to run into the top chords", () => {
    // High enough over the walls that the chords meet 300mm outside them
    const slope = Math.tan((25 * Math.PI) / 180);
    const drop = (0.045 + 0.09) / Math.cos((25 * Math.PI) / 180);
    const eavesHeight = Math.round((2.49 + drop - 0.2 * slope) * 1000);
    const { pieces } = framed(["east", "west"], { roof: { eavesHeight } });
    for (const truss of pieces.trusses) {
      const bottoms = membersOf(truss, "bottomChord");
      const along = corners([{ ...truss, members: bottoms }]);
      expect(Math.min(...along.map(({ height }) => height))).toBeCloseTo(2.4);
      const top = along.filter(({ height }) => height > 2.489).map(({ y }) => y);
      expect(Math.min(...top)).toBeCloseTo(-0.345, 2);
      expect(Math.max(...top)).toBeCloseTo(6.345, 2);
      // As deep past the walls as between them, though the soffit is higher there
      const under = along.filter(({ height }) => height < 2.401).map(({ y }) => y);
      expect(Math.min(...under)).toBeLessThan(-0.345);
      // No upright is needed over the walls
      const webs = corners([{ ...truss, members: membersOf(truss, "web") }]);
      expect(Math.min(...webs.map(({ y }) => y))).toBeGreaterThan(0.5);
      const tops = corners([{ ...truss, members: membersOf(truss, "topChord") }]);
      expect(Math.min(...tops.map(({ y }) => y))).toBeCloseTo(-0.52);
    }
  });

  it("run in a direction that is set, still under the roof", () => {
    const { geometry, pieces } = framed(["east", "west"], { framing: { trusses: { direction: 0 } } });
    const across = pieces.trusses.filter((truss) => truss.kind === "truss");
    expect(across.length).toBeGreaterThan(0);
    for (const truss of across) for (const member of truss.members) expect(member.along.y).toBeCloseTo(0);
    expect(clearance(geometry, pieces.trusses)).toBeGreaterThan(0.044);
  });

  it("carry a hip end on a girder, with members under the hips and short trusses out to the walls", () => {
    const { geometry, pieces } = framed([], { framing: { trusses: { hipGirderDistance: 1800 } } });
    const girders = ofKind(pieces.trusses, "girder");
    expect(girders).toHaveLength(4);
    const westernmost = Math.min(...girders.map((girder) => middle(girder).x));
    expect(westernmost).toBeCloseTo(-0.045 + 1.8 - 0.0225);
    // Flat on top
    for (const girder of girders) expect(membersOf(girder, "topChord")).toHaveLength(3);
    expect(ofKind(pieces.trusses, "hip")).toHaveLength(4);
    expect(ofKind(pieces.trusses, "jack").length).toBeGreaterThan(8);
    expect(clearance(geometry, pieces.trusses)).toBeGreaterThan(0.044);
  });

  it("stop against the storey above, and stay above the soffit", () => {
    const { geometry, pieces } = framed(["east", "west"], { upper: storey, roof: { eavesHeight: 2500 } });
    const under = pieces.trusses.filter((truss) => middle(truss).x < 5.9);
    expect(under.length).toBeGreaterThan(5);
    for (const truss of under) {
      expect(Math.max(...corners([truss]).map(({ y }) => y))).toBeLessThanOrEqual(1.956);
      // An upright against the wall
      const webs = membersOf(truss, "web").flatMap((web) => corners([{ ...truss, members: [web] }]));
      expect(Math.max(...webs.map(({ y }) => y))).toBeCloseTo(Math.max(...corners([truss]).map(({ y }) => y)));
    }
    const past = pieces.trusses.filter((truss) => middle(truss).x > 6.1);
    for (const truss of past) expect(membersOf(truss, "topChord")).toHaveLength(2);
    const soffit = geometry.base - 0.2 + 0.02;
    for (const { y, height } of corners(pieces.trusses)) if (y < -0.05) expect(height).toBeGreaterThan(soffit);
  });

  it("are left out under valleys, where only purlins are drawn", () => {
    const walls = [
      wall("a", [0, 0], [10000, 0]),
      wall("b", [10000, 0], [10000, 4000]),
      wall("c", [10000, 4000], [4000, 4000]),
      wall("d", [4000, 4000], [4000, 9000]),
      wall("e", [4000, 9000], [0, 9000]),
      wall("f", [0, 9000], [0, 0]),
    ];
    const { geometry, pieces } = framed([], { walls, refs: ["a", "b", "c", "d", "e", "f"] });
    expect(hasNoValleys(geometry)).toBe(false);
    expect(pieces.trusses).toHaveLength(0);
    expect(pieces.purlins.length).toBeGreaterThan(0);
  });
});

describe("purlins", () => {
  it("run in rows no further apart than set, straight under the roofing and out past the gables", () => {
    const { geometry, pieces } = framed(["east", "west"]);
    expect(pieces.purlins).toHaveLength(2);
    const [{ polygons, top }] = pieces.purlins;
    // From the eaves to the ridge is 3.9m down the slope
    expect(polygons).toHaveLength(6);
    const ys = polygons.map(([ring]) => Math.min(...ring.map(([, y]) => y))).sort((a, b) => a - b);
    const cosine = Math.cos((25 * Math.PI) / 180);
    for (let index = 1; index < ys.length; index++) {
      expect(ys[index] - ys[index - 1]).toBeLessThanOrEqual(0.9 * cosine + 1e-6);
    }
    const xs = polygons.flatMap(([ring]) => ring.map(([x]) => x));
    expect(Math.min(...xs)).toBeCloseTo(-0.045 - 0.3 + 0.025);
    expect(Math.max(...xs)).toBeCloseTo(10.045 + 0.3 - 0.025);
    const [[x, y]] = polygons[0][0].map(([px, py]) => [px, py]);
    expect(
      Math.min(
        ...geometry.faces.map((face) => Math.abs(faceHeight(geometry, face, { x, y }) - heightAt(top, { x, y }))),
      ),
    ).toBeCloseTo(0);
  });

  it("can be left out, with the trusses directly under the roofing", () => {
    const { geometry, pieces } = framed(["east", "west"], { framing: { purlins: { type: "none" } } });
    expect(pieces.purlins).toHaveLength(0);
    expect(clearance(geometry, pieces.trusses)).toBeCloseTo(0);
  });
});
