import { describe, expect, it } from "vitest";
import { Plan } from "../Plan";
import { wallLiningPieces } from "./wallLinings";

// Two 4m-wide rooms side by side, sharing the wall "middle": a lined bedroom on the left and an unlined garage on
// the right. Walls run clockwise around the bedroom, so face A of its walls is inside it.
const plan = (openings: object[] = []) =>
  Plan.fromJson({
    formatVersion: 3,
    defaults: { interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 10 } } } },
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              { id: "north", type: "timberFramed", start: [0, 0], end: [4000, 0], openings },
              { id: "middle", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
              { id: "south", type: "timberFramed", start: [4000, 3000], end: [0, 3000] },
              { id: "west", type: "timberFramed", start: [0, 3000], end: [0, 0] },
              { id: "garageNorth", type: "timberFramed", start: [4000, 0], end: [8000, 0] },
              { id: "garageEast", type: "timberFramed", start: [8000, 0], end: [8000, 3000] },
              { id: "garageSouth", type: "timberFramed", start: [8000, 3000], end: [4000, 3000] },
            ],
            rooms: [
              { name: "Bedroom", walls: [{ ref: "north" }, { ref: "middle" }, { ref: "south" }, { ref: "west" }] },
              {
                name: "Garage",
                defaults: { interiorWall: { lining: { type: "none" } } },
                walls: [{ ref: "garageNorth" }, { ref: "garageEast" }, { ref: "garageSouth" }, { ref: "middle" }],
              },
            ],
          },
        ],
      },
    ],
  });

describe("wall lining pieces", () => {
  it("lines the inside of each wall of a lined room, out from the framing, meeting at the corners", () => {
    const level = plan().buildings[0].levels[0];
    const pieces = wallLiningPieces(level);
    expect(pieces.map((piece) => `${piece.wall.id} ${piece.face}`).sort()).toEqual([
      "middle A",
      "north A",
      "south A",
      "west A",
    ]);
    const north = pieces.find((piece) => piece.wall.id === "north")!;
    expect(north.room.name).toBe("Bedroom");
    expect(north.near).toBeCloseTo(0.045);
    expect(north.far).toBeCloseTo(0.055);
    // From the face of one side wall's framing to the other's, so that the linings overlap at the corners
    expect(north.from).toBeCloseTo(0.045);
    expect(north.to).toBeCloseTo(3.955);
  });

  it("leaves the garage's side of the shared wall unlined", () => {
    const level = plan().buildings[0].levels[0];
    const middle = wallLiningPieces(level).filter((piece) => piece.wall.id === "middle");
    expect(middle).toHaveLength(1);
    expect(middle[0].room.name).toBe("Bedroom");
  });

  it("cuts openings out of the outlines only when asked", () => {
    const level = plan([{ id: "window", width: 1000, distanceAlongWall: 2000 }]).buildings[0].levels[0];
    const north = (cutOpenings: boolean) =>
      wallLiningPieces(level, { cutOpenings }).filter((piece) => piece.wall.id === "north");
    expect(north(false)).toHaveLength(1);
    const cut = north(true);
    expect(cut).toHaveLength(2);
    expect(cut.map((piece) => [piece.from, piece.to]).sort((a, b) => a[0] - b[0])).toEqual([
      [expect.closeTo(0.045), expect.closeTo(1.5)],
      [expect.closeTo(2.5), expect.closeTo(3.955)],
    ]);
  });

  it("gives openings a reveal that spans the framing and the lining on each side", () => {
    const level = plan([{ id: "window", width: 1000, distanceAlongWall: 2000 }]).buildings[0].levels[0];
    const opening = level.walls[0].openings[0];
    expect(opening.faceOffset("A")).toBeCloseTo(0.055);
    expect(opening.faceOffset("B")).toBeCloseTo(0.045);
  });
  it("lines the end of a wall at an outside corner of a room it isn't part of, as across a virtual wall", () => {
    // A hall along the bottom and a stair above its right-hand end, open to it across the virtual wall "open". The
    // stair's wall "side" ends at the hall's wall "top", leaving an outside corner that faces both rooms.
    const level = Plan.fromJson({
      formatVersion: 3,
      defaults: { interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 10 } } } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                { id: "top", type: "timberFramed", start: [0, 2000], end: [2000, 2000] },
                { id: "open", type: "timberFramed", start: [2000, 2000], end: [4000, 2000], virtual: true },
                { id: "side", type: "timberFramed", start: [2000, 4000], end: [2000, 2000] },
                { id: "stairEnd", type: "timberFramed", start: [4000, 2000], end: [4000, 4000] },
                { id: "stairBack", type: "timberFramed", start: [4000, 4000], end: [2000, 4000] },
                { id: "hallEnd", type: "timberFramed", start: [4000, 0], end: [4000, 2000] },
                { id: "hallBottom", type: "timberFramed", start: [0, 0], end: [4000, 0] },
                { id: "hallStart", type: "timberFramed", start: [0, 2000], end: [0, 0] },
              ],
              rooms: [
                {
                  name: "Hall",
                  walls: [
                    { ref: "hallBottom" },
                    { ref: "hallEnd" },
                    { ref: "open" },
                    { ref: "top" },
                    { ref: "hallStart" },
                  ],
                },
                { name: "Stair", walls: [{ ref: "open" }, { ref: "stairEnd" }, { ref: "stairBack" }, { ref: "side" }] },
              ],
            },
          ],
        },
      ],
    }).buildings[0].levels[0];
    const pieces = wallLiningPieces(level);
    const side = pieces.filter((piece) => piece.wall.id === "side" && piece.room.name === "Hall");
    // Past the end of "side", from the lining of "top" to the line of the virtual wall
    expect(side.map((piece) => [piece.from, piece.to])).toEqual([[expect.closeTo(2), expect.closeTo(2.045)]]);
    // The hall's own walls are lined as before, with no extra pieces where its own linings meet
    expect(
      pieces
        .filter((piece) => piece.room.name === "Hall")
        .map((piece) => piece.wall.id)
        .sort(),
    ).toEqual(["hallBottom", "hallEnd", "hallStart", "side", "top"]);
  });
  it("lines across the free end of a wall, past its outline", () => {
    const level = Plan.fromJson({
      formatVersion: 3,
      defaults: { interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 10 } } } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                { id: "north", type: "timberFramed", start: [0, 0], end: [4000, 0] },
                { id: "east", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
                { id: "south", type: "timberFramed", start: [4000, 3000], end: [0, 3000] },
                { id: "west", type: "timberFramed", start: [0, 3000], end: [0, 0] },
                { id: "stub", type: "timberFramed", start: [2000, 0], end: [2000, 1000] },
              ],
              rooms: [
                {
                  name: "Room",
                  walls: [
                    { ref: "north" },
                    { ref: "stub" },
                    { ref: "stub" },
                    { ref: "north" },
                    { ref: "east" },
                    { ref: "south" },
                    { ref: "west" },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }).buildings[0].levels[0];
    const ends = wallLiningPieces(level).filter((piece) => piece.face === "start" || piece.face === "end");
    expect(ends.map(({ wall, face, from, to, near, far }) => [wall.id, face, from, to, near, far])).toEqual([
      ["stub", "end", expect.closeTo(1.045), expect.closeTo(1.055), expect.closeTo(-0.055), expect.closeTo(0.055)],
    ]);
  });
});
