import { describe, expect, it } from "vitest";
import type { Polygon } from "polygon-clipping";
import { Plan } from "../Plan";
import type { JsonPlan, JsonRoof, JsonWall } from "../json/Document";
import { faceHeight, roofGeometry } from "./roofGeometry";
import { pointInPolygon } from "./roomPolygon";
import {
  FLASHING_UPSTAND_METRES,
  RIDGE_FLASHING_COVER_METRES,
  heightAt,
  indoorSoffitHeights,
  roofEdgeFinishes,
  roofFlashings,
  roofPolycarbonate,
  roofRidgeFlashings,
  roofingPieces,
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
        id: "test",
        name: "Test",
        levels: [
          { id: "ground", number: 0, name: "Ground", totalHeight: 2400, walls: box },
          { id: "upper", number: 1, name: "Upper", totalHeight: 2400, walls: upper },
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
      { id: "r", name: "Roof", level: "ground", pitch: 45, edges: edges(["south", "east", "north", "west"]) },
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

  it("puts the soffit at its height where that is set, with the roof up from it unless it has its own eaves height", () => {
    const parts = (more: Partial<JsonRoof>) => {
      const roof = {
        id: "r",
        name: "Roof",
        level: "ground",
        pitch: 45,
        edges: edges(["south", "east", "north", "west"]),
      };
      const defaults = { roof: { soffit: { height: 2100, lip: 30 } } };
      return roofEdgeFinishes(roofGeometry(planWith([{ ...roof, defaults, ...more }]).roofs[0])!);
    };
    const heights = (all: RoofFinishPart[], kind: RoofFinishPart["kind"]) => {
      const [{ bottom, top }] = ofKind(all, kind);
      return [heightAt(bottom, { x: 0, y: 0 }), heightAt(top, { x: 0, y: 0 })].map((height) =>
        Math.round(height * 1000),
      );
    };
    expect(heights(parts({}), "fascia")).toEqual([2070, 2270]);
    expect(heights(parts({}), "eavesSoffit")).toEqual([2100, 2106]);
    expect(heights(parts({ eavesHeight: 2250 }), "fascia")).toEqual([2050, 2250]);
    expect(heights(parts({ eavesHeight: 2250 }), "eavesSoffit")).toEqual([2100, 2106]);
  });

  it("follows the rake under a verge, with barge boards and soffit ends at the eaves", () => {
    const building = planWith([
      {
        id: "r",
        name: "Roof",
        level: "ground",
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
      [{ id: "r", name: "Roof", level: "ground", pitch: 30, edges: edges(["south", "east", "north", "west"]) }],
      { soffit: { type: "none" }, fascia: { depth: 150, thickness: 40 } },
    );
    const parts = roofEdgeFinishes(roofGeometry(building.roofs[0])!);
    expect(parts.every((part) => part.kind === "fascia")).toBe(true);
    expect(heightAt(parts[0].bottom, { x: 0, y: 0 })).toBeCloseTo(2.25);
    expect(area(parts.flatMap((part) => part.polygons))).toBeCloseTo(11.09 * 5.09 - 11.01 * 5.01, 6);
  });

  it("stops the fascia and soffit where a storey above cuts the roof away", () => {
    const building = planWith([
      { id: "lower", name: "Lower", level: "ground", pitch: 30, edges: edges(["south", "east", "north", "west"]) },
      { id: "upper", name: "Upper", level: "upper", pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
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
          id: "test",
          name: "Test",
          levels: [
            {
              id: "ground",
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
                { id: "house", name: "House", walls: ["south", "east", "north", "west"].map((ref) => ({ ref })) },
                {
                  id: "verandah",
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
              level: "ground",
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

describe("roofEdgeFinishes under an eave across a room", () => {
  // A sunroom 3m deep along the box's south wall, with walls of its own, crossed 1m out by a virtual wall that is the
  // roof's eaves line, as where a room is built under an existing eave. The house's room has no ceiling either.
  const planWithSunroom = (sunroomCeiling: "none" | "plasterboard") =>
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
                ...box,
                wall("sEast", [10000, 0], [10000, -3000]),
                wall("sSouth", [10000, -3000], [0, -3000]),
                wall("sWest", [0, -3000], [0, 0]),
                { ...wall("eaves", [0, -1000], [10000, -1000]), virtual: true },
              ],
              rooms: [
                {
                  id: "house",
                  name: "House",
                  walls: ["south", "east", "north", "west"].map((ref) => ({ ref })),
                  defaults: { ceiling: { lining: { type: "none" } } },
                },
                {
                  id: "sunroom",
                  name: "Sunroom",
                  walls: ["south", "sEast", "sSouth", "sWest"].map((ref) => ({ ref })),
                  defaults: { ceiling: { lining: { type: sunroomCeiling } } },
                },
              ],
            },
          ],
          roofs: [
            { id: "r", name: "Roof", level: "ground", pitch: 20, edges: edges(["eaves", "sEast", "north", "sWest"]) },
          ],
        },
      ],
    } as JsonPlan).buildings[0];
  const soffitCovers = (building: ReturnType<typeof planWithSunroom>) => {
    const [soffit] = ofKind(roofEdgeFinishes(roofGeometry(building.roofs[0])!), "eavesSoffit");
    const inRing = (x: number, y: number, ring: [number, number][]) =>
      pointInPolygon(
        { x, y },
        ring.slice(0, -1).map(([px, py]) => ({ x: px, y: py })),
      );
    return (x: number, y: number) =>
      soffit.polygons.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((hole) => inRing(x, y, hole)));
  };

  it("carries the soffit back across a room with no ceiling that the eaves line crosses, to its walls", () => {
    const building = planWithSunroom("none");
    const covers = soffitCovers(building);
    // Under the eave outside the eaves line, inside the room back to the south wall, but not past the fascia, nor over
    // the house's room with no ceiling, which no eaves line crosses
    expect(covers(5, -1.3)).toBe(true);
    expect(covers(5, -0.5)).toBe(true);
    expect(covers(5, -0.06)).toBe(true);
    expect(covers(5, -2)).toBe(false);
    expect(covers(5, 1)).toBe(false);
    const sunroom = building.levels[0].rooms[1];
    expect([...indoorSoffitHeights([roofGeometry(building.roofs[0])!]).keys()]).toEqual([sunroom]);
  });

  it("isn't carried over the room's ceiling", () => {
    const building = planWithSunroom("plasterboard");
    const covers = soffitCovers(building);
    expect(covers(5, -1.3)).toBe(true);
    expect(covers(5, -0.5)).toBe(false);
    expect(indoorSoffitHeights([roofGeometry(building.roofs[0])!]).size).toBe(0);
  });
});

describe("roofFlashings", () => {
  const building = planWith([
    { id: "lower", name: "Lower", level: "ground", pitch: 30, edges: edges(["south", "east", "north", "west"]) },
    { id: "upper", name: "Upper", level: "upper", pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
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
        { id: "lower", name: "Lower", level: "ground", pitch: 30, edges: edges(["south", "east", "north", "west"]) },
        { id: "upper", name: "Upper", level: "upper", pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
      ],
      { roofing: { type: "none" } },
    );
    expect(roofFlashings(roofGeometry(bare.roofs[0])!)).toHaveLength(0);
  });
});

describe("roofRidgeFlashings", () => {
  const sides = ["south", "east", "north", "west"];
  const geometryOf = (edgesOf: JsonRoof["edges"], roof = {}, others: JsonRoof[] = []) =>
    roofGeometry(
      planWith([{ id: "r", name: "Roof", level: "ground", pitch: 30, edges: edgesOf }, ...others], roof).roofs[0],
    )!;
  /** The heights of the caps' tops over a point just to each side of it, along y. */
  const topsAcross = (parts: RoofFinishPart[], at: { x: number; y: number }) =>
    [-1e-4, 1e-4].map((by) => {
      const point = { x: at.x, y: at.y + by };
      const over = parts.filter((part) =>
        part.polygons.some(([outer]) =>
          pointInPolygon(
            point,
            outer.slice(0, -1).map(([x, y]) => ({ x, y })),
          ),
        ),
      );
      expect(over).toHaveLength(1);
      return heightAt(over[0].top, point);
    });

  it("folds a cap over a gable roof's ridge, from verge to verge, its cover measured down the slope", () => {
    const geometry = geometryOf(edges(sides, ["east", "west"]));
    const caps = roofRidgeFlashings(geometry);
    expect(caps).toHaveLength(2);
    const [ridge] = geometry.lines;
    const length = Math.hypot(ridge.to.x - ridge.from.x, ridge.to.y - ridge.from.y);
    for (const cap of caps) {
      const width = RIDGE_FLASHING_COVER_METRES * Math.cos(Math.PI / 6);
      expect(area(cap.polygons)).toBeCloseTo(length * width, 4);
    }
    const [a, b] = topsAcross(caps, { x: 5, y: ridge.from.y });
    expect(a).toBeCloseTo(b, 6);
    // Clear of the crests, which stand above the plane by the sheet's depth square to it
    expect(a).toBeGreaterThan(ridge.fromHeight + 0.017 / Math.cos(Math.PI / 6));
  });

  it("joins the ridge and hips of a hip roof into one part for each plane", () => {
    const geometry = geometryOf(edges(sides));
    const caps = roofRidgeFlashings(geometry);
    expect(caps).toHaveLength(4);
    for (const cap of caps) expect(cap.polygons).toHaveLength(1);
    // Out along the hips past the corners of the roofing, 50mm past the eaves each way, and its 17mm crests, which lean
    // out with the slope, by 5mm
    const past = 0.05 + 0.017 * Math.sin(Math.PI / 6) + 0.005;
    for (const eaves of geometry.outline) {
      const corner = { x: eaves.x + Math.sign(eaves.x - 5) * past, y: eaves.y + Math.sign(eaves.y - 2) * past };
      const nearest = Math.min(
        ...caps.flatMap(points).map((point) => Math.hypot(point.x - corner.x, point.y - corner.y)),
      );
      expect(nearest).toBeLessThan(1e-5);
    }
  });

  it("meets at the fold where the planes' pitches differ", () => {
    const geometry = geometryOf([
      { ref: "south", pitch: 20 },
      { ref: "east", type: "gable" },
      { ref: "north", pitch: 45 },
      { ref: "west", type: "gable" },
    ]);
    const caps = roofRidgeFlashings(geometry);
    const [a, b] = topsAcross(caps, { x: 5, y: geometry.lines[0].from.y });
    expect(Math.abs(a - b)).toBeLessThan(1e-3);
  });

  it("stops where a storey above cuts the roof away", () => {
    const geometry = geometryOf(edges(sides, ["east", "west"]), {}, [
      { id: "u", name: "Upper", level: "upper", pitch: 30, edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
    ]);
    const xs = roofRidgeFlashings(geometry)
      .flatMap(points)
      .map(({ x }) => x);
    expect(Math.min(...xs)).toBeCloseTo(6.045, 5);
    expect(Math.max(...xs)).toBeCloseTo(Math.max(...geometry.outline.map(({ x }) => x)), 5);
  });

  it("leaves out valleys", () => {
    const corners: [number, number][] = [
      [0, 0],
      [10000, 0],
      [10000, 4000],
      [4000, 4000],
      [4000, 9000],
      [0, 9000],
    ];
    const walls = corners.map((corner, index) => wall(`w${index}`, corner, corners[(index + 1) % corners.length]));
    const building = Plan.fromJson({
      buildings: [
        {
          id: "test",
          name: "Test",
          levels: [{ id: "ground", number: 0, name: "Ground", totalHeight: 2400, walls }],
          roofs: [{ id: "r", name: "Roof", level: "ground", pitch: 30, edges: edges(walls.map(({ id }) => id)) }],
        },
      ],
    } as JsonPlan).buildings[0];
    const geometry = roofGeometry(building.roofs[0])!;
    const caps = roofRidgeFlashings(geometry);
    const covers = ({ x, y }: { x: number; y: number }) =>
      [-0.01, 0.01].some((by) =>
        caps.some((cap) =>
          cap.polygons.some(([outer]) =>
            pointInPolygon(
              { x: x + by, y },
              outer.slice(0, -1).map(([px, py]) => ({ x: px, y: py })),
            ),
          ),
        ),
      );
    const middle = ({ from, to }: (typeof geometry.lines)[number]) => ({
      x: (from.x + to.x) / 2,
      y: (from.y + to.y) / 2,
    });
    const valleys = geometry.lines.filter(({ kind }) => kind === "valley");
    expect(valleys.length).toBeGreaterThan(0);
    for (const line of valleys) expect(covers(middle(line))).toBe(false);
    for (const line of geometry.lines.filter(({ kind }) => kind === "hip")) expect(covers(middle(line))).toBe(true);
  });

  it("leaves caps out without roofing", () => {
    expect(roofRidgeFlashings(geometryOf(edges(sides), { roofing: { type: "none" } }))).toHaveLength(0);
  });
});

describe("roofPolycarbonate", () => {
  // A lean-to over the box: one plane falling to the south, gables on the other sides
  const leanTo = (roofing = {}) =>
    roofGeometry(
      planWith(
        [
          {
            id: "r",
            name: "Roof",
            level: "ground",
            pitch: 10,
            edges: edges(["south", "east", "north", "west"], ["east", "north", "west"]),
          },
        ],
        { roofing: { type: "polycarbonate", ...roofing } },
      ).roofs[0],
    )!;

  it("lays a sheet over the plane, as thick as set square to it", () => {
    const geometry = leanTo({ polycarbonate: { thickness: 16 } });
    const [sheet] = ofKind(roofPolycarbonate(geometry), "polycarbonate");
    const [face] = geometry.faces;
    expect(area(sheet.polygons)).toBeCloseTo(
      area(
        roofingPieces(geometry, face).map((piece) => [
          piece.map(({ x, y }) => [x, y] as [number, number]).concat([[piece[0].x, piece[0].y]]),
        ]),
      ),
      6,
    );
    const point = { x: 5, y: 2 };
    expect(heightAt(sheet.bottom, point)).toBeCloseTo(faceHeight(geometry, face, point), 9);
    expect(heightAt(sheet.top, point) - heightAt(sheet.bottom, point)).toBeCloseTo(
      0.016 / Math.cos((10 * Math.PI) / 180),
      9,
    );
    expect(roofRidgeFlashings(geometry)).toEqual([]);
  });

  it("spaces bars evenly across the plane, edge to edge, no further apart than set", () => {
    const geometry = leanTo({ polycarbonate: { bars: { centreSpacing: 1000, width: 40, depth: 70 } } });
    const bars = ofKind(roofPolycarbonate(geometry), "glazingBar");
    // From the west gable's overhang to the east's, past the walls' outer faces: 10.69m across, so 11 gaps of no more than 1m
    const unders = bars.filter((_, index) => index % 2 === 0);
    expect(unders).toHaveLength(12);
    const centres = unders.map((bar) => {
      const xs = points(bar).map((point) => point.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.04, 9);
      return (Math.max(...xs) + Math.min(...xs)) / 2;
    });
    expect(centres[0]).toBeCloseTo(-0.345 + 0.02, 9);
    expect(centres.at(-1)).toBeCloseTo(10.345 - 0.02, 9);
    const gaps = centres.slice(1).map((centre, index) => centre - centres[index]);
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0], 5);
    // Under the sheet by their depth, square to the plane
    const point = points(unders[3])[0];
    const [face] = geometry.faces;
    expect(heightAt(unders[3].top, point)).toBeCloseTo(faceHeight(geometry, face, point), 9);
    expect(heightAt(unders[3].top, point) - heightAt(unders[3].bottom, point)).toBeCloseTo(
      0.07 / Math.cos((10 * Math.PI) / 180),
      9,
    );
  });

  it("is nothing for other roofing", () => {
    expect(roofPolycarbonate(leanTo({ type: "profiledMetal" }))).toEqual([]);
  });
});

describe("roofingPieces", () => {
  const sides = ["south", "east", "north", "west"];
  const geometryOf = (edgesOf: JsonRoof["edges"], roof = {}) =>
    roofGeometry(planWith([{ id: "r", name: "Roof", level: "ground", pitch: 30, edges: edgesOf }], roof).roofs[0])!;
  const roofedArea = (geometry: ReturnType<typeof geometryOf>) =>
    area(
      geometry.faces.flatMap((face) =>
        roofingPieces(geometry, face).map((piece): Polygon => [[...piece, piece[0]].map(({ x, y }) => [x, y])]),
      ),
    );

  it("carries on 50mm past the eaves into the gutters, but not past the verges", () => {
    // Walls 10.09m by 4.09m outside, with 500mm eaves and 300mm verges
    expect(roofedArea(geometryOf(edges(sides)))).toBeCloseTo(11.19 * 5.19);
    expect(roofedArea(geometryOf(edges(sides, ["east", "west"])))).toBeCloseTo(10.69 * 5.19);
  });

  it("stops at the fascia without gutters", () => {
    expect(roofedArea(geometryOf(edges(sides), { gutter: { type: "none" } }))).toBeCloseTo(11.09 * 5.09);
  });

  it("meets where the planes do past a hip between different pitches", () => {
    const geometry = geometryOf([
      { ref: "south", pitch: 20 },
      { ref: "east", pitch: 45 },
      { ref: "north", pitch: 20 },
      { ref: "west", pitch: 45 },
    ]);
    expect(roofedArea(geometry)).toBeCloseTo(11.19 * 5.19);
    const past = (id: string) => {
      const face = geometry.faces.find((candidate) => candidate.edges[0].wall.id === id)!;
      return { face, corners: roofingPieces(geometry, face).at(-1)! };
    };
    const [south, east] = [past("south"), past("east")];
    const shared = south.corners.filter((p) => east.corners.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6));
    expect(shared).toHaveLength(2);
    for (const point of shared) {
      expect(faceHeight(geometry, south.face, point)).toBeCloseTo(faceHeight(geometry, east.face, point), 6);
    }
  });
});
