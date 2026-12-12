import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { voxelize, type Grid } from "./gridBounce";

const grid: Grid = { min: new THREE.Vector3(0, 0, 0), size: new THREE.Vector3(10, 10, 10), cell: 0.2 };
const at = (cells: Uint8Array, x: number, y: number, z: number) => cells[x + 10 * (z + 10 * y)];

const box = (colour: number, castShadow = true) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: colour }));
  mesh.position.set(1, 1, 1);
  mesh.castShadow = castShadow;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
};

describe("voxelize", () => {
  it("marks the cells that a mesh's surfaces pass through, with how much light they reflect", () => {
    const cells = voxelize(box(0xffffff), grid);
    // The box spans 0.5 to 1.5 m on each axis: its faces are in cells 2 and 7, and its inside is empty
    expect(at(cells, 2, 4, 4)).toBe(242);
    expect(at(cells, 7, 4, 4)).toBe(242);
    expect(at(cells, 4, 2, 4)).toBe(242);
    expect(at(cells, 4, 4, 4)).toBe(0);
    expect(at(cells, 9, 9, 9)).toBe(0);
  });

  it("leaves out meshes that don't cast shadows, such as glass", () => {
    expect(voxelize(box(0xffffff, false), grid).every((cell) => cell === 0)).toBe(true);
  });

  it("marks dark surfaces as reflecting less", () => {
    expect(at(voxelize(box(0x404040), grid), 2, 4, 4)).toBeLessThan(30);
  });
});
