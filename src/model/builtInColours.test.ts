import { expect, it } from "vitest";
import { availableColours, colourHex, findColour } from "./builtInColours";
import { Plan } from "./Plan";

it("lets plans use built-in colours without defining them, and replace them by defining the same id", () => {
  const plan = Plan.fromJson({
    formatVersion: 3,
    colours: [
      { id: "white", name: "Off white", value: "FFFFF0" },
      { id: "green", name: "Green", value: "2E5E4E" },
    ],
    defaults: { interiorWall: { lining: { plasterboard: { colour: "grey" } } }, interiorTrim: { colour: "pine" } },
  });
  expect(plan.loadWarnings).toEqual([]);
  expect(plan.toJson().defaults).toEqual({
    interiorWall: { lining: { plasterboard: { colour: "grey" } } },
    interiorTrim: { colour: "pine" },
  });
  // Built-in colours aren't saved in the plan
  expect(plan.toJson().colours?.map((colour) => colour.id)).toEqual(["white", "green"]);
  expect(availableColours(plan.colours).map((colour) => colour.id)).toEqual([
    "white",
    "green",
    "grey",
    "pine",
    "brown",
    "concrete",
  ]);
  expect(findColour(plan.colours, "white")?.name).toBe("Off white");
  expect(colourHex(plan.colours, "white")).toBe("FFFFF0");
  expect(colourHex([], "white")).toBe("FFFFFF");
  expect(colourHex(plan.colours, "missing")).toBeUndefined();
});
