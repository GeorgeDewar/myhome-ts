import { describe, expect, it } from "vitest";
import {
  claddingDepth,
  claddingSection,
  resolveWallCladding,
  type ProfiledMetalCladding,
  type Weatherboard,
} from "../cladding";
import { Plan } from "../Plan";
import { ringArea as area, wallCladdingPieces } from "./wallCladding";

const weatherboards = { type: "weatherboard", weatherboard: { thickness: 25 } } as const;

// A 4m by 3m room, clad in weatherboards 25mm deep. Its walls run clockwise, so face A of each is inside and face B
// outside. `south` can have an outdoor room (a verandah) against it, and `extra` adds walls and rooms.
const plan = ({
  openings = [] as object[],
  verandah = undefined as object | undefined,
  walls = [] as object[],
  rooms = [] as object[],
} = {}) =>
  Plan.fromJson({
    formatVersion: 4,
    defaults: { exteriorWall: { cladding: weatherboards } },
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              { id: "north", type: "timberFramed", start: [0, 0], end: [4000, 0], openings },
              { id: "east", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
              { id: "south", type: "timberFramed", start: [4000, 3000], end: [0, 3000] },
              { id: "west", type: "timberFramed", start: [0, 3000], end: [0, 0] },
              ...(verandah
                ? [
                    { id: "verandahEast", type: "timberFramed", start: [4000, 3000], end: [4000, 5000], virtual: true },
                    { id: "verandahSouth", type: "timberFramed", start: [4000, 5000], end: [0, 5000], virtual: true },
                    { id: "verandahWest", type: "timberFramed", start: [0, 5000], end: [0, 3000], virtual: true },
                  ]
                : []),
              ...walls,
            ],
            rooms: [
              { name: "Lounge", walls: [{ ref: "north" }, { ref: "east" }, { ref: "south" }, { ref: "west" }] },
              ...(verandah
                ? [
                    {
                      name: "Verandah",
                      outdoor: true,
                      ...verandah,
                      walls: [
                        { ref: "south" },
                        { ref: "verandahEast" },
                        { ref: "verandahSouth" },
                        { ref: "verandahWest" },
                      ],
                    },
                  ]
                : []),
              ...rooms,
            ],
          },
        ],
      },
    ],
  });

const level = (options?: Parameters<typeof plan>[0]) => plan(options).buildings[0].levels[0];
const wall = (options: Parameters<typeof plan>[0], id: string) => level(options).walls.find((w) => w.id === id)!;

describe("cladding resolution", () => {
  it("is none unless a scope chooses a type", () => {
    expect(resolveWallCladding([{ exteriorWall: { colour: "white" } }])).toBeUndefined();
  });

  it("takes each value from the nearest scope for its type, then the built-in values", () => {
    const cladding = resolveWallCladding([
      { exteriorWall: { cladding: { weatherboard: { cover: 170 } } } },
      { exteriorWall: { cladding: { type: "weatherboard", weatherboard: { cover: 120, cavity: 20 } } } },
    ]) as Weatherboard;
    expect(cladding.type).toBe("weatherboard");
    expect(cladding.cover.toJson()).toBe(170);
    expect(cladding.cavity.toJson()).toBe(20);
    expect(cladding.thickness.toJson()).toBe(25);
    expect(cladding.topThickness.toJson()).toBe(10);
    expect(cladding.colour).toBe("pine");
  });

  it("keeps the top thickness within the thickness", () => {
    const cladding = resolveWallCladding([
      { exteriorWall: { cladding: { type: "weatherboard", weatherboard: { thickness: 12, topThickness: 20 } } } },
    ]) as Weatherboard;
    expect(cladding.topThickness.toJson()).toBe(12);
  });

  it("gives weatherboards a section of sloping courses, one cover high", () => {
    const cladding = resolveWallCladding([{ exteriorWall: { cladding: weatherboards } }])!;
    expect(claddingSection(cladding)).toEqual({
      kind: "courses",
      pitch: 0.15,
      profile: [
        [0, 0],
        [0.025, 0],
        [0.01, 0.15],
        [0, 0.15],
      ],
      sheet: false,
      shaded: true,
    });
  });
});

describe("profiled metal cladding resolution", () => {
  it("takes the sheet's values and its own, then standard corrugate, vertical, on no cavity", () => {
    const cladding = resolveWallCladding([
      { exteriorWall: { cladding: { profiledMetal: { depth: 19 } } } },
      { exteriorWall: { cladding: { type: "profiledMetal", profiledMetal: { cavity: 20, direction: "horizontal" } } } },
    ]) as ProfiledMetalCladding;
    expect(cladding.type).toBe("profiledMetal");
    expect(cladding.profile).toBe("corrugate");
    expect(cladding.pitch.toJson()).toBe(76);
    expect(cladding.depth.toJson()).toBe(19);
    expect(cladding.direction).toBe("horizontal");
    expect(cladding.cavity.toJson()).toBe(20);
    expect(cladding.colour).toBe("grey");
    expect(claddingDepth(cladding).toJson()).toBe(39);
  });

  it("gives vertical sheets ribs and horizontal ones courses of a wave from trough to trough, one pitch long", () => {
    const section = (direction: "vertical" | "horizontal") =>
      claddingSection(
        resolveWallCladding([{ exteriorWall: { cladding: { type: "profiledMetal", profiledMetal: { direction } } } }])!,
      );
    expect(section("vertical").kind).toBe("ribs");
    expect(section("horizontal").kind).toBe("courses");
    const { pitch, profile, shaded } = section("vertical");
    expect(pitch).toBeCloseTo(0.076);
    expect(shaded).toBe(false);
    expect(section("vertical").sheet).toBe(true);
    expect(profile[0]).toEqual([0, 0]);
    expect(profile.at(-1)![0]).toBeCloseTo(0);
    expect(profile.at(-1)![1]).toBeCloseTo(0.076);
    expect(Math.max(...profile.map(([out]) => out))).toBeCloseTo(0.017);
  });
});

describe("a wall face's cladding", () => {
  it("clads exterior faces only, moving their finished face out", () => {
    const north = wall({}, "north");
    expect(north.claddingAt("A")).toBeUndefined();
    expect(north.claddingAt("B")?.type).toBe("weatherboard");
    expect(north.finishedOffset("B")).toBeCloseTo(0.07);
    expect(north.finishedOffset("A")).toBeCloseTo(0.045);
  });

  it("adds the cavity to the depth", () => {
    const cavity = Plan.fromJson({
      ...plan().toJson(),
      defaults: { exteriorWall: { cladding: { type: "weatherboard", weatherboard: { cavity: 20 } } } },
    });
    expect(cavity.buildings[0].levels[0].walls[0].finishedOffset("B")).toBeCloseTo(0.045 + 0.02 + 0.025);
  });

  it("takes the cladding of an outdoor room against the face", () => {
    const south = wall({ verandah: { defaults: { exteriorWall: { cladding: { type: "none" } } } } }, "south");
    expect(south.claddingAt("B")).toBeUndefined();
    expect(wall({ verandah: {} }, "south").claddingAt("B")?.type).toBe("weatherboard");
  });

  it("leaves virtual walls unclad", () => {
    expect(wall({ verandah: {} }, "verandahEast").claddingAt("A")).toBeUndefined();
  });
});

describe("wall cladding pieces", () => {
  it("clads the outside of each wall, mitred at the corners", () => {
    const pieces = wallCladdingPieces(level());
    expect(pieces.map((piece) => `${piece.wall.id} ${piece.face}`).sort()).toEqual([
      "east B",
      "north B",
      "south B",
      "west B",
    ]);
    const north = pieces.find((piece) => piece.wall.id === "north")!;
    expect(north.near).toBeCloseTo(-0.045);
    expect(north.far).toBeCloseTo(-0.07);
    // To the corners of the cladding, along the outer face
    expect(north.from).toBeCloseTo(-0.07);
    expect(north.to).toBeCloseTo(4.07);
    // A trapezoid, from the framing's outer corners to the cladding's
    expect(area(north.polygon[0])).toBeCloseTo(((4.09 + 4.14) / 2) * 0.025);
    // Together they fill the ring around the framing without overlapping
    const total = pieces.reduce((sum, piece) => sum + area(piece.polygon[0]), 0);
    expect(total).toBeCloseTo(4.14 * 3.14 - 4.09 * 3.09);
  });

  it("takes an outdoor room's cladding where the face is against it", () => {
    const none = wallCladdingPieces(
      level({ verandah: { defaults: { exteriorWall: { cladding: { type: "none" } } } } }),
    );
    // Room outlines meet at wall centrelines, so only slivers at the corners, outside the verandah's outline, remain
    expect(none.filter((piece) => piece.wall.id === "south").every((piece) => piece.to - piece.from <= 0.0701)).toBe(
      true,
    );
    const clad = wallCladdingPieces(level({ verandah: {} })).filter((piece) => piece.wall.id === "south");
    const longest = clad.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    expect(longest.room?.name).toBe("Verandah");
    expect(longest.to - longest.from).toBeCloseTo(4);
  });

  it("leaves faces against an indoor room unclad", () => {
    // A bedroom against the east wall
    const pieces = wallCladdingPieces(
      level({
        walls: [
          { id: "bedNorth", type: "timberFramed", start: [4000, 0], end: [7000, 0] },
          { id: "bedEast", type: "timberFramed", start: [7000, 0], end: [7000, 3000] },
          { id: "bedSouth", type: "timberFramed", start: [7000, 3000], end: [4000, 3000] },
        ],
        rooms: [
          { name: "Bedroom", walls: [{ ref: "bedNorth" }, { ref: "bedEast" }, { ref: "bedSouth" }, { ref: "east" }] },
        ],
      }),
    );
    expect(pieces.some((piece) => piece.wall.id === "east")).toBe(false);
    // The north walls continue in line, meeting square
    const norths = pieces.filter((piece) => piece.wall.id === "north" || piece.wall.id === "bedNorth");
    const total = norths.reduce((sum, piece) => sum + area(piece.polygon[0]), 0);
    expect(total).toBeCloseTo(((7.09 + 7.14) / 2) * 0.025);
  });

  it("ends square with the framing at a free end", () => {
    // A garden wall running out from the north-east corner
    const pieces = wallCladdingPieces(
      level({ walls: [{ id: "garden", type: "timberFramed", start: [4000, 0], end: [6000, 0] }] }),
    ).filter((piece) => piece.wall.id === "garden");
    expect(pieces.map((piece) => piece.face).sort()).toEqual(["A", "B"]);
    for (const piece of pieces) expect(piece.to).toBeCloseTo(2.045);
  });

  it("works out each building's level with its own defaults, when given the walls of several", () => {
    const json = plan().toJson();
    const shed = {
      name: "Shed",
      defaults: { exteriorWall: { cladding: { type: "none" as const } } },
      levels: [
        {
          number: 0,
          name: "Ground",
          walls: [
            { id: "shedNorth", type: "timberFramed" as const, start: [6000, 0], end: [8000, 0] },
            { id: "shedEast", type: "timberFramed" as const, start: [8000, 0], end: [8000, 2000] },
            { id: "shedSouth", type: "timberFramed" as const, start: [8000, 2000], end: [6000, 2000] },
            { id: "shedWest", type: "timberFramed" as const, start: [6000, 2000], end: [6000, 0] },
          ],
          rooms: [
            {
              name: "Shed",
              walls: [{ ref: "shedNorth" }, { ref: "shedEast" }, { ref: "shedSouth" }, { ref: "shedWest" }],
            },
          ],
        },
      ],
    };
    const both = Plan.fromJson({ ...json, buildings: [...(json.buildings ?? []), shed] });
    const pieces = wallCladdingPieces({ walls: both.getWallsOnLevel(0), rooms: both.getRoomsOnLevel(0) });
    expect(new Set(pieces.map((piece) => piece.wall.id))).toEqual(new Set(["north", "east", "south", "west"]));
  });

  it("ends the same where a glazed wall carries on in line, however deep its frame", () => {
    const east = (width: number) => {
      const glazed = { id: "glazed", type: "glazed", start: [4000, -2000], end: [4000, 0], width };
      return wallCladdingPieces(level({ walls: [glazed] }))
        .filter((piece) => piece.wall.id === "east")
        .map(({ from, to, polygon }) => ({ from, to, area: area(polygon[0]) }));
    };
    // As deep as the framing
    const [flush, ...others] = east(90);
    expect(others).toEqual([]);
    for (const width of [60, 92, 100, 200]) {
      const pieces = east(width);
      expect(pieces).toHaveLength(1);
      expect(pieces[0].from).toBeCloseTo(flush.from, 5);
      expect(pieces[0].to).toBeCloseTo(flush.to, 5);
      expect(pieces[0].area).toBeCloseTo(flush.area, 6);
    }
  });

  it("cuts openings out of the outlines only when asked", () => {
    const window = { id: "window", width: 1000, distanceAlongWall: 2000 };
    const north = (cutOpenings: boolean) =>
      wallCladdingPieces(level({ openings: [window] }), { cutOpenings }).filter((piece) => piece.wall.id === "north");
    expect(north(false)).toHaveLength(1);
    expect(north(true)).toHaveLength(2);
  });
});
