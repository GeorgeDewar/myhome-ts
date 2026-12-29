import { expect, it } from "vitest";
import { colourUses } from "./colourReferences";
import { Plan } from "./Plan";

it("lists the defaults and items that use a colour", () => {
  const plan = Plan.fromJson({
    formatVersion: 3,
    fences: [
      { id: "f1", start: [0, 5000], end: [2000, 5000], colour: "brown" },
      { id: "f2", start: [2000, 5000], end: [4000, 5000] },
    ],
    colours: [
      { id: "white", name: "White", value: "FFFFFF" },
      { id: "green", name: "Green", value: "2E5E4E" },
    ],
    defaults: {
      interiorWall: { colour: "white" },
      interiorTrim: { colour: "white" },
      exteriorWall: { colour: "green" },
      fence: { colour: "green" },
    },
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            defaults: { interiorWall: { lining: { plasterboard: { colour: "white" } } } },
            walls: [
              {
                id: "wall",
                type: "timberFramed",
                start: [0, 0],
                end: [4000, 0],
                openings: [
                  {
                    id: "door",
                    width: 900,
                    distanceAlongWall: 1000,
                    faceA: { trim: { colour: "white" } },
                    contents: [{ type: "StandardDoor", hingeSide: "left", swingDirection: "in", colour: "white" }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  expect(colourUses(plan, "white")).toEqual([
    "Plan defaults: Interior wall colour, Interior trim colour",
    "House Ground defaults: Plasterboard colour",
    "The trim or lining of 1 opening",
    "1 door",
    "Built-in default for: Glazed frame colour, Polycarbonate sheet colour, Glazing bar colour, Interior trim colour, Exterior trim colour, Door colour, Exterior door face colour, Sash colour, Opening lining colour",
  ]);
  expect(colourUses(plan, "grey")).toEqual([
    "Built-in default for: Plasterboard colour, Sheet colour, Roofing sheet colour, Ceiling plasterboard colour, Carpet colour, Vinyl colour",
  ]);
  expect(colourUses(plan, "green")).toEqual(["Plan defaults: Exterior wall colour, Fence colour"]);
  expect(colourUses(plan, "brown")).toEqual(["1 fence", "Built-in default for: Fence colour"]);
  expect(colourUses(plan, "unknown")).toEqual([]);
});
