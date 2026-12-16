import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { wallCladdingPieces } from "../model/geom/wallCladding";
import { Plan } from "../model/Plan";
import { claddingGeometry } from "./claddingGeometry";

// A 4m by 3m room clad in weatherboards with a 150mm cover, 25mm thick at the bottom and 10mm at the top. Face B of
// each wall is outside.
const northPiece = () => {
  const plan = Plan.fromJson({
    formatVersion: 4,
    defaults: { exteriorWall: { cladding: { type: "weatherboard" } } },
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              { id: "north", type: "timberFramed", start: [0, 0], end: [4000, 0] },
              { id: "east", type: "timberFramed", start: [4000, 0], end: [4000, 3000] },
              { id: "south", type: "timberFramed", start: [4000, 3000], end: [0, 3000] },
              { id: "west", type: "timberFramed", start: [0, 3000], end: [0, 0] },
            ],
            rooms: [{ name: "Lounge", walls: [{ ref: "north" }, { ref: "east" }, { ref: "south" }, { ref: "west" }] }],
          },
        ],
      },
    ],
  });
  return wallCladdingPieces(plan.buildings[0].levels[0]).find((piece) => piece.wall.id === "north")!;
};

const bounds = (geometry: THREE.BufferGeometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
};

describe("cladding geometry", () => {
  it("runs courses from the bottom up to the top, out from the framing by the cladding's thickness", () => {
    const box = bounds(claddingGeometry(northPiece(), -0.2, 2.4, [])!);
    expect(box.min.y).toBeCloseTo(-0.2);
    expect(box.max.y).toBeCloseTo(2.4);
    // Face B is on the negative side
    expect(box.max.z).toBeCloseTo(-0.045);
    expect(box.min.z).toBeCloseTo(-0.07);
    // To the outer corners of the mitres
    expect(box.min.x).toBeCloseTo(-0.07);
    expect(box.max.x).toBeCloseTo(4.07);
  });

  it("slopes each board's face back from its bottom edge to the board above", () => {
    const geometry = claddingGeometry(northPiece(), 0, 0.15, [])!;
    const positions = geometry.getAttribute("position");
    const outAt = (y: number) => {
      let out = 0;
      for (let index = 0; index < positions.count; index++) {
        if (Math.abs(positions.getY(index) - y) < 1e-6) out = Math.max(out, -positions.getZ(index) - 0.045);
      }
      return out;
    };
    expect(outAt(0)).toBeCloseTo(0.025);
    expect(outAt(0.15)).toBeCloseTo(0.01);
  });

  it("runs its texture up each course, with undersides in the shade at the top", () => {
    const geometry = claddingGeometry(northPiece(), 0, 0.3, [])!;
    const positions = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    for (let index = 0; index < positions.count; index += 3) {
      const ys = [0, 1, 2].map((offset) => positions.getY(index + offset));
      const zs = [0, 1, 2].map((offset) => positions.getZ(index + offset));
      const vs = [0, 1, 2].map((offset) => uv.getY(index + offset));
      // The underside of the second course, out beyond the first course's top
      if (ys.every((y) => Math.abs(y - 0.15) < 1e-9) && zs.some((z) => z < -0.0551)) expect(vs).toEqual([1, 1, 1]);
    }
    // On the face, a board's bottom edge is at the bottom of the texture
    let edges = 0;
    for (let index = 0; index < positions.count; index += 3) {
      const corners = [0, 1, 2].map((offset) => index + offset);
      if (corners.every((corner) => positions.getY(corner) === positions.getY(index))) continue;
      for (const corner of corners) {
        if (Math.abs(positions.getZ(corner) + 0.07) > 1e-9 || Math.abs(positions.getY(corner)) > 1e-9) continue;
        expect(uv.getY(corner)).toBeCloseTo(0);
        edges++;
      }
    }
    expect(edges).toBeGreaterThan(0);
  });

  it("leaves holes empty", () => {
    const hole = { left: 1, right: 2, bottom: 0.5, top: 1.5 };
    const geometry = claddingGeometry(northPiece(), 0, 2.4, [hole])!;
    const positions = geometry.getAttribute("position");
    for (let index = 0; index < positions.count; index += 3) {
      // The middle of each triangle is outside the hole
      const x = (positions.getX(index) + positions.getX(index + 1) + positions.getX(index + 2)) / 3;
      const y = (positions.getY(index) + positions.getY(index + 1) + positions.getY(index + 2)) / 3;
      expect(x > hole.left + 1e-6 && x < hole.right - 1e-6 && y > hole.bottom + 1e-6 && y < hole.top - 1e-6).toBe(
        false,
      );
    }
  });
});
