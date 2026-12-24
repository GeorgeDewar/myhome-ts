import { deckingUnderWalls, floorStructurePieces } from "../model/geom/floorStructures";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { roofGeometry } from "../model/geom/roofGeometry";
import { Plan } from "../model/Plan";
import { createPlanGeometry, disposePlanGeometry, highlightSelection, levelElevations } from "./planGeometry";

const meshesFor = (group: THREE.Group, item: object) => {
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && object.userData.item === item) meshes.push(object);
  });
  return meshes;
};

/** Whether any of a wall's framing lies inside a rectangle in the wall's plane, by its triangles' centres. */
const framingInside = (
  group: THREE.Group,
  wall: object,
  { left, right, bottom, top }: { left: number; right: number; bottom: number; top: number },
) => {
  const framing = meshesFor(group, wall).find((mesh) => mesh.name === "framing")!;
  const geometry = framing.geometry.index ? framing.geometry.toNonIndexed() : framing.geometry;
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 3) {
    const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
    if (x > left + 1e-6 && x < right - 1e-6 && y > bottom + 1e-6 && y < top - 1e-6) return true;
  }
  return false;
};

/** The volume enclosed by a mesh's geometry, scaled by the mesh's world transform. */
const meshVolume = (mesh: THREE.Mesh) => {
  const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const position = geometry.getAttribute("position");
  mesh.updateMatrixWorld(true);
  const corner = (index: number) =>
    new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld);
  let volume = 0;
  for (let i = 0; i < position.count; i += 3) {
    volume += corner(i).dot(corner(i + 1).cross(corner(i + 2))) / 6;
  }
  return volume;
};

/**
 * Reads a plan in which a wall can name a face with `interiorFace`, which puts a room against that face, bounded by
 * virtual walls, so that the face is interior.
 */
const planWithInteriorFaces = (json: object) => {
  const copy = structuredClone(json) as {
    buildings: { levels: { walls: Record<string, unknown>[]; rooms?: object[] }[] }[];
  };
  for (const level of copy.buildings.flatMap((building) => building.levels)) {
    for (const wall of [...level.walls]) {
      const face = wall.interiorFace;
      if (face === undefined) continue;
      delete wall.interiorFace;
      const [sx, sy] = wall.start as number[];
      const [ex, ey] = wall.end as number[];
      const length = Math.hypot(ex - sx, ey - sy);
      const sign = face === "A" ? 1 : -1;
      const nx = Math.round((-(ey - sy) / length) * 2000 * sign);
      const ny = Math.round(((ex - sx) / length) * 2000 * sign);
      const corners = [
        [ex, ey],
        [ex + nx, ey + ny],
        [sx + nx, sy + ny],
        [sx, sy],
      ];
      const ids = [1, 2, 3].map((index) => `${wall.id}-room-${index}`);
      ids.forEach((id, index) =>
        level.walls.push({ id, start: corners[index], end: corners[index + 1], virtual: true }),
      );
      level.rooms = [
        ...(level.rooms ?? []),
        { name: `${wall.id} room`, walls: [wall.id, ...ids].map((ref) => ({ ref })) },
      ];
    }
  }
  return Plan.fromJson(copy);
};

describe("3D plan geometry", () => {
  it("positions opening items from the top left and sets posts back from the exterior face", () => {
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
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  width: 100,
                  openings: [
                    {
                      id: "opening",
                      width: 2000,
                      height: 2000,
                      distanceAlongWall: 2000,
                      contents: [{ type: "Post", x: 500, y: 250, width: 200, height: 1000 }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const post = plan.buildings[0].levels[0].walls[0].openings[0].contents[0];
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const mesh = meshesFor(group, post)[0];
    const bounds = new THREE.Box3().setFromObject(mesh);
    expect(bounds.min.x).toBeCloseTo(1.5);
    expect(bounds.max.x).toBeCloseTo(1.7);
    expect(bounds.min.y).toBeCloseTo(0.75);
    expect(bounds.max.y).toBeCloseTo(1.75);
    // 90mm deep by default, flush with the exterior face, which is face A as neither face has a room against it
    expect(bounds.max.z - bounds.min.z).toBeCloseTo(0.09);
    expect(Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z))).toBeCloseTo(0.05);
    disposePlanGeometry(group);
  });

  it("draws room ceilings, stopping wall linings at them, and framing up to the floor structure above", () => {
    const corners: [number, number][] = [
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ];
    const walls = corners.map((start, index) => ({
      id: `w${index}`,
      type: "timberFramed",
      start,
      end: corners[(index + 1) % 4],
    }));
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              defaults: {
                ceiling: { height: 2400, lining: { type: "plasterboard" } },
                interiorWall: { lining: { type: "plasterboard" } },
              },
              walls,
              rooms: [
                { name: "Hall", defaults: { ceiling: { height: 2100 } }, walls: walls.map(({ id }) => ({ ref: id })) },
              ],
            },
            { number: 1, name: "First", defaults: { floor: { structure: { type: "joists" } } } },
          ],
        },
      ],
    });
    const [ground] = plan.buildings[0].levels;
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const [ceiling] = meshesFor(group, ground.rooms[0]).filter((mesh) => mesh.geometry.type === "ExtrudeGeometry");
    const bounds = new THREE.Box3().setFromObject(ceiling);
    expect(bounds.min.y).toBeCloseTo(2.1);
    expect(bounds.max.y).toBeCloseTo(2.11);
    // Inside the wall framing, which is 90mm wide on the walls' centrelines
    expect([bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z]).toEqual(
      [0.045, 3.955, 0.045, 2.955].map((value) => expect.closeTo(value)),
    );
    // The framing reaches the underside of the joists and decking above; the linings stop at the ceiling
    const tops = meshesFor(group, ground.walls[0]).map((mesh) => new THREE.Box3().setFromObject(mesh).max.y);
    expect(Math.max(...tops)).toBeCloseTo(2.4 + 0.01);
    expect(tops.some((top) => Math.abs(top - 2.1) < 1e-6)).toBe(true);
    disposePlanGeometry(group);

    const hidden = createPlanGeometry(plan, { showCeilings: false });
    expect(meshesFor(hidden, ground.rooms[0]).some((mesh) => mesh.geometry.type === "ExtrudeGeometry")).toBe(false);
    disposePlanGeometry(hidden);
  });

  it("draws a room's decking and joists below its floor, the joists alone without decking, or a plain floor", () => {
    const corners: [number, number][] = [
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ];
    const walls = corners.map((start, index) => ({
      id: `w${index}`,
      type: "timberFramed",
      start,
      end: corners[(index + 1) % 4],
    }));
    const rooms = [{ name: "Bedroom", walls: walls.map(({ id }) => ({ ref: id })) }];
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            { number: 0, name: "Ground", defaults: { ceiling: { height: 2400 } } },
            { number: 1, name: "First", defaults: { floor: { structure: { type: "joists" } } }, walls, rooms },
          ],
        },
      ],
    });
    const room = plan.buildings[0].levels[1].rooms[0];
    // The first floor's 0 is above the ground floor's ceiling and the joists and decking
    const elevation = 2.4 + 0.24 + 0.02;
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const spans = meshesFor(group, room)
      .map((mesh) => new THREE.Box3().setFromObject(mesh))
      .map((bounds) => [bounds.min.y - elevation, bounds.max.y - elevation]);
    expect(spans).toEqual([
      [expect.closeTo(-0.02), expect.closeTo(0)],
      [expect.closeTo(-0.26), expect.closeTo(-0.02)],
    ]);
    disposePlanGeometry(group);

    const hidden = createPlanGeometry(plan, { showFloorStructures: false });
    expect(meshesFor(hidden, room).map((mesh) => mesh.geometry.type)).toEqual(["ShapeGeometry"]);
    disposePlanGeometry(hidden);

    // Without the decking, the joists, to be seen from above, and the decking under the walls alone, so that they
    // don't float over the joists
    const bare = createPlanGeometry(plan, { showDecking: false });
    bare.updateMatrixWorld(true);
    expect(
      meshesFor(bare, room)
        .map((mesh) => new THREE.Box3().setFromObject(mesh))
        .map((bounds) => [bounds.min.y - elevation, bounds.max.y - elevation]),
    ).toEqual([
      [expect.closeTo(-0.02), expect.closeTo(0)],
      [expect.closeTo(-0.26), expect.closeTo(-0.02)],
    ]);
    disposePlanGeometry(bare);
    // The 90mm walls' framing, out to their far faces: 4.09m by 3.09m, less 3.91m by 2.91m
    const level = plan.buildings[0].levels[1];
    const ringArea = (ring: [number, number][]) =>
      Math.abs(
        ring.reduce(
          (sum, [x, y], index) => sum + x * ring[(index + 1) % ring.length][1] - ring[(index + 1) % ring.length][0] * y,
          0,
        ),
      ) / 2;
    const under = deckingUnderWalls(level, floorStructurePieces(level)).get(room)!;
    const area = under.reduce(
      (sum, [outer, ...holes]) => sum + ringArea(outer) - holes.reduce((total, hole) => total + ringArea(hole), 0),
      0,
    );
    expect(area).toBeCloseTo(4.09 * 3.09 - 3.91 * 2.91, 2);
  });

  it("sweeps a room's skirting along the foot of its walls and its cornice under its ceiling", () => {
    const corners: [number, number][] = [
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ];
    const walls = corners.map((start, index) => ({
      id: `w${index}`,
      type: "timberFramed",
      start,
      end: corners[(index + 1) % 4],
    }));
    const plan = Plan.fromJson({
      defaults: {
        interiorWall: { lining: { type: "plasterboard" } },
        ceiling: { height: 2400, lining: { type: "plasterboard" } },
        interiorTrim: {
          skirting: { type: "bevelled", height: 60, thickness: 10, bevelled: { bevelWidth: 10, bevelDepth: 5 } },
          cornice: { type: "bevelled", height: 55, depth: 55, bevelled: { bevelWidth: 55, bevelDepth: 55 } },
        },
      },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls,
              rooms: [{ name: "Room", walls: walls.map(({ id }) => ({ ref: id })) }],
            },
          ],
        },
      ],
    });
    const room = plan.buildings[0].levels[0].rooms[0];
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const bounds = meshesFor(group, room)
      .filter((mesh) => mesh.geometry.type === "BufferGeometry")
      .map((mesh) => new THREE.Box3().setFromObject(mesh))
      .map(({ min, max }) => [min.x, max.x, min.y, max.y].map((value) => +value.toFixed(4)));
    // Inside the walls' framing, which is 90mm wide, and their 10mm lining
    expect(bounds).toEqual([
      [0.055, 3.945, 0, 0.06],
      [0.055, 3.945, 2.345, 2.4],
    ]);
    disposePlanGeometry(group);
    const skirtingOnly = createPlanGeometry(plan, { showCornices: false });
    expect(
      meshesFor(skirtingOnly, room)
        .filter((mesh) => mesh.geometry.type === "BufferGeometry")
        .map((mesh) => +new THREE.Box3().setFromObject(mesh).max.y.toFixed(4)),
    ).toEqual([0.06]);
    disposePlanGeometry(skirtingOnly);
    const hidden = createPlanGeometry(plan, { showSkirting: false, showCornices: false });
    expect(meshesFor(hidden, room).filter((mesh) => mesh.geometry.type === "BufferGeometry")).toEqual([]);
    disposePlanGeometry(hidden);
  });

  it("stacks every level using total heights and anchors level zero at ground", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            { number: 1, name: "Upper", walls: [{ id: "upper", start: [0, 0], end: [1000, 0] }] },
            {
              number: -1,
              name: "Basement",
              totalHeight: 3000,
              walls: [{ id: "basement", start: [0, 0], end: [1000, 0] }],
            },
            {
              number: 0,
              name: "Ground",
              totalHeight: 3200,
              defaults: { ceiling: { height: 2500 } },
              walls: [{ id: "ground", start: [0, 0], end: [1000, 0] }],
            },
          ],
        },
      ],
    });
    const [upper, basement, ground] = plan.buildings[0].levels;
    const elevations = levelElevations(plan.buildings[0].levels);
    expect([elevations.get(basement), elevations.get(ground), elevations.get(upper)]).toEqual([-3, 0, 3.2]);
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    for (const [level, min, max] of [
      [basement, -3, 0],
      // Framing reaches the level above, past the ceiling
      [ground, 0, 3.2],
      [upper, 3.2, 5.6],
    ] as const) {
      const bounds = new THREE.Box3().setFromObject(meshesFor(group, level.walls[0])[0]);
      expect(bounds.min.y).toBeCloseTo(min);
      expect(bounds.max.y).toBeCloseTo(max);
    }
    disposePlanGeometry(group);
  });

  it("raises a building by its height above ground, and lowers openings down to a lower room's floor", () => {
    const wall = (id: string, start: [number, number], end: [number, number], openings?: object[]) => ({
      id,
      type: "timberFramed",
      start,
      end,
      ...(openings ? { openings } : {}),
    });
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          heightAboveGround: 200,
          levels: [
            {
              number: 0,
              name: "Ground",
              defaults: { floor: { structure: { type: "slab" } } },
              walls: [
                wall("north", [0, 0], [7000, 0]),
                wall("between", [4000, 0], [4000, 3000]),
                // A garage door down to the garage's floor
                wall(
                  "east",
                  [7000, 0],
                  [7000, 3000],
                  [{ id: "door", distanceAlongWall: 1500, width: 2400, height: 2100, distanceFromFloor: -100 }],
                ),
                wall("south", [7000, 3000], [0, 3000]),
                wall("west", [0, 3000], [0, 0]),
              ],
              rooms: [
                { name: "Lounge", walls: ["north", "between", "south", "west"].map((ref) => ({ ref })) },
                {
                  name: "Garage",
                  defaults: { floor: { offset: 100 } },
                  walls: ["north", "east", "south", "between"].map((ref) => ({ ref })),
                },
              ],
            },
          ],
        },
      ],
    });
    const [level] = plan.buildings[0].levels;
    expect(levelElevations([level]).get(level)).toBeCloseTo(0.2);
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const bottom = (item: object) =>
      Math.min(...meshesFor(group, item).map((mesh) => new THREE.Box3().setFromObject(mesh).min.y));
    const [lounge, garage] = level.rooms;
    const walls = new Map(level.walls.map((candidate) => [candidate.id, candidate]));
    expect(bottom(walls.get("west")!)).toBeCloseTo(0.2);
    expect(bottom(walls.get("between")!)).toBeCloseTo(0.2);
    // Standing on the level's floor along the garage's outside walls, as well as beside the garage door
    expect(bottom(walls.get("east")!)).toBeCloseTo(0.2);
    expect(bottom(walls.get("north")!)).toBeCloseTo(0.2);
    // The opening's surface reaches the garage floor
    const [door] = walls.get("east")!.openings;
    expect(bottom(door)).toBeCloseTo(0.1);
    // Slabs hang below each room's floor
    expect(bottom(lounge)).toBeCloseTo(0.1);
    expect(bottom(garage)).toBeCloseTo(0);
    disposePlanGeometry(group);
  });

  it("cuts overlapping openings out of walls and draws their contents", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              defaults: { ceiling: { height: 3000 } },
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  width: 100,
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 2000,
                      height: 1000,
                      distanceFromFloor: 1000,
                      contents: [
                        { type: "StandardDoor", hingeSide: "left", swingDirection: "in" },
                        { type: "SlidingDoor" },
                        { type: "Window", windowType: "awning" },
                      ],
                    },
                    { id: "overlap", width: 1000, distanceAlongWall: 2000, height: 1000, distanceFromFloor: 1000 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const wall = plan.buildings[0].levels[0].walls[0];
    const [door, slidingDoor, window] = wall.openings[0].contents;
    const group = createPlanGeometry(plan);
    // The hole is the 1m square opening plus the default 19mm lining on each side
    expect(framingInside(group, wall, { left: 1.481, right: 2.519, bottom: 0.981, top: 2.019 })).toBe(false);
    expect(framingInside(group, wall, { left: 0.5, right: 1.4, bottom: 0.5, top: 2.5 })).toBe(true);
    expect(meshesFor(group, door)).toHaveLength(1);
    expect(meshesFor(group, slidingDoor)).toHaveLength(2);
    expect(meshesFor(group, window)).toHaveLength(5);
    disposePlanGeometry(group);
  });

  it("draws lining pieces around openings in their colours, projecting from each face", () => {
    const plan = Plan.fromJson({
      colours: [
        { id: "red", name: "Red", value: "FF0000" },
        { id: "blue", name: "Blue", value: "0000FF" },
      ],
      defaults: { openingLining: { colour: "red", thickness: 20, interiorProjection: 8, bottom: { colour: "blue" } } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  width: 100,
                  openings: [
                    { id: "window", width: 1000, height: 1000, distanceAlongWall: 1000, distanceFromFloor: 900 },
                    { id: "door", width: 800, distanceAlongWall: 3000, lining: { bottom: { thickness: 0 } } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const [window, door] = plan.buildings[0].levels[0].walls[0].openings;
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const colour = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHex();
    const windowPieces = meshesFor(group, window);
    expect(windowPieces).toHaveLength(4);
    const [head, , , bottom] = windowPieces.map((mesh) => new THREE.Box3().setFromObject(mesh));
    expect(head.min.x).toBeCloseTo(0.48);
    expect(head.max.x).toBeCloseTo(1.52);
    expect(head.min.y).toBeCloseTo(1.9);
    expect(head.max.y).toBeCloseTo(1.92);
    expect(bottom.min.y).toBeCloseTo(0.88);
    // Both faces are exterior, as there are no rooms, so the interior projection doesn't apply
    expect(head.max.z - head.min.z).toBeCloseTo(0.1);
    expect(colour(windowPieces[0])).toBe(0xff0000);
    expect(colour(windowPieces[3])).toBe(0x0000ff);
    // Lit from the room in front of each face, which are where the wall's faces are across the piece
    const headMesh = windowPieces[0];
    expect((headMesh.material as THREE.Material).userData.inWall).toBe(true);
    const faces = headMesh.geometry.getAttribute("wallFaces");
    expect(faces.getX(0) + headMesh.position.z).toBeCloseTo(0.05);
    expect(faces.getY(0) + headMesh.position.z).toBeCloseTo(-0.05);
    expect(meshesFor(group, door)).toHaveLength(3);
    disposePlanGeometry(group);
  });

  it("cuts an arched hole and curves the head lining of a half-circle arch", () => {
    const plan = Plan.fromJson({
      defaults: { openingLining: { thickness: 20 } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              defaults: { ceiling: { height: 3000 } },
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  width: 100,
                  openings: [
                    { id: "arch", shape: "halfCircleArch", width: 1000, height: 2000, distanceAlongWall: 2000 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const wall = plan.buildings[0].levels[0].walls[0];
    const group = createPlanGeometry(plan);
    const volume = (item: object) => meshesFor(group, item).reduce((sum, mesh) => sum + meshVolume(mesh), 0);
    // The hole is the lined opening: 1.04m wide up to the spring line at 1.5m, then a half circle of radius 0.52m,
    // drawn with straight segments
    const halfCircle = (radius: number) => 16 * radius * radius * Math.sin(Math.PI / 32);
    expect(framingInside(group, wall, { left: 1.48, right: 2.52, bottom: 0, top: 2.02 })).toBe(false);
    // The corners above the arch are filled in
    const spandrels = meshesFor(group, wall).filter((mesh) => mesh.name !== "framing");
    expect(spandrels.reduce((sum, mesh) => sum + meshVolume(mesh), 0)).toBeCloseTo(
      (1.04 * 0.52 - halfCircle(0.52)) * 0.1,
      6,
    );
    // The lining fills the hole around the opening: the sides up to the spring line and the curved head
    expect(volume(wall.openings[0])).toBeCloseTo((2 * 0.02 * 1.5 + halfCircle(0.52) - halfCircle(0.5)) * 0.1, 6);
    disposePlanGeometry(group);
  });

  it("draws sash widths and depth in 3D, clipping to the wall and omitting a direct window's sash", () => {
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
                  id: "wall",
                  start: [0, 0],
                  end: [2000, 0],
                  width: 100,
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      height: 1000,
                      distanceAlongWall: 250,
                      contents: [
                        {
                          type: "Window",
                          windowType: "fixed",
                          width: 1000,
                          height: 1000,
                          sash: { widthTop: 50, widthRight: 60, widthBottom: 70, widthLeft: 80, depth: 90 },
                        },
                        { type: "Window", windowType: "direct", width: 1000, height: 1000 },
                        { type: "Window", windowType: "awning", width: 1000, height: 1000, sash: { depth: 5 } },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const [window, direct, shallowSash] = plan.buildings[0].levels[0].walls[0].openings[0].contents;
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const frames = meshesFor(group, window).slice(1);
    expect(frames).toHaveLength(3);
    const bounds = frames.map((mesh) => new THREE.Box3().setFromObject(mesh));
    expect(bounds[0].min.x).toBeCloseTo(0);
    expect(bounds[0].max.x).toBeCloseTo(0.75);
    expect(bounds[0].min.y).toBeCloseTo(0.95);
    expect(bounds[1].max.y).toBeCloseTo(0.07);
    expect(bounds[2].min.x).toBeCloseTo(0.69);
    expect(bounds[2].max.z - bounds[2].min.z).toBeCloseTo(0.09);
    expect(meshesFor(group, direct)).toHaveLength(1);
    const shallowMeshes = meshesFor(group, shallowSash);
    const glass = new THREE.Box3().setFromObject(shallowMeshes[0]);
    const frame = new THREE.Box3().setFromObject(shallowMeshes[1]);
    expect(glass.max.z).toBeLessThan(frame.max.z);
    disposePlanGeometry(group);
  });

  it("draws the sash flush with the wall's exterior face or set back from it, with 4mm glass centred or inset", () => {
    const window = (sash: object) => ({
      type: "Window",
      windowType: "fixed",
      width: 500,
      sash: { depth: 40, ...sash },
    });
    const plan = planWithInteriorFaces({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [3000, 0],
                  width: 100,
                  // Face B (local -z) is exterior and face A interior, with a room against it
                  interiorFace: "A",
                  openings: [
                    {
                      id: "opening",
                      width: 1500,
                      distanceAlongWall: 1500,
                      contents: [
                        window({}),
                        window({ glassInset: 30 }),
                        window({ glassInset: 100 }),
                        window({ setback: 20 }),
                        window({ setback: 100 }),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const wall = plan.buildings[0].levels[0].walls[0];
    expect(wall.isFaceExterior("A")).toBe(false);
    const group = createPlanGeometry(plan);
    const positions = wall.openings[0].contents.map((item) => {
      const [glass, sash] = meshesFor(group, item);
      expect((glass.geometry as THREE.BoxGeometry).parameters.depth).toBeCloseTo(0.004);
      return { glass: glass.position.z, sash: sash.position.z };
    });
    const [centred, inset, tooFar, setBack, tooDeep] = positions;
    // The 40mm sash is flush with the exterior face of the 100mm wall, at -50mm, so its centre is at -30mm
    expect(centred).toEqual({ glass: expect.closeTo(-0.03), sash: expect.closeTo(-0.03) });
    // Its interior face is at -10mm, so the glass spans 30mm to 34mm from that face
    expect(inset.glass).toBeCloseTo(-0.038);
    expect(tooFar.glass).toBeCloseTo(-0.048);
    expect(setBack).toEqual({ glass: expect.closeTo(-0.01), sash: expect.closeTo(-0.01) });
    // A setback is kept within the wall, leaving the sash flush with its interior face
    expect(tooDeep.sash).toBeCloseTo(0.03);
    disposePlanGeometry(group);
  });

  it("draws glazing bars between lites, bevelled on each face and coloured like the sash by default", () => {
    const opening = (contents: object[]) => ({
      id: "opening",
      width: 1000,
      height: 1000,
      distanceAlongWall: 500,
      contents,
    });
    const plan = planWithInteriorFaces({
      colours: [{ id: "red", name: "Red", value: "FF0000" }],
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [3000, 0],
                  end: [0, 0],
                  width: 100,
                  // Face A is exterior and face B interior, with a room against it
                  interiorFace: "B",
                  openings: [
                    opening([
                      {
                        type: "Window",
                        windowType: "fixed",
                        lites: { columns: 2, rows: 2 },
                        sash: { colour: "red", depth: 40 },
                        glazingBars: {
                          width: 20,
                          interior: { bevelWidth: 4, bevelDepth: 2 },
                          exterior: { bevelWidth: 8, bevelDepth: 10 },
                        },
                      },
                    ]),
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const wall = plan.buildings[0].levels[0].walls[0];
    expect(wall.isFaceExterior("A")).toBe(true);
    const window = wall.openings[0].contents[0];
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    // The glass comes first, then the bars and then the sash
    const bars = meshesFor(group, window).slice(1, 3);
    expect(bars.every((mesh) => mesh.geometry instanceof THREE.ExtrudeGeometry)).toBe(true);
    const [vertical, horizontal] = bars.map((mesh) => new THREE.Box3().setFromObject(mesh));
    // The glass is 930mm square inside the 35mm sash, so the bars cross at its centre
    expect(vertical.max.x - vertical.min.x).toBeCloseTo(0.02);
    expect(vertical.max.y - vertical.min.y).toBeCloseTo(0.93);
    expect(horizontal.max.y - horizontal.min.y).toBeCloseTo(0.02);
    expect(horizontal.max.x - horizontal.min.x).toBeCloseTo(0.93);
    expect((vertical.min.y + vertical.max.y) / 2).toBeCloseTo((horizontal.min.y + horizontal.max.y) / 2);
    expect(vertical.max.z - vertical.min.z).toBeCloseTo(0.04);
    expect((bars[0].material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff0000);

    // Face A, the exterior, is towards local +z. The wall runs towards -x, so that is world -z.
    const position = bars[0].geometry.getAttribute("position");
    const local = Array.from({ length: position.count }, (_, index) =>
      new THREE.Vector3().fromBufferAttribute(position, index),
    );
    const widthAt = (z: number) => {
      const xs = local.filter((point) => Math.abs(point.z - z) < 1e-9).map((point) => point.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(widthAt(0.02)).toBeCloseTo(0.004);
    expect(widthAt(-0.02)).toBeCloseTo(0.012);
    disposePlanGeometry(group);
  });

  it("bevels the sash's inner edges, mitring them at the corners and with the glazing bars", () => {
    const plan = planWithInteriorFaces({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [3000, 0],
                  end: [0, 0],
                  width: 100,
                  // Face A is exterior and face B interior, with a room against it
                  interiorFace: "B",
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      height: 1000,
                      distanceAlongWall: 500,
                      contents: [
                        {
                          type: "Window",
                          windowType: "fixed",
                          lites: { columns: 2 },
                          sash: { depth: 40, exterior: { bevelWidth: 5, bevelDepth: 10 } },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const window = plan.buildings[0].levels[0].walls[0].openings[0].contents[0];
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const [bar, top, , left] = meshesFor(group, window).slice(1);
    const leftBounds = new THREE.Box3().setFromObject(left);
    expect(leftBounds.max.y - leftBounds.min.y).toBeCloseTo(1);
    // The bar runs 5mm into the sash at each end, as far as the bevel reaches, so their bevels mitre together
    const barBounds = new THREE.Box3().setFromObject(bar);
    expect(barBounds.max.y - barBounds.min.y).toBeCloseTo(0.94);

    // Face A, the exterior, is towards local +z, and the top's profile runs down across it
    const position = top.geometry.getAttribute("position");
    const local = Array.from({ length: position.count }, (_, index) =>
      new THREE.Vector3().fromBufferAttribute(position, index),
    );
    const heightAt = (z: number) => {
      const ys = local.filter((point) => Math.abs(point.z - z) < 1e-9).map((point) => point.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(heightAt(0.02)).toBeCloseTo(0.03);
    expect(heightAt(-0.02)).toBeCloseTo(0.035);
    disposePlanGeometry(group);
  });

  it("draws glass that lets light through and reflects the environment it is given", () => {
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
                  id: "wall",
                  start: [0, 0],
                  end: [2000, 0],
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 1000,
                      contents: [{ type: "Window", windowType: "direct" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const environment = new THREE.Texture();
    const group = createPlanGeometry(plan, { environment });
    const [glass] = meshesFor(group, plan.buildings[0].levels[0].walls[0].openings[0].contents[0]);
    const material = glass.material as THREE.MeshPhysicalMaterial;
    expect(material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    // Drawn over the scene behind rather than drawing it again, which is slow
    expect(material.transmission).toBe(0);
    expect(material.transparent).toBe(true);
    expect(material.envMap).toBe(environment);
    disposePlanGeometry(group);
  });

  it("colours doors and sashes from their own colour or the defaults, falling back to the built-in colour", () => {
    const plan = Plan.fromJson({
      colours: [
        { id: "red", name: "Red", value: "FF0000" },
        { id: "blue", name: "Blue", value: "0000FF" },
      ],
      defaults: { door: { exterior: { colour: "red" } }, window: { sash: { colour: "blue" } } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  openings: [
                    {
                      id: "opening",
                      width: 3000,
                      distanceAlongWall: 1500,
                      contents: [
                        { type: "StandardDoor", hingeSide: "left", swingDirection: "in", x: 0, width: 800 },
                        { type: "SlidingDoor", colour: "blue", x: 800, width: 800 },
                        { type: "Window", windowType: "fixed", x: 1600, width: 700 },
                        { type: "Window", windowType: "fixed", x: 2300, width: 700, sash: { colour: "red" } },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const [door, slidingDoor, window, redSash] = plan.buildings[0].levels[0].walls[0].openings[0].contents;
    const group = createPlanGeometry(plan);
    const colour = (mesh: THREE.Mesh) => ([mesh.material].flat()[0] as THREE.MeshStandardMaterial).color.getHex();
    expect(colour(meshesFor(group, door)[0])).toBe(0xff0000);
    expect(colour(meshesFor(group, slidingDoor)[0])).toBe(0x0000ff);
    expect(colour(meshesFor(group, window)[1])).toBe(0x0000ff);
    expect(colour(meshesFor(group, redSash)[1])).toBe(0xff0000);
    disposePlanGeometry(group);

    // A plan colour with a built-in colour's id takes its place
    const plain = Plan.fromJson({
      colours: [{ id: "white", name: "Off white", value: "FFFFF0" }],
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 1500,
                      contents: [{ type: "StandardDoor", hingeSide: "left", swingDirection: "in" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const plainGroup = createPlanGeometry(plain);
    expect(colour(meshesFor(plainGroup, plain.buildings[0].levels[0].walls[0].openings[0].contents[0])[0])).toBe(
      0xfffff0,
    );
    disposePlanGeometry(plainGroup);
  });

  it.each([
    ["left", "in"],
    ["left", "out"],
    ["right", "in"],
    ["right", "out"],
  ] as const)(
    "colours each face of a closed %s-hinged %s door for its side of the wall",
    (hingeSide, swingDirection) => {
      const plan = planWithInteriorFaces({
        colours: [
          { id: "white", name: "White", value: "FFFFFF" },
          { id: "green", name: "Green", value: "00FF00" },
        ],
        defaults: { door: { interior: { colour: "white" }, exterior: { colour: "green" } } },
        buildings: [
          {
            name: "House",
            levels: [
              {
                number: 0,
                name: "Ground",
                walls: [
                  {
                    id: "wall",
                    start: [0, 0],
                    end: [4000, 0],
                    interiorFace: "A",
                    openings: [
                      {
                        id: "opening",
                        width: 2000,
                        distanceAlongWall: 2000,
                        contents: [
                          { type: "StandardDoor", hingeSide, swingDirection, openAngle: 0, width: 1000 },
                          { type: "SlidingDoor", x: 1000, width: 1000 },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      const group = createPlanGeometry(plan);
      group.updateMatrixWorld(true);
      const meshes = plan.buildings[0].levels[0].walls[0].openings[0].contents.flatMap((item) =>
        meshesFor(group, item),
      );
      expect(meshes).toHaveLength(3);
      for (const mesh of meshes) {
        // Face A is on the side of positive Z; look at the leaf from each side
        for (const [side, colour] of [
          [1, 0xffffff],
          [-1, 0x00ff00],
        ]) {
          const origin = mesh.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, side));
          const [hit] = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -side)).intersectObject(mesh);
          const material = (mesh.material as THREE.MeshStandardMaterial[])[hit.face!.materialIndex];
          expect(material.color.getHex()).toBe(colour);
        }
      }
      disposePlanGeometry(group);
    },
  );

  it("colours the stiles, rails and glazing bars of a glazed door like each face, with the edges their own colour", () => {
    const plan = planWithInteriorFaces({
      colours: [
        { id: "white", name: "White", value: "FFFFFF" },
        { id: "green", name: "Green", value: "00FF00" },
        { id: "blue", name: "Blue", value: "0000FF" },
      ],
      defaults: { door: { colour: "white", exterior: { colour: "green" } } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  interiorFace: "A",
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 2000,
                      contents: [
                        {
                          type: "StandardDoor",
                          hingeSide: "right",
                          swingDirection: "in",
                          openAngle: 0,
                          edges: { colour: "blue" },
                          glazing: { type: "glazed", lites: { columns: 2 }, widthLeft: 150, glassInset: 5 },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const meshes = meshesFor(group, plan.buildings[0].levels[0].walls[0].openings[0].contents[0]);
    const hit = (origin: THREE.Vector3, direction: THREE.Vector3) => {
      const [first] = new THREE.Raycaster(origin, direction).intersectObjects(meshes);
      const material = first.object instanceof THREE.Mesh ? first.object.material : undefined;
      return Array.isArray(material) ? material[first.face!.materialIndex].color.getHex() : "glass";
    };
    // The leaf runs from 1.5 to 2.5 along the wall, with its left stile, seen from face A, 150 wide
    const colours = (x: number) => [
      hit(new THREE.Vector3(x, 1, 1), new THREE.Vector3(0, 0, -1)),
      hit(new THREE.Vector3(x, 1, -1), new THREE.Vector3(0, 0, 1)),
    ];
    expect(colours(1.575)).toEqual([0xffffff, 0x00ff00]);
    // The glass is 730 wide, with a 20 wide bar in the middle
    expect(colours(1.5 + (150 + 365) / 1000)).toEqual([0xffffff, 0x00ff00]);
    expect(colours(1.5 + (150 + 180) / 1000)).toEqual(["glass", "glass"]);
    const leafZ = meshes[0].getWorldPosition(new THREE.Vector3()).z;
    expect(hit(new THREE.Vector3(1, 1, leafZ), new THREE.Vector3(1, 0, 0))).toBe(0x0000ff);
    disposePlanGeometry(group);
  });

  it.each([
    ["left", "in", 0],
    ["left", "in", 45],
    ["left", "in", 90],
    ["left", "in", 180],
    ["left", "out", 45],
    ["right", "in", 45],
    ["right", "out", 45],
  ] as const)("positions a %s-hinged %s door at %s degrees", (hingeSide, swingDirection, openAngle) => {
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
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  width: 100,
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 2000,
                      contents: [
                        { type: "StandardDoor", hingeSide, swingDirection, ...(openAngle === 90 ? {} : { openAngle }) },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const door = plan.buildings[0].levels[0].walls[0].openings[0].contents[0];
    const mesh = meshesFor(group, door)[0];
    // The leaf keeps face A towards +Z, so a right-hinged leaf's hinge is at +X, on the face B side
    const flip = hingeSide === "left" ? 1 : -1;
    const start = mesh.localToWorld(new THREE.Vector3(-0.5 * flip, 0, 0.0175 * flip));
    const end = mesh.localToWorld(new THREE.Vector3(0.5 * flip, 0, 0.0175 * flip));
    const hingeX = hingeSide === "left" ? 1.5 : 2.5;
    const hingeZ = swingDirection === "out" ? -0.05 : 0.05;
    const sweep = (hingeSide === "left") === (swingDirection === "out") ? -openAngle : openAngle;
    const direction = hingeSide === "left" ? 1 : -1;
    expect(start.x).toBeCloseTo(hingeX);
    expect(start.z).toBeCloseTo(hingeZ);
    expect(end.x).toBeCloseTo(hingeX + direction * Math.cos((sweep * Math.PI) / 180));
    expect(end.z).toBeCloseTo(hingeZ + direction * Math.sin((sweep * Math.PI) / 180));
    disposePlanGeometry(group);
  });

  it("orients the open door with a rotated wall", () => {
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
                  id: "wall",
                  start: [1000, 2000],
                  end: [1000, 6000],
                  width: 100,
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 2000,
                      contents: [{ type: "StandardDoor", hingeSide: "left", swingDirection: "in" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const door = plan.buildings[0].levels[0].walls[0].openings[0].contents[0];
    const mesh = meshesFor(group, door)[0];
    const hinge = mesh.localToWorld(new THREE.Vector3(-0.5, 0, 0.0175));
    const end = mesh.localToWorld(new THREE.Vector3(0.5, 0, 0.0175));
    expect(hinge.x).toBeCloseTo(0.95);
    expect(hinge.z).toBeCloseTo(3.5);
    expect(end.x).toBeCloseTo(-0.05);
    expect(end.z).toBeCloseTo(3.5);
    disposePlanGeometry(group);
  });

  it("lines interior faces in their paint colour, deepens reveals to match, and leaves linings out when asked", () => {
    const plan = planWithInteriorFaces({
      colours: [{ id: "white", name: "White", value: "FFFFFF" }],
      defaults: {
        interiorWall: { colour: "white", lining: { type: "plasterboard", plasterboard: { thickness: 10 } } },
      },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls: [
                {
                  id: "wall",
                  start: [0, 0],
                  end: [3000, 0],
                  interiorFace: "A",
                  openings: [{ id: "opening", width: 1000, distanceAlongWall: 1500 }],
                },
              ],
            },
          ],
        },
      ],
    });
    const wall = plan.buildings[0].levels[0].walls[0];
    const wallMeshes = (group: THREE.Group) => {
      const meshes: THREE.Mesh[] = [];
      group.traverse((object) => {
        if (object instanceof THREE.Mesh && object.userData.item === wall) meshes.push(object);
      });
      return meshes;
    };
    const depth = (mesh: THREE.Mesh) => (mesh.geometry as THREE.BoxGeometry).parameters?.depth;

    const lined = createPlanGeometry(plan);
    const linings = wallMeshes(lined).filter((mesh) => Math.abs(depth(mesh) - 0.01) < 1e-9);
    // Beside the opening, and above it
    expect(linings).toHaveLength(3);
    for (const mesh of linings) {
      expect(mesh.position.z).toBeCloseTo(0.05);
      expect((mesh.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
    }
    // The reveal runs from the exterior face of the framing to the lining's face
    const reveal: THREE.Mesh[] = [];
    lined.traverse((object) => {
      if (object instanceof THREE.Mesh && object.userData.item === wall.openings[0]) reveal.push(object);
    });
    const box = new THREE.Box3().setFromObject(reveal.find((mesh) => depth(mesh) > 0.05)!);
    expect(box.max.z - box.min.z).toBeCloseTo(0.1);
    disposePlanGeometry(lined);

    const bare = createPlanGeometry(plan, { showWallLinings: false });
    expect(wallMeshes(bare).filter((mesh) => Math.abs(depth(mesh) - 0.01) < 1e-9)).toHaveLength(0);
    disposePlanGeometry(bare);
  });

  it("runs wall linings past a wall's end to meet round an outside corner", () => {
    // An L-shaped room, whose inside corner at (2000, 2000) is an outside corner of its walls
    const corners = [
      [0, 0],
      [4000, 0],
      [4000, 2000],
      [2000, 2000],
      [2000, 4000],
      [0, 4000],
    ];
    const walls = corners.map((start, index) => ({
      id: `wall${index}`,
      start,
      end: corners[(index + 1) % corners.length],
    }));
    const plan = Plan.fromJson({
      defaults: { interiorWall: { lining: { type: "plasterboard", plasterboard: { thickness: 10 } } } },
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              walls,
              rooms: [{ name: "Room", walls: walls.map(({ id }) => ({ ref: id })) }],
            },
          ],
        },
      ],
    });
    const level = plan.buildings[0].levels[0];
    const group = createPlanGeometry(plan);
    // How far along a wall its linings reach, from its start
    const liningReach = (index: number) => {
      const ends = meshesFor(group, level.walls[index])
        .map((mesh) => ({ mesh, size: (mesh.geometry as THREE.BoxGeometry).parameters }))
        .filter(({ size }) => size && Math.abs(size.depth - 0.01) < 1e-9)
        .flatMap(({ mesh, size }) => [mesh.position.x - size.width / 2, mesh.position.x + size.width / 2]);
      return { from: Math.min(...ends), to: Math.max(...ends) };
    };
    // Each lining reaches past the corner by the framing's half width and the other lining's thickness
    expect(liningReach(2).to).toBeCloseTo(2.055);
    expect(liningReach(3).from).toBeCloseTo(-0.055);
    disposePlanGeometry(group);
  });

  it("renders fences and room floors while omitting virtual and attic walls", () => {
    const plan = Plan.fromJson({
      fences: [{ id: "f", start: [0, 0], end: [2000, 0], height: 1500 }],
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 1,
              name: "Ground",
              // A room with no floor structure has no floor, so plain floors need one, hidden
              defaults: { floor: { structure: { type: "slab" } } },
              walls: [
                { id: "a", start: [0, 0], end: [2000, 0] },
                { id: "b", start: [2000, 0], end: [2000, 2000] },
                { id: "c", start: [2000, 2000], end: [0, 2000] },
                { id: "d", start: [0, 2000], end: [0, 0], virtual: true },
                {
                  id: "attic",
                  start: [0, 3000],
                  end: [2000, 3000],
                  attic: true,
                  openings: [
                    {
                      id: "opening",
                      width: 1000,
                      distanceAlongWall: 1000,
                      contents: [{ type: "Window", windowType: "awning" }],
                    },
                  ],
                },
              ],
              rooms: [{ name: "Room", walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }, { ref: "d" }] }],
            },
          ],
        },
      ],
    });
    const level = plan.buildings[0].levels[0];
    const group = createPlanGeometry(plan, { showFloorStructures: false });
    group.updateMatrixWorld(true);
    expect(meshesFor(group, level.rooms[0])).toHaveLength(1);
    expect(meshesFor(group, level.walls[3])).toHaveLength(0);
    expect(meshesFor(group, level.walls[4])).toHaveLength(0);
    expect(meshesFor(group, level.walls[4].openings[0])).toHaveLength(0);
    expect(meshesFor(group, level.walls[4].openings[0].contents[0])).toHaveLength(0);
    const fence = meshesFor(group, plan.fences[0])[0];
    expect(new THREE.Box3().setFromObject(fence).max.y).toBeCloseTo(1.5);
    // Fences are the built-in brown, unless the plan replaces it
    expect((fence.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x8b5a2b);
    const replaced = createPlanGeometry(
      Plan.fromJson({
        colours: [{ id: "brown", name: "Brown", value: "5C4033" }],
        fences: [{ id: "f", start: [0, 0], end: [2000, 0] }],
      }),
    );
    const replacedFence = replaced.children[0].children[0] as THREE.Mesh;
    expect((replacedFence.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x5c4033);
    disposePlanGeometry(replaced);
    // A fence's own colour comes first, then the plan's default
    const coloured = Plan.fromJson({
      colours: [
        { id: "green", name: "Green", value: "2E5E4E" },
        { id: "grey-blue", name: "Grey blue", value: "445566" },
      ],
      defaults: { fence: { colour: "green" } },
      fences: [
        { id: "a", start: [0, 0], end: [2000, 0] },
        { id: "b", start: [0, 1000], end: [2000, 1000], colour: "grey-blue" },
      ],
    });
    const colouredGroup = createPlanGeometry(coloured);
    const fenceColour = (fence: object) =>
      (meshesFor(colouredGroup, fence)[0].material as THREE.MeshStandardMaterial).color.getHex();
    expect(fenceColour(coloured.fences[0])).toBe(0x2e5e4e);
    expect(fenceColour(coloured.fences[1])).toBe(0x445566);
    disposePlanGeometry(colouredGroup);
    expect(levelElevations([level]).get(level)).toBe(0);
    disposePlanGeometry(group);
  });

  it("supports picking and highlighting an empty opening without rebuilding geometry", () => {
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
                  id: "wall",
                  start: [0, 0],
                  end: [4000, 0],
                  openings: [
                    { id: "opening", width: 1000, distanceAlongWall: 2000, height: 1000, distanceFromFloor: 1000 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const opening = plan.buildings[0].levels[0].walls[0].openings[0];
    const group = createPlanGeometry(plan);
    group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(2, 1.5, 5), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(group, true)[0];
    expect(hit.object.userData.target).toEqual({ kind: "opening", item: opening });
    const mesh = hit.object;
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshBasicMaterial))
      throw new Error("Unexpected mesh");
    const geometry = mesh.geometry;
    expect(mesh.material.opacity).toBe(0);
    highlightSelection(group, { targets: [{ kind: "opening", item: opening }], activeIndex: 0 });
    expect(mesh.material.opacity).toBe(0.3);
    expect(mesh.geometry).toBe(geometry);
    highlightSelection(group, { targets: [], activeIndex: -1 });
    expect(mesh.material.opacity).toBe(0);
    disposePlanGeometry(group);
  });

  it("highlights every selected room in 3D", () => {
    const plan = Plan.fromJson({
      buildings: [
        {
          name: "House",
          levels: [
            {
              number: 0,
              name: "Ground",
              // A room with no floor structure has no floor, so plain floors need one, hidden
              defaults: { floor: { structure: { type: "slab" } } },
              walls: [
                { id: "a", start: [0, 0], end: [1000, 0] },
                { id: "b", start: [1000, 0], end: [1000, 1000] },
                { id: "c", start: [1000, 1000], end: [0, 1000] },
                { id: "d", start: [0, 1000], end: [0, 0] },
              ],
              rooms: [
                { name: "First", walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }, { ref: "d" }] },
                { name: "Second", walls: [{ ref: "a" }, { ref: "b" }, { ref: "c" }, { ref: "d" }] },
              ],
            },
          ],
        },
      ],
    });
    const [first, second] = plan.buildings[0].levels[0].rooms;
    const group = createPlanGeometry(plan, { showFloorStructures: false });
    highlightSelection(group, { targets: [{ kind: "room", item: second }], activeIndex: 0, rooms: [first, second] });
    const firstMaterial = meshesFor(group, first)[0].material;
    const secondMaterial = meshesFor(group, second)[0].material;
    if (
      !(firstMaterial instanceof THREE.MeshStandardMaterial) ||
      !(secondMaterial instanceof THREE.MeshStandardMaterial)
    )
      throw new Error("Unexpected room material");
    expect(firstMaterial.emissive.getHex()).toBe(0x155177);
    expect(secondMaterial.emissive.getHex()).toBe(0x8b1111);
    disposePlanGeometry(group);
  });
});

describe("cladding of gables", () => {
  const wall = (id: string, start: [number, number], end: [number, number], virtual = false) => ({
    id,
    type: "timberFramed",
    start,
    end,
    ...(virtual && { virtual }),
  });
  // A room with a verandah along its north side, whose east end is a virtual wall in line with the room's, under one
  // roof with gables at both ends, and a storey above the west end
  const room = [
    wall("south", [0, 0], [10000, 0]),
    wall("east", [10000, 0], [10000, 4000]),
    wall("north", [10000, 4000], [0, 4000]),
    wall("west", [0, 4000], [0, 0]),
  ];
  const verandah = [
    wall("postsEast", [10000, 4000], [10000, 5000], true),
    wall("postsNorth", [10000, 5000], [0, 5000], true),
    wall("postsWest", [0, 5000], [0, 4000], true),
  ];
  const upper = [
    wall("uSouth", [0, 1000], [6000, 1000]),
    wall("uEast", [6000, 1000], [6000, 3000]),
    wall("uNorth", [6000, 3000], [0, 3000]),
    wall("uWest", [0, 3000], [0, 1000]),
  ];
  const refs = (walls: { id: string }[]) => walls.map(({ id }) => ({ ref: id }));
  const plan = Plan.fromJson({
    defaults: { exteriorWall: { cladding: { type: "weatherboard" } }, roof: { eavesOverhang: 500, pitch: 30 } },
    buildings: [
      {
        name: "Test",
        levels: [
          {
            number: 0,
            name: "Ground",
            // Its cladding starts below its floor, so it isn't a whole number of courses high
            defaults: { floor: { structure: { type: "slab" } } },
            walls: [...room, ...verandah],
            rooms: [
              { name: "Room", walls: refs(room) },
              { name: "Verandah", outdoor: true, walls: refs([room[2], ...verandah]) },
            ],
          },
          {
            number: 1,
            name: "Upper",
            // Deep enough that the soffit is above the ground floor's framing
            defaults: { floor: { structure: { type: "joists", joists: { depth: 290 } } } },
            walls: upper,
            rooms: [{ name: "Room", walls: refs(upper) }],
          },
        ],
        roofs: [
          {
            id: "lower",
            name: "Lower",
            level: 0,
            edges: [
              { ref: "south" },
              { ref: "east", type: "gable" },
              { ref: "postsEast" },
              { ref: "postsNorth" },
              { ref: "postsWest" },
              { ref: "west", type: "gable" },
            ],
          },
          { id: "upper", name: "Upper", level: 1, edges: refs(upper) },
        ],
      },
    ],
  });
  const group = createPlanGeometry(plan);
  group.updateMatrixWorld(true);
  const cladding: THREE.Mesh[] = [];
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && object.name === "cladding") cladding.push(object);
  });

  it("closes a gable over a verandah, round its corner and out over the eaves", () => {
    const roof = roofGeometry(plan.buildings[0].roofs[0])!;
    const soffit = roof.base - 0.2 + 0.02;
    const raycaster = new THREE.Raycaster();
    // Along the gable from the middle of the room to near the fascia, between the eaves soffit and the verge soffit
    for (const y of [3, 3.9, 4.03, 4.05, 4.06, 4.069, 4.08, 4.5, 4.99, 5.04, 5.06, 5.1, 5.3]) {
      const height = roof.base + (5.57 - y) * Math.tan(Math.PI / 6) - 0.18;
      raycaster.set(new THREE.Vector3(12, (soffit + height) / 2, y), new THREE.Vector3(-1, 0, 0));
      const hits = raycaster.intersectObjects(cladding);
      expect(hits[0]?.point.x, `at ${y}`).toBeGreaterThan(10.045);
    }
  });

  it("runs up to the soffit at a verandah's corner, past the end of its room", () => {
    const soffit = roofGeometry(plan.buildings[0].roofs[0])!.base - 0.2 + 0.02;
    expect(soffit).toBeGreaterThan(plan.buildings[0].levels[0].framingHeight.metres + 0.02);
    const raycaster = new THREE.Raycaster();
    for (const x of [9.9, 10.02, 10.05]) {
      raycaster.set(new THREE.Vector3(x, soffit - 0.01, 4.5), new THREE.Vector3(0, 0, -1));
      expect(raycaster.intersectObjects(cladding)[0]?.point.z, `at ${x}`).toBeGreaterThan(4.045);
    }
  });

  it("closes the end of a verge cut away by the storey above", () => {
    const roof = roofGeometry(plan.buildings[0].roofs[0])!;
    const barges = meshesFor(group, plan.buildings[0].roofs[0]).filter((mesh) => mesh.name === "barge");
    // Along the gable, in the verge's overhang, from beside the upper storey's wall to where the roof is cut
    const height = roof.base + (5.57 - 3.045) * Math.tan(Math.PI / 6) - 0.1;
    const raycaster = new THREE.Raycaster(new THREE.Vector3(-0.2, height, 2), new THREE.Vector3(0, 0, 1));
    expect(raycaster.intersectObjects(barges)[0]?.point.z).toBeCloseTo(3.045);
  });

  it("carries on past a low soffit's height where the storey above cuts the roof away", () => {
    const low = Plan.fromJson(plan.toJson());
    low.buildings[0].roofs[0].defaults = { roof: { soffit: { height: 2250 } } };
    const lowGroup = createPlanGeometry(low);
    lowGroup.updateMatrixWorld(true);
    const lowCladding: THREE.Mesh[] = [];
    lowGroup.traverse((object) => {
      if (object instanceof THREE.Mesh && object.name === "cladding") lowCladding.push(object);
    });
    const framing = low.buildings[0].levels[0].framingHeight.metres;
    // On the west side, where the storeys' walls are in line
    for (const height of [2.24, 2.3, framing - 0.01, framing + 0.05]) {
      const raycaster = new THREE.Raycaster(new THREE.Vector3(-3, height, 2), new THREE.Vector3(1, 0, 0));
      expect(raycaster.intersectObjects(lowCladding)[0]?.point.x, `at ${height}`).toBeLessThan(-0.045);
    }
    disposePlanGeometry(lowGroup);
  });

  it("sets out courses in line where a storey's cladding meets the one below", () => {
    // The undersides of the boards on the west faces, where the storeys' walls are in line
    const undersides = new Set<string>();
    const pitch = 0.15;
    for (const mesh of cladding) {
      const position = mesh.geometry.getAttribute("position");
      const normal = mesh.geometry.getAttribute("normal");
      for (let i = 0; i < position.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        if (point.x > -0.0699 || normal.getY(i) > -0.99) continue;
        undersides.add((((point.y % pitch) + pitch + 1e-4) % pitch).toFixed(3));
      }
    }
    // One offset within a course, apart from where the gable's boards start at the soffit
    const soffit = roofGeometry(plan.buildings[0].roofs[0])!.base - 0.2 + 0.02;
    undersides.delete((((soffit % pitch) + 1e-4) % pitch).toFixed(3));
    expect([...undersides]).toHaveLength(1);
    disposePlanGeometry(group);
  });
});

describe("cladding under roofs", () => {
  const wall = (id: string, start: [number, number], end: [number, number]) => ({
    id,
    type: "timberFramed",
    start,
    end,
  });
  const box = [
    wall("south", [0, 0], [10000, 0]),
    wall("east", [10000, 0], [10000, 4000]),
    wall("north", [10000, 4000], [0, 4000]),
    wall("west", [0, 4000], [0, 0]),
  ];
  const upper = [
    wall("uSouth", [0, 0], [6000, 0]),
    wall("uEast", [6000, 0], [6000, 4000]),
    wall("uNorth", [6000, 4000], [0, 4000]),
    wall("uWest", [0, 4000], [0, 0]),
  ];
  const refs = (walls: { id: string }[]) => walls.map(({ id }) => ({ ref: id }));
  const plan = Plan.fromJson({
    defaults: { exteriorWall: { cladding: { type: "weatherboard" } }, roof: { eavesOverhang: 500, pitch: 30 } },
    buildings: [
      {
        name: "Test",
        levels: [
          { number: 0, name: "Ground", totalHeight: 2400, walls: box, rooms: [{ name: "Room", walls: refs(box) }] },
          { number: 1, name: "Upper", totalHeight: 2400, walls: upper, rooms: [{ name: "Room", walls: refs(upper) }] },
        ],
        roofs: [
          { id: "lower", name: "Lower", level: 0, edges: box.map(({ id }) => ({ ref: id })) },
          { id: "upper", name: "Upper", level: 1, edges: upper.map(({ id }) => ({ ref: id })) },
        ],
      },
    ],
  });
  const group = createPlanGeometry(plan, { showRoofs: true, showWallCladding: true });
  group.updateMatrixWorld(true);
  const [ground, first] = plan.buildings[0].levels;
  const claddingOf = (id: string, level: typeof ground) => {
    const target = level.walls.find((candidate) => candidate.id === id)!;
    const meshes = meshesFor(group, target).filter((mesh) => mesh.name === "cladding");
    return meshes.reduce((box, mesh) => box.union(new THREE.Box3().setFromObject(mesh)), new THREE.Box3());
  };

  // The lowest point of a wall's cladding between two plan y values
  const lowestBetween = (id: string, level: typeof ground, from: number, to: number) => {
    const target = level.walls.find((candidate) => candidate.id === id)!;
    let lowest = Infinity;
    for (const mesh of meshesFor(group, target).filter((candidate) => candidate.name === "cladding")) {
      const position = mesh.geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        if (point.z > from && point.z < to) lowest = Math.min(lowest, point.y);
      }
    }
    return lowest;
  };

  it("runs up to the eaves soffit, the lip above the fascia's bottom edge", () => {
    // Past the storey above, whose wall is in line with it: below that there are no eaves, and it is clad all the way up
    const south = ground.walls.find(({ id }) => id === "south")!;
    const heights = meshesFor(group, south)
      .filter((mesh) => mesh.name === "cladding")
      .flatMap((mesh) => {
        const position = mesh.geometry.getAttribute("position");
        return Array.from({ length: position.count }, (_, i) =>
          new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
        );
      });
    expect(Math.max(...heights.filter(({ x }) => x > 6.2).map(({ y }) => y))).toBeCloseTo(2.4 - 0.2 + 0.02, 3);
    expect(Math.max(...heights.filter(({ x }) => x < 5.9).map(({ y }) => y))).toBeCloseTo(2.4, 3);
  });

  it("starts above a lower roof that a wall rises out of, and keeps it where the roof is cut away beside it", () => {
    const elevation = levelElevations(plan.buildings[0].levels).get(first)!;
    // The lower roof against the upper storey's east wall rises from the eaves at the upper floor, at 30°: half a metre
    // in from its south wall, it is 1.07m from the eaves, and in the middle, 2.57m
    const eaves = 0.045 + 0.025 + 0.5;
    const roofAt = (y: number) => elevation + (y + eaves) * Math.tan(Math.PI / 6);
    expect(lowestBetween("uEast", first, 0.5, 3.5)).toBeGreaterThan(roofAt(0.5));
    expect(lowestBetween("uEast", first, 1.9, 2.1)).toBeGreaterThan(roofAt(1.9));
    expect(lowestBetween("uEast", first, 1.9, 2.1)).toBeLessThan(roofAt(2) + 0.1);
    // The upper storey's west wall is in line with the west wall below, where the roof is cut away beside it
    expect(claddingOf("uWest", first).min.y).toBeLessThan(elevation + 0.01);
  });

  it("draws the fascia, soffit and flashings with the roof", () => {
    const names = new Set(meshesFor(group, plan.buildings[0].roofs[0]).map((mesh) => mesh.name));
    for (const name of ["fascia", "eavesSoffit", "flashing"]) expect(names.has(name)).toBe(true);
    disposePlanGeometry(group);
  });
});
