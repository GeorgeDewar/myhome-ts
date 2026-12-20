import * as THREE from "three";
import type { Ring } from "polygon-clipping";
import { describe, expect, it } from "vitest";
import { roofFinishGeometry } from "./roofMeshes";

/** The volume inside a closed surface, which is negative if its triangles face inwards. */
const volume = (geometry: THREE.BufferGeometry) => {
  const position = geometry.getAttribute("position");
  const corner = (index: number) => new THREE.Vector3().fromBufferAttribute(position, index);
  let total = 0;
  for (let index = 0; index < position.count; index += 3) {
    total += corner(index).dot(corner(index + 1).cross(corner(index + 2))) / 6;
  }
  return total;
};

describe("roofFinishGeometry", () => {
  it("faces outwards whichever way the outlines wind", () => {
    const square = (from: number, to: number): Ring => [
      [from, from],
      [to, from],
      [to, to],
      [from, to],
      [from, from],
    ];
    const outer = square(0, 4);
    const hole = square(1, 2);
    for (const polygon of [
      [outer, hole],
      [outer.toReversed(), hole],
      [outer, hole.toReversed()],
      [outer.toReversed(), hole.toReversed()],
    ]) {
      const part = {
        kind: "eavesSoffit" as const,
        polygons: [polygon],
        bottom: { a: 1, x: 0, y: 0 },
        top: { a: 3, x: 0, y: 0 },
      };
      expect(volume(roofFinishGeometry(part, 0))).toBeCloseTo(30);
    }
  });
});
