import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import type { JsonOpening } from "../json/Document";
import { bareRevealPieces, liningPieces } from "./openingLining";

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
});
