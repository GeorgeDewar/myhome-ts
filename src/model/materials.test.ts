import { describe, expect, it } from "vitest";
import type { JsonFloorCovering, JsonMaterial, JsonPlan } from "./json/Document";
import { floorCoveringAppearance } from "./materials";
import { Plan } from "./Plan";

const material = (id: string, type: "carpet" | "vinyl" = "carpet"): JsonMaterial => ({
  id,
  name: id,
  type,
  plainColour: "8C8479",
  texture: { file: `${type}-3f9a1c2b.jpg`, width: 600, height: 400 },
});

/** A plan with a room, whose floor covering is set for the plan and for the room. */
const planWith = (forPlan: JsonFloorCovering, forRoom?: JsonFloorCovering, materials = [material("wool")]) => {
  const corners: [number, number][] = [
    [0, 0],
    [4000, 0],
    [4000, 3000],
    [0, 3000],
  ];
  const json: JsonPlan = {
    materials,
    defaults: { floor: { covering: forPlan } },
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            walls: corners.map((start, i) => ({
              id: `w${i}`,
              type: "timberFramed" as const,
              start,
              end: corners[(i + 1) % 4],
            })),
            rooms: [
              {
                id: "lounge",
                name: "Lounge",
                walls: corners.map((_, i) => ({ ref: `w${i}` })),
                ...(forRoom ? { defaults: { floor: { covering: forRoom } } } : {}),
              },
            ],
          },
        ],
      },
    ],
  };
  const plan = Plan.fromJson(json);
  const covering = plan.buildings[0].levels[0].rooms[0].floorCovering;
  return { plan, looks: covering && floorCoveringAppearance(plan, covering) };
};

describe("materials", () => {
  it("are kept when the plan is saved", () => {
    const { plan } = planWith({ type: "carpet", carpet: { material: "wool" } });
    expect(plan.loadWarnings).toEqual([]);
    expect(plan.format?.incomplete).toBe(false);
    expect(plan.toJson().materials).toEqual([material("wool")]);
  });

  it("give way to a colour or another material set nearer the room", () => {
    const wool = { type: "carpet", carpet: { material: "wool" } } as const;
    expect(planWith(wool).looks).toEqual({ hex: "8C8479", material: material("wool") });
    expect(planWith(wool, { carpet: { colour: "white" } }).looks).toEqual({ hex: "FFFFFF" });
    // A thickness alone says nothing about looks
    expect(planWith(wool, { carpet: { thickness: 12 } }).looks?.material?.id).toBe("wool");
    const white = { type: "carpet", carpet: { colour: "white" } } as const;
    expect(planWith(white, { carpet: { material: "wool" } }).looks?.material?.id).toBe("wool");
  });

  it("are left out, with a warning, where they are unknown, of another type or beside a colour", () => {
    const warnings = (covering: JsonFloorCovering) => {
      const { plan } = planWith(covering, undefined, [material("wool"), material("lino", "vinyl")]);
      expect(plan.format?.incomplete).toBe(true);
      return plan.loadWarnings.join();
    };
    expect(warnings({ carpet: { material: "missing" } })).toContain("unknown material 'missing'");
    expect(warnings({ carpet: { material: "lino" } })).toContain("material 'lino' isn't carpet");
    expect(warnings({ carpet: { material: "wool", colour: "white" } })).toContain("/floor/covering/carpet");
  });
});
