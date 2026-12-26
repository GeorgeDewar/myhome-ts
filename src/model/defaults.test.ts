import { describe, expect, it } from "vitest";
import { resolveDefault, resolveLiningProperty } from "./defaults";
import type { JsonPlan } from "./json/Document";
import { Distance } from "./geom/Distance";
import { Plan, PLAN_FORMAT_VERSION } from "./Plan";

const colours = [
  { id: "white", name: "White", value: "FFFFFF" },
  { id: "green", name: "Green", value: "00AA00" },
  { id: "brown", name: "Brown", value: "8B5A2B" },
  { id: "blue", name: "Blue", value: "0000AA" },
];

// A clockwise 4m square room: face A of every wall is inside the room, and face B is outside.
const squareWalls = [
  { id: "north", type: "timberFramed", start: [0, 0], end: [4000, 0] },
  { id: "east", type: "timberFramed", start: [4000, 0], end: [4000, 4000] },
  { id: "south", type: "timberFramed", start: [4000, 4000], end: [0, 4000] },
  { id: "west", type: "timberFramed", start: [0, 4000], end: [0, 0] },
];

const buildPlan = (overrides: Partial<JsonPlan> = {}) =>
  ({
    colours,
    defaults: {
      interiorWall: { colour: "white" },
      exteriorWall: { colour: "brown" },
      ceiling: { colour: "white", height: 2400 },
      wall: { timberFramed: { width: 90 } },
      interiorTrim: { colour: "white" },
      exteriorTrim: { colour: "green" },
      door: { thickness: 45, colour: "white", exterior: { colour: "green" } },
      window: { sash: { depth: 40, colour: "white" } },
    },
    buildings: [
      {
        id: "house",
        name: "House",
        defaults: { roof: { colour: "brown" }, interiorWall: { colour: "green" } },
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            walls: structuredClone(squareWalls),
            rooms: [{ id: "room", name: "Room", walls: squareWalls.map(({ id }) => ({ ref: id })) }],
          },
        ],
      },
    ],
    ...overrides,
  }) as JsonPlan;

// A kitchen on face A of a shared wall, with an opening in it, and a verandah on face B
const kitchenAndVerandah = (contents: object[]) =>
  Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              {
                id: "shared",
                start: [0, 0],
                end: [4000, 0],
                openings: [{ id: "opening", width: 1000, distanceAlongWall: 2000, contents }],
              },
              { id: "east", start: [4000, -2000], end: [4000, 3000] },
              { id: "south", start: [4000, 3000], end: [0, 3000] },
              { id: "west", start: [0, 3000], end: [0, -2000] },
              { id: "north", start: [0, -2000], end: [4000, -2000] },
            ],
            rooms: [
              { name: "Kitchen", walls: [{ ref: "shared" }, { ref: "east" }, { ref: "south" }, { ref: "west" }] },
              { name: "Verandah", walls: [{ ref: "shared" }, { ref: "west" }, { ref: "north" }, { ref: "east" }] },
            ],
          },
        ],
      },
    ],
    defaults: { door: { colour: "white", exterior: { colour: "green" } } },
    colours,
  });

describe("defaults resolution", () => {
  it("takes each property from the nearest scope that sets it", () => {
    const scopes = [
      { ceiling: { colour: "green" } },
      { ceiling: { colour: "white", height: 2700 } },
      { ceiling: { height: 2400 } },
    ];
    expect(resolveDefault(scopes, "ceiling", "colour")).toBe("green");
    expect(resolveDefault(scopes, "ceiling", "height")).toBe(2700);
    expect(resolveDefault(scopes, "roof", "colour")).toBeUndefined();
  });

  it("prefers a lining side's own value within a scope, but a nearer scope's value for all sides", () => {
    const outer = { openingLining: { thickness: 19, bottom: { thickness: 30 } } };
    expect(resolveLiningProperty([{}, outer], "bottom", "thickness")).toBe(30);
    expect(resolveLiningProperty([{}, outer], "head", "thickness")).toBe(19);
    expect(resolveLiningProperty([{ openingLining: { thickness: 12 } }, outer], "bottom", "thickness")).toBe(12);
    expect(resolveLiningProperty([{}, outer], "head", "colour")).toBeUndefined();
  });

  it("applies plan, building and level defaults to a level, and room defaults only inside the room", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].defaults = { ceiling: { height: 2700 } };
    document.buildings![0].levels[0].rooms![0].defaults = {
      interiorWall: { colour: "blue" },
      ceiling: { colour: "green" },
    };
    const plan = Plan.fromJson(document);
    const level = plan.buildings[0].levels[0];
    const room = level.rooms[0];

    expect(level.ceilingHeight?.metres).toBe(2.7);
    expect(resolveDefault(level.defaultsScopes(), "roof", "colour")).toBe("brown");
    expect(resolveDefault(level.defaultsScopes(), "interiorWall", "colour")).toBe("green");
    expect(resolveDefault(room.defaultsScopes(), "interiorWall", "colour")).toBe("blue");
    expect(resolveDefault(room.defaultsScopes(), "ceiling", "colour")).toBe("green");
    expect(resolveDefault(plan.defaultsScopes(), "interiorWall", "colour")).toBe("white");
  });

  it("uses the wall width default unless the wall has its own width", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].walls![1].width = 200;
    const walls = Plan.fromJson(document).buildings[0].levels[0].walls;
    expect(walls[0].width.metres).toBe(0.09);
    expect(walls[1].width.metres).toBe(0.2);
  });
});

describe("wall faces", () => {
  it("treats a face as exterior when no room lies against it", () => {
    const wall = Plan.fromJson(buildPlan()).buildings[0].levels[0].walls[0];
    expect(wall.roomAgainst("A")?.name).toBe("Room");
    expect(wall.isFaceExterior("A")).toBe(false);
    expect(wall.isFaceExterior("B")).toBe(true);
  });

  it("resolves face colours from the room, then the level, building and plan", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].rooms![0].defaults = { interiorWall: { colour: "blue" } };
    const walls = Plan.fromJson(document).buildings[0].levels[0].walls;

    expect(walls[0].faceColour("A")).toBe("blue");
    expect(walls[1].faceColour("B")).toBe("brown");
  });

  it("treats faces against an outdoor room as exterior", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].rooms![0].outdoor = true;
    const plan = Plan.fromJson(document);
    const wall = plan.buildings[0].levels[0].walls[0];
    expect(wall.isFaceExterior("A")).toBe(true);
    expect(plan.toJson().buildings?.[0].levels[0].rooms?.[0].outdoor).toBe(true);
  });

  it("faces a window's exterior towards an outdoor room on the other side of its wall", () => {
    // An indoor room below the wall, on face A, and an outdoor verandah above it, on face B
    const plan = kitchenAndVerandah([{ type: "Window", windowType: "awning" }]);
    const [level] = plan.buildings[0].levels;
    const opening = level.walls[0].openings[0];
    expect(level.walls[0].roomAgainst("A")?.name).toBe("Kitchen");
    // With rooms on both sides, face A is taken as the exterior
    expect(opening.windowExteriorFace()).toBe("A");
    level.rooms[1].outdoor = true;
    expect(opening.windowExteriorFace()).toBe("B");
  });

  it("treats faces against an attic space as exterior, so windows look out into it", () => {
    const plan = kitchenAndVerandah([{ type: "Window", windowType: "awning" }]);
    const [level] = plan.buildings[0].levels;
    const [wall] = level.walls;
    level.rooms[1].attic = true;
    expect(wall.isFaceExterior("B")).toBe(true);
    expect(wall.openings[0].windowExteriorFace()).toBe("B");
    expect(plan.toJson().buildings?.[0].levels[0].rooms?.[1].attic).toBe(true);
  });

  it("lines each interior face with its room's lining, and leaves exterior faces and virtual walls unlined", () => {
    const document = buildPlan();
    document.buildings![0].defaults = {
      interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 13, colour: "white" } } },
    };
    const plan = Plan.fromJson(document);
    const [north, east] = plan.buildings[0].levels[0].walls;
    expect(north.liningAt("A")).toEqual({ type: "plasterboard", thickness: Distance.fromJson(13), colour: "white" });
    expect(north.liningAt("B")).toBeUndefined();
    expect(north.finishedOffset("A")).toBeCloseTo(0.045 + 0.013);
    expect(north.finishedOffset("B")).toBeCloseTo(0.045);

    // A room can turn it off, and a thickness left unset is the type's built-in one
    const room = plan.buildings[0].levels[0].rooms[0];
    room.defaults = { interiorWall: { lining: { type: "none" } } };
    expect(north.liningAt("A")).toBeUndefined();
    plan.buildings[0].defaults = { interiorWall: { lining: { type: "plasterboard" } } };
    room.defaults = undefined;
    expect(north.liningAt("A")?.thickness.toJson()).toBe(10);

    east.virtual = true;
    expect(east.liningAt("A")).toBeUndefined();
    room.outdoor = true;
    expect(north.liningAt("A")).toBeUndefined();
  });

  it("finds the lining of the room against each stretch of a face", () => {
    const plan = kitchenAndVerandah([]);
    const [level] = plan.buildings[0].levels;
    level.rooms[0].defaults = { interiorWall: { lining: { type: "plasterboard" } } };
    const shared = level.walls[0];
    expect(shared.liningAt("A", 1)?.type).toBe("plasterboard");
    expect(shared.liningAt("B", 1)).toBeUndefined();
    // The west wall has the kitchen against one stretch and the verandah against the other
    const west = level.walls[3];
    const kitchenSide = west.roomAgainst("B", 1) === level.rooms[0] ? "B" : "A";
    expect(west.liningAt(kitchenSide, 1)?.type).toBe("plasterboard");
    expect(west.liningAt(kitchenSide, 4)).toBeUndefined();
  });

  it("does not apply room defaults to the outside of the room's walls", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].rooms![0].defaults = { interiorWall: { colour: "blue" } };
    const wall = Plan.fromJson(document).buildings[0].levels[0].walls[2];
    expect(wall.faceColour("B")).toBe("brown");
  });
});

describe("openings", () => {
  const withOpening = (wallIndex: number, opening: object) => {
    const document = buildPlan();
    document.buildings![0].levels[0].walls![wallIndex] = {
      ...squareWalls[wallIndex],
      openings: [{ id: "opening", width: 900, distanceAlongWall: 2000, ...opening }],
    } as never;
    return Plan.fromJson(document).buildings[0].levels[0].walls[wallIndex].openings[0];
  };

  it("resolves trim for each face", () => {
    const opening = withOpening(0, { faceA: { trim: { colour: "blue" } } });
    expect(opening.trimColour("A")).toBe("blue");
    expect(opening.trimColour("B")).toBe("green");
  });

  it("resolves lining properties from the opening's sides, then the opening, then defaults, then built-in values", () => {
    const opening = withOpening(0, {});
    expect(opening.liningThickness("head")).toBe(19);
    expect(opening.liningProjection("head", "A")).toBe(0);
    expect(opening.liningColour("head")).toBe("white");

    opening.wall!.level!.defaults = {
      openingLining: {
        colour: "cream",
        thickness: 20,
        interiorProjection: 8,
        exteriorProjection: 2,
        bottom: { colour: "brown" },
      },
    };
    expect(opening.liningColour("head")).toBe("cream");
    expect(opening.liningColour("bottom")).toBe("brown");
    expect(opening.liningThickness("left")).toBe(20);
    // Face A is inside the room and face B is outside it
    expect(opening.liningProjection("left", "A")).toBe(8);
    expect(opening.liningProjection("left", "B")).toBe(2);

    opening.lining = { colour: "blue", projectionB: 0, left: { thickness: 0, projectionA: 5 } };
    expect(opening.liningColour("bottom")).toBe("blue");
    expect(opening.liningThickness("left")).toBe(0);
    expect(opening.liningThickness("right")).toBe(20);
    expect(opening.liningProjection("left", "A")).toBe(5);
    expect(opening.liningProjection("right", "A")).toBe(8);
    expect(opening.liningProjection("right", "B")).toBe(0);
  });

  it("does not take lining defaults from rooms", () => {
    const opening = withOpening(0, {});
    opening.wall!.level!.rooms[0].defaults = { openingLining: { thickness: 5 } } as never;
    expect(opening.liningThickness("head")).toBe(19);
  });

  it("colours each face of a door from the defaults, with the exterior colour outside, unless the door has its own colour", () => {
    const door = { type: "StandardDoor", hingeSide: "left", swingDirection: "in" };
    const opening = withOpening(0, { contents: [door, { ...door, colour: "blue", thickness: 50 }] });
    const [defaultDoor, customDoor] = opening.contents;
    if (defaultDoor.type !== "StandardDoor" || customDoor.type !== "StandardDoor") throw new Error("Expected doors");

    expect(opening.doorColour(defaultDoor, "A")).toBe("white");
    expect(opening.doorColour(defaultDoor, "B")).toBe("green");
    expect(opening.doorThickness(defaultDoor).metres).toBe(0.045);
    expect(opening.doorColour(customDoor, "A")).toBe("blue");
    expect(opening.doorColour(customDoor, "B")).toBe("blue");
    expect(opening.doorThickness(customDoor).metres).toBe(0.05);
  });

  it("colours a door's edges like its face on the inside, unless the door or its edges have their own colour", () => {
    // The kitchen is on face A and the verandah, outdoors, on face B
    const plan = kitchenAndVerandah([{ type: "SlidingDoor", faceB: { colour: "blue" } }]);
    const opening = plan.buildings[0].levels[0].walls[0].openings[0];
    plan.buildings[0].levels[0].rooms[1].outdoor = true;
    const sliding = opening.contents[0];
    if (sliding.type !== "SlidingDoor") throw new Error("Expected a sliding door");

    expect(opening.doorInteriorFace()).toBe("A");
    expect([opening.doorColour(sliding, "A"), opening.doorColour(sliding, "B")]).toEqual(["white", "blue"]);
    expect(opening.doorEdgeColour(sliding)).toBe("white");
    sliding.colour = "brown";
    expect([opening.doorColour(sliding, "A"), opening.doorColour(sliding, "B")]).toEqual(["brown", "blue"]);
    expect(opening.doorEdgeColour(sliding)).toBe("brown");
    sliding.partColours = { ...sliding.partColours, edges: "green" };
    expect(opening.doorEdgeColour(sliding)).toBe("green");
    expect(sliding.toJson()).toMatchObject({ colour: "brown", faceB: { colour: "blue" }, edges: { colour: "green" } });
  });

  it("glazes a door from its own glazing, then the defaults, with bars as thick as the door and coloured like each face", () => {
    const door = { type: "StandardDoor", hingeSide: "left", swingDirection: "in" };
    const glazing = {
      type: "glazed",
      lites: { columns: 3, rows: 2 },
      widthBottom: 200,
      glassInset: 10,
      exterior: { bevelWidth: 5 },
      glazingBars: { width: 18 },
    };
    const opening = withOpening(0, { contents: [door, { ...door, glazing }] });
    const [solid, glazed] = opening.contents;
    if (solid.type !== "StandardDoor" || glazed.type !== "StandardDoor") throw new Error("Expected doors");

    expect(opening.doorGlazed(solid)).toBe(false);
    expect(opening.doorGlazed(glazed)).toBe(true);
    expect(opening.doorFrameWidth(glazed, "widthBottom")).toBe(200);
    expect(opening.doorFrameWidth(glazed, "widthTop")).toBe(120);
    expect(opening.doorGlassInset(glazed)).toBe(10);
    expect(opening.doorGlassInset(solid)).toBeUndefined();
    expect(opening.doorGlazingBevel(glazed, "exteriorBevelWidth")).toBe(5);
    expect(opening.doorGlazingBevel(glazed, "interiorBevelWidth")).toBe(0);
    expect(opening.doorGlazingBarDimension(glazed, "barWidth")).toBe(18);
    expect(opening.doorGlazingBarDimension(glazed, "barDepth")).toBe(45);
    expect([opening.doorGlazingBarColour(glazed, "A"), opening.doorGlazingBarColour(glazed, "B")]).toEqual([
      "white",
      "green",
    ]);
    expect(glazed.toJson().glazing).toEqual(glazing);

    opening.wall!.level!.defaults = {
      door: { glazing: { type: "glazed", widthTop: 100, glazingBars: { colour: "blue", depth: 25 } } },
    };
    expect(opening.doorGlazed(solid)).toBe(true);
    expect(opening.doorFrameWidth(solid, "widthTop")).toBe(100);
    expect(opening.doorGlazingBarDimension(glazed, "barDepth")).toBe(25);
    expect(opening.doorGlazingBarColour(glazed, "A")).toBe("blue");
    solid.glazingType = "none";
    expect(opening.doorGlazed(solid)).toBe(false);
    expect(solid.toJson().glazing).toEqual({ type: "none" });
  });

  it("decides which faces of an opening are exterior where it is, as a long wall can pass several rooms", () => {
    const door = { type: "StandardDoor", hingeSide: "left", swingDirection: "out" };
    // A kitchen on face A of a long wall, and on face B a verandah, outdoors, then a conservatory
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "long",
                  start: [0, 0],
                  end: [8000, 0],
                  openings: [
                    { id: "verandahDoor", width: 1000, distanceAlongWall: 2000, contents: [{ ...door }] },
                    { id: "conservatoryDoor", width: 1000, distanceAlongWall: 6500, contents: [{ ...door }] },
                  ],
                },
                { id: "east", start: [8000, 0], end: [8000, 3000] },
                { id: "south", start: [8000, 3000], end: [0, 3000] },
                { id: "west", start: [0, 3000], end: [0, 0] },
                { id: "verandahWest", start: [0, 0], end: [0, -2000] },
                { id: "verandahNorth", start: [0, -2000], end: [5000, -2000] },
                { id: "between", start: [5000, -2000], end: [5000, 0] },
                { id: "conservatoryNorth", start: [5000, -2000], end: [8000, -2000] },
                { id: "conservatoryEast", start: [8000, -2000], end: [8000, 0] },
              ],
              rooms: [
                { name: "Kitchen", walls: ["long", "east", "south", "west"].map((ref) => ({ ref })) },
                {
                  name: "Verandah",
                  outdoor: true,
                  walls: ["long", "between", "verandahNorth", "verandahWest"].map((ref) => ({ ref })),
                },
                {
                  name: "Conservatory",
                  walls: ["long", "conservatoryEast", "conservatoryNorth", "between"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
        },
      ],
      defaults: { door: { colour: "white", exterior: { colour: "green" } } },
      colours,
    });
    const wall = plan.buildings[0].levels[0].walls[0];
    const [verandahDoor, conservatoryDoor] = wall.openings;
    // The middle of the wall is against the verandah
    expect(wall.isFaceExterior("B")).toBe(true);
    expect(verandahDoor.isFaceExterior("B")).toBe(true);
    expect(conservatoryDoor.isFaceExterior("B")).toBe(false);
    const doorColours = (opening: (typeof wall.openings)[number]) => {
      const item = opening.contents[0];
      if (item.type !== "StandardDoor") throw new Error("Expected a door");
      return [opening.doorColour(item, "A"), opening.doorColour(item, "B")];
    };
    expect(doorColours(verandahDoor)).toEqual(["white", "green"]);
    expect(doorColours(conservatoryDoor)).toEqual(["white", "white"]);
    expect(verandahDoor.windowExteriorFace()).toBe("B");
    expect(conservatoryDoor.windowExteriorFace()).toBe("A");
  });

  it("uses the door colour on both faces when neither side of the wall is exterior", () => {
    const opening = kitchenAndVerandah([{ type: "SlidingDoor" }]).buildings[0].levels[0].walls[0].openings[0];
    const sliding = opening.contents[0];
    if (sliding.type !== "SlidingDoor") throw new Error("Expected a sliding door");

    expect(opening.doorColour(sliding, "A")).toBe("white");
    expect(opening.doorColour(sliding, "B")).toBe("white");
  });

  it("resolves the sash colour from the window, then defaults, independently of dimensions", () => {
    const opening = withOpening(0, {
      contents: [
        { type: "Window", windowType: "awning", sash: { widthTop: 60 } },
        { type: "Window", windowType: "awning", sash: { colour: "blue" } },
      ],
    });
    const [plain, blue] = opening.contents;
    if (plain.type !== "Window" || blue.type !== "Window") throw new Error("Expected windows");
    const level = opening.wall!.level!;
    expect(opening.sashColour(plain)).toBe("white");
    level.defaults = { window: { sash: { colour: "green", depth: 50 } } };
    expect(opening.sashColour(plain)).toBe("green");
    expect(opening.sashColour(blue)).toBe("blue");
    expect(opening.sashDimension(blue, "depth")).toBe(50);
    expect(opening.colourValue("green")).toBe("00AA00");
    expect(opening.colourValue("unknown")).toBeUndefined();
  });

  it("resolves sash dimensions from the window item, then defaults, then 35mm", () => {
    const opening = withOpening(0, { contents: [{ type: "Window", windowType: "awning", sash: { widthTop: 60 } }] });
    const window = opening.contents[0];
    if (window.type !== "Window") throw new Error("Expected a window");
    expect(opening.sashDimension(window, "widthTop")).toBe(60);
    expect(opening.sashDimension(window, "depth")).toBe(40);
    expect(opening.sashDimension(window, "widthLeft")).toBe(35);
    expect(opening.glassInset(window)).toBeUndefined();
    opening.wall!.level!.defaults = { window: { sash: { glassInset: 30 } } };
    expect(opening.glassInset(window)).toBe(30);
    window.sash!.glassInset = Distance.fromJson(25);
    expect(opening.glassInset(window)).toBe(25);
    expect(opening.inheritedGlassInset()).toBe(30);
  });

  it("resolves sash bevels from the window, then defaults, falling back to square edges", () => {
    const opening = withOpening(0, {
      contents: [{ type: "Window", windowType: "awning", sash: { interior: { bevelWidth: 3 } } }],
    });
    const window = opening.contents[0];
    if (window.type !== "Window") throw new Error("Expected a window");
    expect(opening.sashBevelDimension(window, "exteriorBevelWidth")).toBe(0);
    opening.wall!.level!.defaults = { window: { sash: { interior: { bevelWidth: 5, bevelDepth: 17 } } } };
    expect(opening.sashBevelDimension(window, "interiorBevelWidth")).toBe(3);
    expect(opening.inheritedSashBevelDimension("interiorBevelWidth")).toBe(5);
    expect(opening.sashBevelDimension(window, "interiorBevelDepth")).toBe(17);
  });

  it("resolves glazing bars from the window, then defaults, falling back to the sash and square edges", () => {
    const opening = withOpening(0, {
      contents: [
        { type: "Window", windowType: "awning", lites: { columns: 2 } },
        {
          type: "Window",
          windowType: "awning",
          glazingBars: { colour: "blue", width: 18, exterior: { bevelWidth: 5 } },
        },
      ],
    });
    const [plain, custom] = opening.contents;
    if (plain.type !== "Window" || custom.type !== "Window") throw new Error("Expected windows");
    expect(opening.glazingBarDimension(plain, "barWidth")).toBe(20);
    expect(opening.glazingBarDimension(plain, "barDepth")).toBe(40);
    expect(opening.glazingBarDimension(plain, "interiorBevelWidth")).toBe(0);
    expect(opening.glazingBarColour(plain)).toBe("white");
    opening.wall!.level!.defaults = {
      window: { glazingBars: { colour: "green", depth: 25, interior: { bevelWidth: 6, bevelDepth: 2 } } },
    };
    expect(opening.glazingBarColour(plain)).toBe("green");
    expect(opening.glazingBarColour(custom)).toBe("blue");
    expect(opening.glazingBarDimension(plain, "barDepth")).toBe(25);
    expect(opening.glazingBarDimension(custom, "barWidth")).toBe(18);
    expect(opening.inheritedGlazingBarDimension(custom, "barWidth")).toBe(20);
    expect(opening.glazingBarDimension(custom, "interiorBevelDepth")).toBe(2);
    expect(opening.glazingBarDimension(custom, "exteriorBevelWidth")).toBe(5);
    expect(opening.glazingBarDimension(custom, "exteriorBevelDepth")).toBe(0);
  });

  it("faces a window's exterior towards the wall's exterior face", () => {
    const opening = withOpening(0, {});
    expect(opening.windowExteriorFace()).toBe("B");
  });
});

describe("round-tripping and validation", () => {
  it("round-trips defaults at every level, walls, opening faces, and door colours", () => {
    const document = { formatVersion: PLAN_FORMAT_VERSION, ...buildPlan() };
    const level = document.buildings![0].levels[0];
    level.defaults = { ceiling: { height: 2700, colour: "white" }, roof: { colour: "green" } };
    level.rooms![0].defaults = {
      interiorWall: { colour: "blue", lining: { type: "plasterboard", plasterboard: { thickness: 13 } } },
      ceiling: { colour: "green" },
      interiorTrim: { colour: "brown" },
    };
    level.defaults.openingLining = {
      thickness: 18,
      interiorProjection: 8,
      head: { colour: "green", exteriorProjection: 0 },
    };
    level.walls![0] = {
      ...squareWalls[0],
      colour: "blue",
      openings: [
        {
          id: "opening",
          width: 900,
          distanceAlongWall: 2000,
          faceA: { trim: { colour: "white" } },
          lining: { colour: "white", projectionA: 8, bottom: { thickness: 0 }, head: { projectionB: 3 } },
          contents: [
            { id: "item-1", type: "SlidingDoor", colour: "blue", thickness: 40 },
            {
              id: "item-2",
              type: "Window",
              windowType: "fixed",
              sash: {
                colour: "green",
                depth: 40,
                glassInset: 30,
                setback: 0,
                interior: { bevelWidth: 3, bevelDepth: 17 },
              },
            },
            {
              id: "item-3",
              type: "Window",
              windowType: "direct",
              lites: { columns: 4, rows: 2 },
              glazingBars: { colour: "blue", width: 18, depth: 30, interior: { bevelWidth: 6, bevelDepth: 1.5 } },
            },
            {
              id: "item-4",
              type: "Window",
              windowType: "fixed",
              lites: { rows: 3 },
              glazingBars: { exterior: { bevelDepth: 8 } },
            },
          ],
        },
      ],
    } as never;
    level.defaults.window = {
      sash: { setback: 10, exterior: { bevelWidth: 7.5, bevelDepth: 15 } },
      glazingBars: { width: 20, exterior: { bevelWidth: 5, bevelDepth: 8 } },
    };

    const plan = Plan.fromJson(document);
    expect(plan.loadWarnings).toEqual([]);
    expect(plan.toJson()).toEqual(document);
  });

  it("ignores openings with a negative lining thickness, and unexpected lining properties", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].walls![0] = {
      ...squareWalls[0],
      openings: [
        { id: "negative", width: 900, distanceAlongWall: 1000, lining: { head: { thickness: -1 } } },
        { id: "unexpected", width: 900, distanceAlongWall: 3000, lining: { thickness: 0, depth: 5 } },
      ],
    } as never;
    const plan = Plan.fromJson(document);
    const openings = plan.buildings[0].levels[0].walls[0].openings;
    expect(openings.map((opening) => opening.id)).toEqual(["unexpected"]);
    expect(openings[0].lining).toEqual({ thickness: 0 });
    expect(plan.loadWarnings).toHaveLength(2);
  });

  it("ignores references to colours that are not defined, keeping the rest", () => {
    const document = buildPlan();
    document.defaults = { interiorWall: { colour: "missing" }, ceiling: { colour: "white" } };
    document.buildings![0].levels[0].walls![0] = { ...squareWalls[0], colour: "nope" } as never;
    const plan = Plan.fromJson(document);

    expect(plan.defaults).toEqual({ ceiling: { colour: "white" } });
    expect(plan.buildings[0].levels[0].walls[0].explicitColour).toBeUndefined();
    expect(plan.loadWarnings).toHaveLength(2);
    expect(plan.loadWarnings).toEqual(
      expect.arrayContaining([
        "defaults.interiorWall.colour: unknown colour 'missing'; ignored.",
        "buildings[0].levels[0].walls[0].colour: unknown colour 'nope'; ignored.",
      ]),
    );
  });

  it("drops invalid defaults without discarding the parent", () => {
    const document = buildPlan();
    document.buildings![0].levels[0].defaults = { wall: { timberFramed: { width: 0 } } };
    document.buildings![0].levels[0].rooms![0].defaults = { roof: { colour: "white" } } as never;
    const plan = Plan.fromJson(document);
    const level = plan.buildings[0].levels[0];

    expect(level.defaults).toBeUndefined();
    expect(level.rooms[0].defaults).toBeUndefined();
    expect(level.rooms).toHaveLength(1);
    expect(plan.loadWarnings).toHaveLength(2);
  });
});
