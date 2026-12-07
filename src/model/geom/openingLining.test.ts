import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import type { JsonOpening } from "../json/Document";
import { archedLiningPieces, archPoints, bareRevealPieces, liningPieces, openingArch } from "./openingLining";

// A wall with a room against face A, so that face A is interior and face B exterior
const openingIn = (opening: Partial<JsonOpening>, defaults = {}) => {
  const walls = [
    {
      id: "north",
      start: [0, 0],
      end: [4000, 0],
      width: 100,
      openings: [{ id: "o", width: 1000, distanceAlongWall: 2000, ...opening }],
    },
    { id: "east", start: [4000, 0], end: [4000, 4000] },
    { id: "south", start: [4000, 4000], end: [0, 4000] },
    { id: "west", start: [0, 4000], end: [0, 0] },
  ];
  const plan = Plan.fromJson({
    defaults,
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls,
            rooms: [{ name: "Room", walls: walls.map(({ id }) => ({ ref: id })) }],
          } as never,
        ],
      },
    ],
  });
  return plan.buildings[0].levels[0].walls[0].openings[0];
};

const bounds = { wallLength: 4, wallHeight: 2.4, revealA: 0.05, revealB: -0.05 };

describe("opening lining geometry", () => {
  it("places the head and bottom across the full outer width and the sides between them", () => {
    const opening = openingIn({ height: 1000, distanceFromFloor: 900 }, { openingLining: { thickness: 20 } });
    const pieces = Object.fromEntries(liningPieces(opening, bounds).map((piece) => [piece.side, piece]));
    expect(pieces.head).toMatchObject({ xMin: 1.48, xMax: 2.52, yMin: 1.9, yMax: 1.92 });
    expect(pieces.bottom).toMatchObject({ xMin: 1.48, xMax: 2.52, yMin: 0.88, yMax: 0.9 });
    expect(pieces.left).toMatchObject({ xMin: 1.48, xMax: 1.5, yMin: 0.9, yMax: 1.9 });
    expect(pieces.right).toMatchObject({ xMin: 2.5, xMax: 2.52, yMin: 0.9, yMax: 1.9 });
  });

  it("projects beyond each face by the interior or exterior projection", () => {
    const opening = openingIn({}, { openingLining: { interiorProjection: 8, exteriorProjection: 2 } });
    const [head] = liningPieces(opening, bounds);
    expect(head.zMax).toBeCloseTo(0.058);
    expect(head.zMin).toBeCloseTo(-0.052);
  });

  it("omits sides with no thickness and clips pieces to the floor, wall ends and height", () => {
    const opening = openingIn({
      distanceAlongWall: 490,
      width: 1000,
      height: 2400,
      lining: { left: { thickness: 0 } },
    });
    const pieces = liningPieces(opening, bounds);
    // The bottom is below the floor and the head above the wall, so only the right side remains
    expect(pieces.map((piece) => piece.side)).toEqual(["right"]);
    expect(pieces[0]).toMatchObject({ yMin: 0, yMax: 2.4 });

    const atEnd = openingIn({ distanceAlongWall: 500, width: 1000, height: 1000, distanceFromFloor: 500 });
    const head = liningPieces(atEnd, bounds).find((piece) => piece.side === "head")!;
    expect(head.xMin).toBe(0);
  });

  it("finishes the bare sides of an opening without a lining, across the reveal and inside the opening", () => {
    const opening = openingIn({ height: 2000, lining: { thickness: 0, projectionA: 10, head: { thickness: 19 } } });
    expect(liningPieces(opening, bounds).map((piece) => piece.side)).toEqual(["head"]);
    const bare = bareRevealPieces(opening, bounds);
    expect(bare.map((piece) => piece.side)).toEqual(["left", "right"]);
    const left = bare[0];
    // Just inside the opening's left edge, spanning the reveal without the projection
    expect(left.xMin).toBeCloseTo(1.5);
    expect(left.xMax - left.xMin).toBeCloseTo(0.0005);
    expect([left.zMin, left.zMax]).toEqual([-0.05, 0.05]);
    // The bottom is at the floor, so there is nothing to finish there
    expect(bare.some((piece) => piece.side === "bottom")).toBe(false);
  });

  it("curves the head of an arched opening and stops its sides at the spring line", () => {
    const opening = openingIn({ shape: "halfCircleArch", height: 2000 }, { openingLining: { thickness: 20 } });
    // Half the 1m width rises from 1.5m to the top at 2m
    expect(openingArch(opening)).toEqual({ centre: 2, spring: 1.5, radiusX: 0.5, radiusY: 0.5 });
    const pieces = Object.fromEntries(liningPieces(opening, bounds).map((piece) => [piece.side, piece]));
    expect(Object.keys(pieces)).toEqual(["left", "right"]);
    expect(pieces.left).toMatchObject({ yMin: 0, yMax: 1.5 });
    const [head] = archedLiningPieces(opening, bounds);
    expect(head.inner.radiusX).toBeCloseTo(0.5);
    expect(head.outer.radiusX).toBeCloseTo(0.52);
    expect(head.outer.radiusY).toBeCloseTo(0.52);
    const points = archPoints(head.inner, 2);
    expect(points[0]).toEqual([2.5, 1.5]);
    expect(points[1][0]).toBeCloseTo(2);
    expect(points[1][1]).toBeCloseTo(2);
    expect(points[2][0]).toBeCloseTo(1.5);
  });

  it("finishes a bare arched head with a thin curve inside the arch", () => {
    const opening = openingIn({ shape: "halfCircleArch", width: 2000, height: 600, lining: { thickness: 0 } });
    // A low arch rises only the opening's height
    expect(openingArch(opening)).toMatchObject({ spring: 0, radiusX: 1, radiusY: 0.6 });
    expect(bareRevealPieces(opening, bounds)).toEqual([]);
    const [head] = archedLiningPieces(opening, bounds);
    expect(head.outer.radiusY).toBeCloseTo(0.6);
    expect(head.inner.radiusY).toBeCloseTo(0.5995);
    expect([head.zMin, head.zMax]).toEqual([-0.05, 0.05]);
  });

  it("has no arch for a rectangular opening", () => {
    expect(archedLiningPieces(openingIn({}), bounds)).toEqual([]);
  });
});
