import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createPlanGeometry } from "../../graphics3d/planGeometry";
import type { JsonPlan, JsonWall } from "../json/Document";
import { PLAN_FORMAT_VERSION } from "../json/upgrades";
import { Plan } from "../Plan";
import { roofGeometry } from "./roofGeometry";
import { wallElevation } from "./wallElevation";

const wall = (id: string, start: [number, number], end: [number, number], more = {}): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...more,
});

/** A roof with gables at both ends, and over the east one, a wall of its own 45mm deep and 80mm further out. */
const plan = (upperWalls: JsonWall[]) =>
  Plan.fromJson({
    formatVersion: PLAN_FORMAT_VERSION,
    defaults: { exteriorWall: { cladding: { type: "weatherboard" } } },
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          {
            id: "ground",
            number: 0,
            name: "Ground",
            walls: [
              wall("south", [0, 0], [10000, 0]),
              wall("east", [10000, 0], [10000, 6000]),
              wall("north", [10000, 6000], [0, 6000]),
              wall("west", [0, 6000], [0, 0]),
            ],
          },
          { id: "upper", number: 1, name: "Upper", walls: upperWalls },
        ],
        roofs: [
          {
            id: "roof",
            name: "Roof",
            level: "ground",
            edges: [{ ref: "south" }, { ref: "east", type: "gable" }, { ref: "north" }, { ref: "west", type: "gable" }],
          },
        ],
      },
    ],
  } as JsonPlan);
const gable = wall("gable", [10080, -600], [10080, 6600], { attic: true, width: 45 });

/** The height, above the ground floor, that each wall's framing and cladding reach. */
const tops = (shown: Plan) => {
  const group = createPlanGeometry(shown);
  group.updateMatrixWorld(true);
  const heights: Record<string, number> = {};
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.userData.target?.kind !== "wall") return;
    const key = `${object.userData.target.item.id} ${object.name}`;
    heights[key] = Math.max(heights[key] ?? -Infinity, new THREE.Box3().setFromObject(object, true).max.y);
  });
  return heights;
};

describe("gables' own walls", () => {
  it("rise to the roof in place of the wall below, which stops at its top plate", () => {
    const shown = plan([gable]);
    const [ground] = shown.buildings[0].levels;
    const plates = ground.framingHeight.metres;
    const peak = roofGeometry(shown.buildings[0].roofs[0])!.lines.find(({ kind }) => kind === "ridge")!.fromHeight;
    const own = tops(shown);
    expect(own["east framing"]).toBeCloseTo(plates, 3);
    expect(own["east cladding"]).toBeCloseTo(plates, 3);
    expect(own["gable framing"]).toBeCloseTo(peak, 3);
    expect(own["gable cladding"]).toBeGreaterThan(plates + 1);
    // The other gable has none
    expect(own["west framing"]).toBeCloseTo(peak, 3);
    expect(tops(plan([]))["east framing"]).toBeCloseTo(peak, 3);
  });

  it("leave the wall below rising to the roof where they don't stand over it", () => {
    const half = { ...gable, start: [10080, -600] as [number, number], end: [10080, 2000] as [number, number] };
    const peak = tops(plan([]))["east framing"];
    expect(tops(plan([half]))["east framing"]).toBeCloseTo(peak, 3);
    const away = { ...gable, start: [10500, -600] as [number, number], end: [10500, 6600] as [number, number] };
    expect(tops(plan([away]))["east framing"]).toBeCloseTo(peak, 3);
    expect(tops(plan([away]))).not.toHaveProperty("gable framing");
  });

  it("have elevations that are triangles under the roof, and take the gable from the wall below", () => {
    const shown = plan([gable]);
    const [ground, upper] = shown.buildings[0].levels;
    const roofs = [roofGeometry(shown.buildings[0].roofs[0])!];
    const height = (item: Parameters<typeof wallElevation>[0]) =>
      Math.max(
        ...wallElevation(item, roofs)
          .flat(2)
          .map(([, y]) => y),
      );
    expect(height(upper.walls[0])).toBeCloseTo(roofs[0].lines[0].fromHeight - ground.height.metres, 3);
    expect(height(ground.walls[1])).toBeCloseTo(ground.framingHeight.metres, 3);
  });
});
