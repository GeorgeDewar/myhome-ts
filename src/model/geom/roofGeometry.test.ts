import { Distance } from "./Distance";
import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import type { JsonPlan, JsonRoof, JsonWall } from "../json/Document";
import { faceHeight, roofGeometry, roofProfileAlong } from "./roofGeometry";
import { pointInPolygon } from "./roomPolygon";

const wall = (id: string, start: [number, number], end: [number, number]): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
});

// A 10m by 4m box of 90mm walls, on a level whose framing is 2.4m tall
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

const planWith = (roofs: JsonRoof[], defaults = {}) =>
  Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500, gableOverhang: 300, ...defaults } },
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

// A lean-to on the south side of the box, 2.5m deep, at its east end
const leanTo = [
  wall("ltWest", [6000, 0], [6000, -2500]),
  wall("ltFront", [6000, -2500], [10000, -2500]),
  wall("ltEast", [10000, -2500], [10000, 0]),
];

const leanToPlan = (pitch: number) =>
  Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500, gableOverhang: 300 } },
    buildings: [
      {
        id: "test",
        name: "Test",
        levels: [{ id: "ground", number: 0, name: "Ground", totalHeight: 2400, walls: [...box, ...leanTo] }],
        roofs: [
          { id: "house", name: "House", level: "ground", pitch: 30, edges: edges(["south", "east", "north", "west"]) },
          {
            id: "leanTo",
            name: "Lean-to",
            level: "ground",
            pitch,
            overhang: 0,
            eavesHeight: 2000,
            edges: edges(["ltWest", "ltFront", "ltEast", "south"], ["ltWest", "ltEast", "south"]),
          },
        ],
      },
    ],
  } as JsonPlan).buildings[0];

describe("roofGeometry", () => {
  it("is the same whichever way round its edges are listed", () => {
    const profiles = (refs: string[]) => {
      const roof = { id: "roof", name: "Roof", level: "ground", pitch: 30, edges: edges(refs, ["east"]) };
      const building = planWith([roof]);
      const geometry = roofGeometry(building.roofs[0])!;
      return building.levels[0].walls.map((item) => roofProfileAlong(geometry, item));
    };
    const forwards = profiles(["south", "east", "north", "west"]);
    // The gable's peak is over the middle of its wall
    expect(Math.max(...forwards[1].flat().map(([, height]) => height))).toBeGreaterThan(3.5);
    const backwards = profiles(["west", "north", "east", "south"]);
    expect(backwards.map((stretches) => stretches.length)).toEqual(forwards.map((stretches) => stretches.length));
    backwards.flat(3).forEach((value, index) => expect(value).toBeCloseTo(forwards.flat(3)[index], 6));
  });

  it("rises from its own eaves height, where the roof sets one", () => {
    const geometry = roofGeometry(leanToPlan(8.5).roofs[1])!;
    expect(geometry.base).toBeCloseTo(2);
    const [face] = geometry.faces;
    expect(faceHeight(geometry, face, { x: 8, y: -2.545 })).toBeCloseTo(2);
  });

  it("is cut away under the eaves of another roof whose fascia it runs into", () => {
    // At 8.5° it reaches the house's eaves line, 2m back, at about 2.3m: between the bottom of its 200mm fascia and
    // its top, at 2.4m
    const building = leanToPlan(8.5);
    const leanToRoof = roofGeometry(building.roofs[1])!;
    expect(leanToRoof.cuts).toHaveLength(1);
    expect(leanToRoof.wallCuts).toHaveLength(0);
    const covered = (x: number, y: number) =>
      leanToRoof.faces.some((face) => face.pieces.some((piece) => pointInPolygon({ x, y }, piece)));
    expect(covered(8, -1.5)).toBe(true);
    // It stops at the house's fascia, 545mm out from the wall's line
    expect(covered(8, -0.6)).toBe(true);
    expect(covered(8, -0.5)).toBe(false);
    expect(covered(8, -0.2)).toBe(false);
    // The house's roof isn't cut by it
    expect(roofGeometry(building.roofs[0])!.cuts).toHaveLength(0);
  });

  it("is cut away in the same way where its walls in line are of different widths", () => {
    // The east side's framing steps out 30mm part of the way along
    const json = leanToPlan(8.5).plan!.toJson();
    const level = json.buildings![0].levels[0];
    level.walls = [
      ...level.walls!.filter(({ id }) => id !== "ltEast"),
      wall("ltEast", [10000, -2500], [10000, -1500]),
      { ...wall("ltEastWide", [10000, -1500], [10000, 0]), width: 150 },
    ];
    json.buildings![0].roofs![1].edges = edges(
      ["ltWest", "ltFront", "ltEast", "ltEastWide", "south"],
      ["ltWest", "ltEast", "ltEastWide", "south"],
    );
    expect(roofGeometry(Plan.fromJson(json).buildings[0].roofs[1])!.cuts).toHaveLength(1);
  });

  it("isn't cut under another roof's eaves that it passes below or above", () => {
    // At 2°, about 2.07m at the house's eaves line, below its fascia; at 20°, about 2.73m, above it
    for (const pitch of [2, 20]) expect(roofGeometry(leanToPlan(pitch).roofs[1])!.cuts).toHaveLength(0);
  });

  it("rises from the eaves at the level above's floor, over the joists carried out to them", () => {
    const building = planWith([
      { id: "r", name: "Roof", level: "ground", pitch: 45, edges: edges(["south", "east", "north", "west"]) },
    ]);
    const geometry = roofGeometry(building.roofs[0])!;
    expect(geometry.base).toBeCloseTo(2.4);
    expect(geometry.faces).toHaveLength(4);
    const south = geometry.faces.find((face) => face.edges[0].wall.id === "south")!;
    // The eaves are 500mm out from the outside face of the framing, 45mm out from the wall's line, and the plane is at
    // the floor above there
    expect(Math.min(...geometry.outline.map((point) => point.y))).toBeCloseTo(-0.545);
    expect(faceHeight(geometry, south, { x: 5, y: -0.545 })).toBeCloseTo(2.4);
    // So over the framing it is as much higher at 45°
    expect(faceHeight(geometry, south, { x: 5, y: -0.045 })).toBeCloseTo(2.9);
    const ridge = geometry.lines.find((line) => line.kind === "ridge")!;
    expect(ridge.fromHeight).toBeCloseTo(2.4 + 2.545);
    expect(geometry.lines.filter((line) => line.kind === "hip")).toHaveLength(4);
  });

  it("makes gables, with the ridge running out to the verges", () => {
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
    expect(geometry.faces).toHaveLength(2);
    const ridge = geometry.lines.find((line) => line.kind === "ridge")!;
    const xs = [ridge.from.x, ridge.to.x].sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-0.345);
    expect(xs[1]).toBeCloseTo(10.345);
    // The gable wall under it rises to the ridge in the middle
    const profile = roofProfileAlong(
      geometry,
      building.levels[0].walls.find((w) => w.id === "west")!,
    );
    expect(profile).toHaveLength(1);
    expect(Math.max(...profile[0].map(([, height]) => height))).toBeCloseTo(2.4 + 2.545);
  });

  it("is cut away where a higher roof's walls rise through it", () => {
    const building = planWith([
      { id: "lower", name: "Lower", level: "ground", edges: edges(["south", "east", "north", "west"], ["west"]) },
      { id: "upper", name: "Upper", level: "upper", edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
    ]);
    const lower = roofGeometry(building.roofs[0])!;
    expect(lower.cuts).toHaveLength(1);
    // Nothing of the lower roof is left inside the upper storey's framing
    for (const x of [0.5, 3, 5.5]) {
      for (const y of [0.5, 2, 3.5]) {
        const covered = lower.faces.some((face) => face.pieces.some((piece) => pointInPolygon({ x, y }, piece)));
        expect(covered).toBe(false);
      }
    }
    // Nor is the verge beside it, where its wall is in line with the gable below
    expect(lower.faces.some((face) => face.pieces.some((piece) => pointInPolygon({ x: -0.2, y: 2 }, piece)))).toBe(
      false,
    );
    // But the verge carries on beyond it, and the roof is there beyond the upper storey
    expect(lower.faces.some((face) => face.pieces.some((piece) => pointInPolygon({ x: -0.2, y: -0.3 }, piece)))).toBe(
      true,
    );
    expect(lower.faces.some((face) => face.pieces.some((piece) => pointInPolygon({ x: 8, y: 2 }, piece)))).toBe(true);
    // The west gable wall is under the upper storey all the way along, so it isn't raised
    expect(
      roofProfileAlong(
        lower,
        building.levels[0].walls.find((w) => w.id === "west")!,
      ),
    ).toHaveLength(0);
    // The east end is still a full hip beyond the upper storey
    expect(lower.lines.some((line) => line.kind === "ridge")).toBe(true);
    expect(roofGeometry(building.roofs[1])!.cuts).toHaveLength(0);
  });

  it("is cut away right up to walls in line but with thinner framing, leaving nothing inside them to flash", () => {
    const building = planWith([
      { id: "lower", name: "Lower", level: "ground", edges: edges(["south", "east", "north", "west"], ["west"]) },
      { id: "upper", name: "Upper", level: "upper", edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
    ]);
    for (const wall of building.levels[1].walls) wall.explicitWidth = Distance.fromJson(88);
    const lower = roofGeometry(building.roofs[0])!;
    expect(lower.cuts).toHaveLength(1);
  });

  it("carries the cut out through the eaves only beside walls in line with the walls below, however wide the eaves", () => {
    // The upper storey stands back 1.2m from the south wall, and in line with the north wall
    const building = Plan.fromJson({
      buildings: [
        {
          id: "test",
          name: "Test",
          levels: [
            { id: "ground", number: 0, name: "Ground", totalHeight: 2400, walls: box },
            {
              id: "upper",
              number: 1,
              name: "Upper",
              totalHeight: 2400,
              walls: [
                wall("uSouth", [0, 1200], [6000, 1200]),
                wall("uEast", [6000, 1200], [6000, 4000]),
                wall("uNorth", [6000, 4000], [0, 4000]),
                wall("uWest", [0, 4000], [0, 1200]),
              ],
            },
          ],
          roofs: [
            {
              id: "lower",
              name: "Lower",
              level: "ground",
              pitch: 20,
              overhang: 400,
              edges: [{ ref: "south", overhang: 1300 }, { ref: "east" }, { ref: "north" }, { ref: "west" }],
            },
            { id: "upper", name: "Upper", level: "upper", edges: edges(["uSouth", "uEast", "uNorth", "uWest"]) },
          ],
        },
      ],
    } as JsonPlan).buildings[0];
    const geometry = roofGeometry(building.roofs[0])!;
    const covered = (point: { x: number; y: number }) =>
      geometry.faces.some((face) => face.pieces.some((piece) => pointInPolygon(point, piece)));
    // Just outside the south wall, under the wide eaves, more than the eaves' width from the storey's wall: still roof
    expect(covered({ x: 3, y: -0.12 })).toBe(true);
    // Beside the storey's north wall, in line with the wall below: cut away through the eaves
    expect(covered({ x: 3, y: 4.2 })).toBe(false);
    expect(covered({ x: 8, y: 4.2 })).toBe(true);
  });

  it("takes walls in line whose ends nearly meet, as plans drawn by hand have, as one edge", () => {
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
              walls: [
                wall("south", [0, 0], [10000, 0]),
                wall("east", [10000, 0], [10000, 4000]),
                wall("north", [10000, 4000], [0, 4000]),
                wall("westA", [0, 4000], [0, 2000]),
                wall("westB", [5, 2000], [5, 0]),
              ],
            },
          ],
          roofs: [
            { id: "r", name: "Roof", level: "ground", edges: edges(["south", "east", "north", "westA", "westB"]) },
          ],
        },
      ],
    } as JsonPlan).buildings[0];
    const geometry = roofGeometry(building.roofs[0])!;
    expect(geometry.faces).toHaveLength(4);
    expect(geometry.faces.find((face) => face.edges.length === 2)?.edges.map((edge) => edge.wall.id)).toEqual([
      "westA",
      "westB",
    ]);
  });

  it("gives nothing for edges that don't make an outline, or that are all gables", () => {
    const building = planWith([
      { id: "a", name: "A", level: "ground", edges: edges(["south", "east", "north"]) },
      {
        id: "b",
        name: "B",
        level: "ground",
        edges: edges(["south", "east", "north", "west"], ["south", "east", "north", "west"]),
      },
    ]);
    expect(roofGeometry(building.roofs[0])).toBeUndefined();
    expect(roofGeometry(building.roofs[1])).toBeUndefined();
  });
});
