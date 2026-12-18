import { describe, expect, it } from "vitest";
import type { Polygon } from "polygon-clipping";
import { Plan } from "../Plan";
import type { JsonPlan, JsonRoof, JsonWall } from "../json/Document";
import { faceHeight, roofGeometry } from "./roofGeometry";
import { pointInPolygon } from "./roomPolygon";
import {
  FLASHING_UPSTAND_METRES,
  heightAt,
  roofEdgeFinishes,
  roofFlashings,
  roofingProfileAlong,
  type RoofFinishPart,
} from "./roofFinishes";

const wall = (id: string, start: [number, number], end: [number, number]): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
});

// A 10m by 4m box of 90mm walls, and a 6m by 4m storey over its west end
const box = [
  wall("south", [0, 0], [10000, 0]),
  wall("east", [10000, 0], [10000, 4000]),
  wall("north", [10000, 4000], [0, 4000]),
  wall("west", [0, 4000], [0, 0]),
];
const upper = [
  wall("uSouth", [0, 0], [6000, 0]),
  wall("uEast", [6000, 0], [6000, 4000]),
  wall("uNorth", [6000, 4000], [0, 4000]),
  wall("uWest", [0, 4000], [0, 0]),
];

const planWith = (roofs: JsonRoof[], roof = {}) =>
  Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500, gableOverhang: 300, ...roof } },
    buildings: [
      {
        name: "Test",
        levels: [
          { number: 0, name: "Ground", totalHeight: 2400, walls: box },
          { number: 1, name: "Upper", totalHeight: 2400, walls: upper },
        ],
        roofs,
      },
    ],
  } as JsonPlan).buildings[0];

const edges = (refs: string[], gables: string[] = []) =>
  refs.map((ref) => (gables.includes(ref) ? { ref, type: "gable" as const } : { ref }));

const area = (polygons: Polygon[]) =>
  polygons.reduce(
    (sum, polygon) =>
      sum +
      polygon.reduce((inner, ring, index) => {
        let twice = 0;
        for (let i = 0; i < ring.length - 1; i++) twice += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
        return inner + (index === 0 ? 1 : -1) * Math.abs(twice / 2);
      }, 0),
    0,
  );
const ofKind = (parts: RoofFinishPart[], kind: RoofFinishPart["kind"]) => parts.filter((part) => part.kind === kind);
const points = (part: RoofFinishPart) => part.polygons.flatMap((polygon) => polygon[0].map(([x, y]) => ({ x, y })));

describe("roofEdgeFinishes", () => {
  it("runs a fascia round a hip roof's eaves, with a level soffit the lip above its bottom edge", () => {
    const building = planWith([
      { id: "r", name: "Roof", level: 0, pitch: 45, edges: edges(["south", "east", "north", "west"]) },
    ]);
    const parts = roofEdgeFinishes(roofGeometry(building.roofs[0])!);
    const fascias = ofKind(parts, "fascia");
    expect(fascias).toHaveLength(4);
    for (const fascia of fascias) {
      expect(heightAt(fascia.top, { x: 0, y: 0 })).toBeCloseTo(2.4);
      expect(heightAt(fascia.bottom, { x: 0, y: 0 })).toBeCloseTo(2.2);
    }
    // The four boards make a band 25mm wide inside the outline, which is 500mm out from the framing's faces
    expect(area(fascias.flatMap((fascia) => fascia.polygons))).toBeCloseTo(11.09 * 5.09 - 11.04 * 5.04, 6);
    const [soffit] = ofKind(parts, "eavesSoffit");
    expect(heightAt(soffit.bottom, { x: 0, y: 0 })).toBeCloseTo(2.22);
    // From the walls out to the backs of the boards
    expect(area(soffit.polygons)).toBeCloseTo(11.04 * 5.04 - 10.09 * 4.09, 6);
    expect(ofKind(parts, "barge")).toHaveLength(0);
  });

  it("follows the rake under a verge, with barge boards and soffit ends at the eaves", () => {
    const building = planWith([
      {
        id: "r",
        name: "Roof",
        level: 0,
        pitch: 45,
        edges: edges(["south", "east", "north", "west"], ["east", "west"]),
      },
    ]);
    const geometry = roofGeometry(building.roofs[0])!;
    const parts = roofEdgeFinishes(geometry);
    // Each verge is over both planes, so each barge is in two
    expect(ofKind(parts, "fascia")).toHaveLength(2);
    expect(ofKind(parts, "barge")).toHaveLength(4);
    // The barge's top is the roof's plane: at the ridge, 2.545m in from the eaves, as high again at 45°
    const barges = ofKind(parts, "barge");
    const peak = Math.max(...barges.flatMap((barge) => points(barge).map((point) => heightAt(barge.top, point))));
    expect(peak).toBeCloseTo(2.4 + 2.545);
    // The level soffit is under the eaves between the gable walls' cladding; the verge soffits are under the verges,
    // out from the gable walls to the backs of the barges, eaves to eaves
    const [eaves] = ofKind(parts, "eavesSoffit");
    expect(area(eaves.polygons)).toBeCloseTo(2 * 10.09 * 0.475, 6);
    const verges = ofKind(parts, "vergeSoffit");
    expect(area(verges.flatMap((verge) => verge.polygons))).toBeCloseTo(2 * 0.275 * 5.04, 6);
    const highest = Math.max(...verges.flatMap((verge) => points(verge).map((point) => heightAt(verge.bottom, point))));
    expect(highest).toBeCloseTo(2.4 + 2.545 - 0.2 + 0.02);
    // Where the rake rises from the eaves, a soffit end closes the step up from the level soffit
    const ends = ofKind(parts, "soffitEnd");
    expect(ends.length).toBeGreaterThanOrEqual(4);
    for (const end of ends) expect(heightAt(end.bottom, points(end)[0])).toBeCloseTo(2.22);
  });

  it("leaves the eaves open without a soffit, with the fascia in the settings' size", () => {
    const building = planWith(
      [{ id: "r", name: "Roof", level: 0, pitch: 30, edges: edges(["south", "east", "north", "west"]) }],
      { soffit: { type: "none" }, fascia: { depth: 150, thickness: 40 } },
    );
    const parts = roofEdgeFinishes(roofGeometry(building.roofs[0])!);
    expect(parts.every((part) => part.kind === "fascia")).toBe(true);
    expect(heightAt(parts[0].bottom, { x: 0, y: 0 })).toBeCloseTo(2.25);
    expect(area(parts.flatMap((part) => part.polygons))).toBeCloseTo(11.09 * 5.09 - 11.01 * 5.01, 6);
  });

  it("stops the fascia and soffit where a storey above cuts the roof away", () => {
    const building = planWith([
      { id: "lower", name: "Lower", level: 0, pitch: 30, edges: edges(["south", "east", "north", "west"]) },
      { id: "upper", name: "Upper", level: 1, pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
    ]);
    const geometry = roofGeometry(building.roofs[0])!;
    const parts = roofEdgeFinishes(geometry);
    // The storey above stands in line with the west wall, and its cut carries out through the overhang beside it,
    // leaving only the corners
    const west = parts.filter((part) => points(part).some((point) => point.x < -0.1 && point.y > 0.5 && point.y < 3.5));
    expect(west).toHaveLength(0);
    const [soffit] = ofKind(parts, "eavesSoffit");
    expect(area(soffit.polygons)).toBeLessThan(11.04 * 5.04 - 10.09 * 4.09);
  });
});

describe("roofEdgeFinishes under a verandah", () => {
  it("carries the eaves soffit back across a verandah to the wall behind it", () => {
    // A verandah 2m deep along the box's south wall, behind virtual walls that the roof's outline follows
    const plan = Plan.fromJson({
      defaults: { roof: { eavesOverhang: 500 } },
      buildings: [
        {
          name: "Test",
          levels: [
            {
              number: 0,
              name: "Ground",
              totalHeight: 2400,
              walls: [
                ...box,
                { ...wall("vWest", [0, 0], [0, -2000]), virtual: true },
                { ...wall("vSouth", [0, -2000], [10000, -2000]), virtual: true },
                { ...wall("vEast", [10000, -2000], [10000, 0]), virtual: true },
              ],
              rooms: [
                { name: "House", walls: ["south", "east", "north", "west"].map((ref) => ({ ref })) },
                {
                  name: "Verandah",
                  outdoor: true,
                  walls: ["south", "vEast", "vSouth", "vWest"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
          roofs: [
            {
              id: "r",
              name: "Roof",
              level: 0,
              pitch: 20,
              edges: edges(["vSouth", "vEast", "east", "north", "west", "vWest"]),
            },
          ],
        },
      ],
    } as JsonPlan);
    const [soffit] = ofKind(roofEdgeFinishes(roofGeometry(plan.buildings[0].roofs[0])!), "eavesSoffit");
    const inRing = (x: number, y: number, ring: [number, number][]) =>
      pointInPolygon(
        { x, y },
        ring.slice(0, -1).map(([px, py]) => ({ x: px, y: py })),
      );
    const covers = (x: number, y: number) =>
      soffit.polygons.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((hole) => inRing(x, y, hole)));
    // Under the eaves, across the verandah, and back to the south wall's face, but not over the house
    expect(covers(5, -2.3)).toBe(true);
    expect(covers(5, -2)).toBe(true);
    expect(covers(5, -1)).toBe(true);
    expect(covers(5, -0.06)).toBe(true);
    expect(covers(5, 1)).toBe(false);
  });
});

describe("roofFlashings", () => {
  const building = planWith([
    { id: "lower", name: "Lower", level: 0, pitch: 30, edges: edges(["south", "east", "north", "west"]) },
    { id: "upper", name: "Upper", level: 1, pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
  ]);

  it("flashes the lower roof against the storey above, up its framing face and over the roofing", () => {
    const geometry = roofGeometry(building.roofs[0])!;
    const flashings = roofFlashings(geometry);
    expect(flashings.length).toBeGreaterThan(0);
    // Along the upper storey's east wall, whose framing face is at x = 6.045
    const east = flashings.filter((part) => points(part).every((point) => point.x > 6.04 && point.x < 6.3));
    expect(east.length).toBeGreaterThan(0);
    // Over the south plane, a metre in from the south wall
    const at = { x: 6.045, y: 1 };
    const upstand = east.find(
      (part) => heightAt(part.top, at) - heightAt(part.bottom, at) > 0.05 && points(part).some((point) => point.y < 1),
    )!;
    const face = geometry.faces.find((candidate) => candidate.edges[0].wall.id === "south")!;
    const roofing = roofingProfileAlong(geometry, at, { x: 6.045, y: 1.5 }, { x: 0.01, y: 0 })[0][0][1];
    expect(heightAt(upstand.bottom, at)).toBeCloseTo(roofing, 4);
    expect(roofing).toBeGreaterThan(faceHeight(geometry, face, at));
    expect(heightAt(upstand.top, at) - heightAt(upstand.bottom, at)).toBeCloseTo(FLASHING_UPSTAND_METRES);
    expect(roofFlashings(roofGeometry(building.roofs[1])!)).toHaveLength(0);
  });

  it("leaves flashings out without roofing", () => {
    const bare = planWith(
      [
        { id: "lower", name: "Lower", level: 0, pitch: 30, edges: edges(["south", "east", "north", "west"]) },
        { id: "upper", name: "Upper", level: 1, pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
      ],
      { roofing: { type: "none" } },
    );
    expect(roofFlashings(roofGeometry(bare.roofs[0])!)).toHaveLength(0);
  });
});
