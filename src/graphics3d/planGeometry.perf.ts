// The size of the 3D scene for the test plan and how long it takes to build, for comparing changes: `pnpm perf:3d`.
// The counts are exact; the times vary from run to run and machine to machine, so compare them on one machine.
import { it } from "vitest";
import * as THREE from "three";
import testPlan from "../testData/McKeefry.json";
import { Plan } from "../model/Plan";
import { createPlanGeometry, disposePlanGeometry } from "./planGeometry";

const RUNS = 15;

const sceneStats = (group: THREE.Group) => {
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  let meshes = 0;
  let transparent = 0;
  let triangles = 0;
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    meshes++;
    geometries.add(object.geometry);
    const objectMaterials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of objectMaterials) materials.add(material);
    if (
      objectMaterials.some(
        (material) => material.transparent || (material as THREE.MeshPhysicalMaterial).transmission > 0,
      )
    ) {
      transparent++;
    }
    const geometry = object.geometry as THREE.BufferGeometry;
    triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
  });
  const transmission = [...materials].some((material) => (material as THREE.MeshPhysicalMaterial).transmission > 0);
  return {
    meshes,
    materials: materials.size,
    geometries: geometries.size,
    triangles,
    transparent,
    // About how many draws each frame takes: transmission draws the opaque meshes a second time, as the view
    // through the glass
    drawsPerFrame: transmission ? 2 * meshes - transparent : meshes,
  };
};

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

it("measures the 3D scene of the test plan", () => {
  const plan = Plan.fromJson(testPlan);
  const rows = [true, false].map((showWallLinings) => {
    const times: number[] = [];
    let stats: ReturnType<typeof sceneStats> | undefined;
    for (let run = 0; run < RUNS; run++) {
      const start = performance.now();
      const group = createPlanGeometry(plan, { showWallLinings });
      times.push(performance.now() - start);
      stats ??= sceneStats(group);
      disposePlanGeometry(group);
    }
    return { wallLinings: showWallLinings, ...stats!, buildMs: Number(median(times).toFixed(1)) };
  });
  // Written directly, as Vitest doesn't show what passing tests log
  const columns = Object.keys(rows[0]) as (keyof (typeof rows)[number])[];
  const cells = [columns.map(String), ...rows.map((row) => columns.map((column) => String(row[column])))];
  const widths = columns.map((_, index) => Math.max(...cells.map((line) => line[index].length)));
  const lines = cells.map((line) => line.map((cell, index) => cell.padStart(widths[index])).join("  "));
  // The app's type settings don't include Node's
  const { stdout } = (globalThis as unknown as { process: { stdout: { write: (text: string) => void } } }).process;
  stdout.write(`\nTest plan 3D scene (build time is the median of ${RUNS} runs)\n${lines.join("\n")}\n\n`);
});
