import { targetsAtPoint, visibleRoofEdges } from "../graphics2d/planView2DHelpers";
import { lineDragMove, snapTargets, type LineHandle } from "../graphics2d/lineHandles";
import { retarget } from "../gui/targetPaths";
import { describe, expect, it, vi } from "vitest";
import { areasWithin, wallAreas } from "./geom/enclosedSpaces";
import { roomPolygon } from "./geom/roomPolygon";
import type { JsonPlan, JsonWall } from "./json/Document";
import { PLAN_FORMAT_VERSION } from "./json/upgrades";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const wall = (id: string, start: [number, number], end: [number, number], more = {}): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...more,
});
const box = (prefix: string, [x0, y0, x1, y1]: [number, number, number, number]) => [
  wall(`${prefix}South`, [x0, y0], [x1, y0]),
  wall(`${prefix}East`, [x1, y0], [x1, y1]),
  wall(`${prefix}North`, [x1, y1], [x0, y1]),
  wall(`${prefix}West`, [x0, y1], [x0, y0]),
];
const edges = (prefix: string) => ["South", "East", "North", "West"].map((side) => ({ ref: `${prefix}${side}` }));

// A roof over a ground floor 10m by 6m with gables at its ends, and a storey over its west half, in line with its west
// wall. The attic is round the storey's three other sides.
const attic = {
  id: "attic",
  name: "Attic",
  attic: true,
  walls: [
    { ref: "uSouth" },
    { ref: "roof.gWest" },
    { ref: "roof.gSouth" },
    { ref: "roof.gEast" },
    { ref: "roof.gNorth" },
    { ref: "divider" },
    { ref: "uNorth" },
    { ref: "uEast" },
  ],
};
const json = ({ rooms = [attic] as unknown[], upperWalls = [] as JsonWall[] } = {}): JsonPlan =>
  ({
    formatVersion: PLAN_FORMAT_VERSION,
    buildings: [
      {
        id: "house",
        name: "House",
        levels: [
          { id: "ground", number: 0, name: "Ground", walls: box("g", [0, 0, 10000, 6000]) },
          {
            id: "upper",
            number: 1,
            name: "Upper",
            walls: [
              ...box("u", [0, 1000, 5000, 5000]),
              wall("divider", [1000, 5000], [1000, 6545], { virtual: true }),
              ...upperWalls,
            ],
            rooms,
          },
        ],
        roofs: [
          {
            id: "roof",
            name: "Roof",
            level: "ground",
            overhang: 500,
            edges: edges("g").map((edge) => (/East|West/.test(edge.ref) ? { ...edge, type: "gable" } : edge)),
          },
        ],
      },
    ],
  }) as JsonPlan;

const setUp = (options?: Parameters<typeof json>[0]) => {
  const plan = Plan.fromJson(json(options));
  const [building] = plan.buildings;
  const [ground, upper] = building.levels;
  return { plan, building, ground, upper, roof: building.roofs[0], editor: new PlanEditor(plan, vi.fn()) };
};
const corners = (room: Parameters<typeof roomPolygon>[0]) =>
  roomPolygon(room).map(({ x, y }) => [Math.round(x * 1000), Math.round(y * 1000)]);

describe("roofs' edges as walls on the level above", () => {
  it("bound a room at the eaves and the middle of the gable walls, and save as they were", () => {
    const { plan, upper } = setUp();
    expect(plan.loadWarnings).toEqual([]);
    // The eaves are half the 90mm framing and the overhang out from the middle of the walls
    expect(corners(upper.rooms[0])).toEqual(
      expect.arrayContaining([
        [0, -545],
        [10000, -545],
        [10000, 6545],
      ]),
    );
    expect(plan.toJson().buildings![0].levels[1].rooms).toEqual([attic]);
    expect(upper.walls).toHaveLength(5);
  });

  it("follow the roof and the walls under it, and their ids", () => {
    const { plan, ground, upper, roof, editor } = setUp();
    expect(editor.updateRoof(roof, { overhang: 800 })).toEqual({ ok: true });
    expect(Math.min(...corners(upper.rooms[0]).map(([, y]) => y))).toBe(-845);
    const east = ground.walls.find(({ id }) => id === "gEast")!;
    expect(editor.updateWall(east, { id: "end", start: [11000, 0], end: [11000, 6000] }).ok).toBe(true);
    expect(Math.max(...corners(upper.rooms[0]).map(([x]) => x))).toBe(11000);
    expect(editor.updateRoof(roof, { id: "lower" })).toEqual({ ok: true });
    const refs = plan.toJson().buildings![0].levels[1].rooms![0].walls.map(({ ref }) => ref);
    expect(refs).toContain("lower.end");
    expect(Plan.fromJson(plan.toJson()).loadWarnings).toEqual([]);
  });

  it("are reported, and the room left out, when the roof doesn't have them", () => {
    const { plan, upper } = setUp({ rooms: [{ ...attic, walls: [...attic.walls, { ref: "roof.gone" }] }] });
    expect(plan.loadWarnings).toEqual([expect.stringContaining("references unknown roof edge 'roof.gone'")]);
    expect(upper.rooms).toEqual([]);
  });

  it("can be picked for a room, but not for a roof", () => {
    const { upper, editor } = setUp({ rooms: [] });
    expect(wallAreas(upper).areas).toHaveLength(1);
    const { areas, outline } = wallAreas(upper, upper.roomBoundaries);
    // The one round the storey that reaches the south eaves
    const south = areas.filter(({ polygon }) => polygon.some(({ y }) => y < -0.5)).map(({ id }) => id);
    expect(south).toHaveLength(1);
    const walls = outline(new Set(south))?.walls;
    expect(walls?.map(({ id }) => id)).toContain("roof.gSouth");
    expect(editor.addRoom(upper, walls!, { name: "Attic" })).toMatchObject({ ok: true });
    expect(editor.addRoof(upper, walls!, { name: "Attic" }).ok).toBe(false);
  });

  it("take the rooms they bound with them when the roof goes, but can't be taken out of its outline", () => {
    const { upper, ground, roof, editor } = setUp();
    editor.addWall(ground, [7000, 0], [7000, 6000]);
    const { areas, outline } = wallAreas(ground);
    const west = areasWithin(areas, [
      { x: 0, y: 0 },
      { x: 7, y: 0 },
      { x: 7, y: 6 },
      { x: 0, y: 6 },
    ]);
    const result = editor.setRoofOutline(roof, outline(new Set(west))!.walls);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Attic is bounded by") });
    expect(upper.rooms).toHaveLength(1);
    expect(editor.deleteRoof(roof)).toEqual({ ok: true });
    expect(upper.rooms).toEqual([]);
  });

  it("leave a gable to a wall of its own standing out of line with the wall below", () => {
    const gable = wall("gable", [10080, -545], [10080, 6545], { attic: true });
    const { upper } = setUp({ rooms: [], upperWalls: [gable] });
    expect(upper.roofEdgeWalls.map(({ id }) => id)).not.toContain("roof.gEast");
    // The eaves run on to it, so that the attic can still be picked
    const { areas, outline } = wallAreas(upper, upper.roomBoundaries);
    const south = areas.filter(({ polygon }) => polygon.some(({ y }) => y < -0.5));
    expect(south).toHaveLength(1);
    expect(Math.max(...south[0].polygon.map(({ x }) => x))).toBeCloseTo(10.08);
    expect(outline(new Set([south[0].id]))?.walls.map(({ id }) => id)).toContain("gable");
  });

  it("are snapped to by walls extended to them, which then enclose an attic", () => {
    const upperWalls = [
      wall("gable", [10080, 100], [10080, 5900], { attic: true }),
      wall("short", [5000, 1000], [5000, 300], { virtual: true }),
    ];
    const { upper, editor } = setUp({ rooms: [], upperWalls });
    const drag = (id: string, handle: LineHandle, from: [number, number], to: [number, number]) => {
      const item = upper.walls.find((candidate) => candidate.id === id)!;
      const targets = snapTargets([...upper.walls, ...upper.roofEdgeWalls], item, handle, false);
      const [start, cursor] = [from, to].map(([x, y]) => ({ x, y }));
      return lineDragMove(item, handle, start, cursor, targets, 100, false).move;
    };
    const extend = (id: string, handle: LineHandle, from: [number, number], to: [number, number]) =>
      expect(editor.moveLine(drag(id, handle, from, to)).ok).toBe(true);
    extend("gable", { kind: "endArrow", end: "start" }, [10.08, 0.1], [10.08, -0.5]);
    extend("gable", { kind: "endDot", end: "end" }, [10.08, 5.9], [10.05, 6.5]);
    extend("short", { kind: "endArrow", end: "end" }, [5, 0.3], [5, -0.6]);
    const ends = (id: string) => upper.toJson().walls!.find((candidate) => candidate.id === id);
    expect(ends("gable")).toMatchObject({ start: [10080, -545], end: [10080, 6545] });
    expect(ends("short")).toMatchObject({ end: [5000, -545] });
    const { areas, outline } = wallAreas(upper, upper.roomBoundaries);
    const east = areas.find(({ polygon }) => polygon.some(({ x }) => x > 10))!;
    expect(outline(new Set([east.id]))?.walls.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["gable", "short", "roof.gSouth", "roof.gNorth"]),
    );
  });

  it("don't hold in place a gable's own wall that they run out to", () => {
    const { upper } = setUp({ rooms: [], upperWalls: [wall("gable", [10080, 100], [10080, 5900], { attic: true })] });
    const gable = upper.walls.find(({ id }) => id === "gable")!;
    const handle: LineHandle = { kind: "perpendicular" };
    const targets = snapTargets(upper.roofEdgeWalls, gable, handle, false);
    const { move } = lineDragMove(gable, handle, { x: 10.08, y: 3 }, { x: 10.05, y: 3 }, targets, 100, false);
    expect(move).toMatchObject({ delta: [-30, 0] });
  });

  it("show with the virtual walls where they bound a room, and all of them with their own layer", () => {
    const shown = (rooms: unknown[], roofEdges: boolean, virtualWalls: boolean) =>
      visibleRoofEdges([setUp({ rooms }).upper], { roofEdges, virtualWalls })
        .map(({ id }) => id)
        .sort();
    const all = ["roof.gEast", "roof.gNorth", "roof.gSouth", "roof.gWest"];
    const south = { id: "south", name: "South", walls: attic.walls.slice(0, 4) };
    expect(shown([], false, true)).toEqual([]);
    expect(shown([], true, false)).toEqual(all);
    expect(shown([south], false, true)).toEqual(["roof.gEast", "roof.gSouth", "roof.gWest"]);
    expect(shown([south], true, true)).toEqual(all);
    expect(shown([south], false, false)).toEqual([]);
  });

  it("are selected as edges, not walls, and found again in another copy of the plan", () => {
    const { plan, upper, roof, editor } = setUp();
    const edge = upper.rooms[0].walls.find(({ id }) => id === "roof.gSouth")!;
    const [target] = targetsAtPoint({ x: 7, y: -0.545 }, [edge], [], []);
    expect(target).toEqual({ kind: "roofEdge", item: edge });
    const found = retarget(Plan.fromJson(plan.toJson()), target);
    expect(found).toMatchObject({ kind: "roofEdge", item: { id: "roof.gSouth" } });
    expect(editor.contains(edge)).toBe(true);
    editor.deleteRoof(roof);
    expect(editor.contains(edge)).toBe(false);
  });
});
