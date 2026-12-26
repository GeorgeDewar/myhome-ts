import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import type { JsonPlan, JsonWall } from "../model/json/Document";
import { roofGeometry } from "../model/geom/roofGeometry";
import {
  eavesSnaps,
  heightAlongRay,
  MEETING_ABOVE_FASCIA_BOTTOM_METRES,
  pitchAlongRay,
  pitchHandleAt,
  pitchSnaps,
  roofHandles,
  snapValue,
} from "./roofHandles";

const wall = (id: string, start: [number, number], end: [number, number]): JsonWall => ({
  id,
  type: "timberFramed",
  start,
  end,
});

// A 10m by 4m house with a hip roof, and a lean-to 2.5m deep on its south side, as a conservatory against a house
const walls = [
  wall("south", [0, 0], [10000, 0]),
  wall("east", [10000, 0], [10000, 4000]),
  wall("north", [10000, 4000], [0, 4000]),
  wall("west", [0, 4000], [0, 0]),
  wall("ltWest", [6000, 0], [6000, -2500]),
  wall("ltFront", [6000, -2500], [10000, -2500]),
  wall("ltEast", [10000, -2500], [10000, 0]),
];
const building = (leanTo: { pitch?: number; eavesHeight?: number } = {}) =>
  Plan.fromJson({
    defaults: { roof: { eavesOverhang: 500, gableOverhang: 300, fascia: { depth: 200 } } },
    buildings: [
      {
        id: "test",
        name: "Test",
        levels: [{ id: "ground", number: 0, name: "Ground", totalHeight: 2400, walls }],
        roofs: [
          {
            id: "house",
            name: "House",
            level: "ground",
            pitch: 30,
            edges: [{ ref: "south" }, { ref: "east" }, { ref: "north" }, { ref: "west" }],
          },
          {
            id: "leanTo",
            name: "Lean-to",
            level: "ground",
            pitch: 5,
            overhang: 0,
            eavesHeight: 2000,
            ...leanTo,
            edges: [
              { ref: "ltWest", type: "gable" },
              { ref: "ltFront" },
              { ref: "ltEast", type: "gable" },
              { ref: "south", type: "gable" },
            ],
          },
        ],
      },
    ],
  } as JsonPlan).buildings[0];
const leanToGeometry = (leanTo: { pitch?: number; eavesHeight?: number } = {}) =>
  roofGeometry(building(leanTo).roofs[1])!;
// The level's floor in the world
const ELEVATION = 0.5;
// From the lean-to's front, 2.545m out from the house's wall line, to the house's eaves, 0.545m out
const RUN_TO_HOUSE_EAVES = 2;

describe("roofHandles", () => {
  it("puts a pitch arrow up each plane from the middle of its eaves, and a dot on its fascia", () => {
    const geometry = leanToGeometry();
    const [pitch, eaves] = roofHandles(geometry, ELEVATION);
    expect(pitch.kind).toBe("pitch");
    expect(pitch.eaves.x).toBeCloseTo(8, 6);
    expect(pitch.eaves.y).toBeCloseTo(-2.545, 6);
    expect(pitch.run).toBeCloseTo(0.6, 6);
    expect(pitch.at.y).toBeCloseTo(ELEVATION + 2 + 0.6 * Math.tan((5 * Math.PI) / 180), 6);
    expect(pitch.at.z).toBeCloseTo(-2.545 + 0.6, 6);
    expect(eaves.kind).toBe("eaves");
    expect(eaves.at.y).toBeCloseTo(ELEVATION + 2 - 0.1, 6);
  });
});

describe("dragging", () => {
  const camera = new THREE.Vector3(4, 4, -6);
  const rayTo = (point: THREE.Vector3) =>
    new THREE.Ray(camera.clone(), new THREE.Vector3().subVectors(point, camera).normalize());

  it("gives the pitch that puts the arrow under the pointer", () => {
    const geometry = leanToGeometry();
    const [handle] = roofHandles(geometry, ELEVATION);
    const wanted = pitchHandleAt(handle, ELEVATION, geometry.base, 12);
    expect(pitchAlongRay(handle, ELEVATION, geometry.base, rayTo(wanted))).toBeCloseTo(12, 6);
    // Further up the same slope is the same pitch
    const further = pitchHandleAt({ ...handle, run: 1.5 }, ELEVATION, geometry.base, 12);
    expect(pitchAlongRay(handle, ELEVATION, geometry.base, rayTo(further))).toBeCloseTo(12, 6);
  });

  it("gives the height on the upright line through the dot nearest the pointer", () => {
    const [, handle] = roofHandles(leanToGeometry(), ELEVATION);
    const above = handle.at.clone().setY(3.2);
    expect(heightAlongRay(handle.at, rayTo(above))).toBeCloseTo(3.2, 6);
  });
});

describe("snaps", () => {
  it("meet another roof's fascia, just above its bottom, so the roof is cut away under it", () => {
    const geometry = leanToGeometry();
    const [face] = geometry.faces;
    const meets = pitchSnaps(geometry, face, ELEVATION).find((snap) => snap.label === "Meets House")!;
    const rise = 2.4 - 0.2 + MEETING_ABOVE_FASCIA_BOTTOM_METRES - 2;
    expect(meets.value).toBeCloseTo((Math.atan2(rise, RUN_TO_HOUSE_EAVES) * 180) / Math.PI, 6);
    expect(meets.guide?.[0].y).toBeCloseTo(ELEVATION + 2.2, 6);
    expect(geometry.cuts).toHaveLength(0);
    expect(leanToGeometry({ pitch: Math.round(meets.value * 100) / 100 }).cuts).toHaveLength(1);
    expect(pitchSnaps(geometry, face, ELEVATION)).toContainEqual({ value: 30, label: "Same as House" });
  });

  it("give the eaves height that meets another roof at the plane's pitch, and the level above's floor", () => {
    const geometry = leanToGeometry({ pitch: 4 });
    const snaps = eavesSnaps(geometry, geometry.faces[0], ELEVATION);
    expect(snaps[0]).toEqual({ value: 2.4, label: "Level above's floor" });
    const meets = snaps.find((snap) => snap.label === "Meets House")!;
    const height = Math.round(meets.value * 1000);
    expect(leanToGeometry({ pitch: 4, eavesHeight: height }).cuts).toHaveLength(1);
    expect(leanToGeometry({ pitch: 4, eavesHeight: height + 250 }).cuts).toHaveLength(0);
  });

  it("give the highest eaves that let the soffit fit under trusses, where that is below the level above's floor", () => {
    const { roofs } = building({ pitch: 4 });
    // A soffit 15mm above the fascia's bottom, 6mm thick, under chords at 2400mm
    roofs[1].defaults = { roof: { framing: { type: "trusses" }, fascia: { depth: 100 }, soffit: { lip: 115 } } };
    const geometry = roofGeometry(roofs[1])!;
    expect(eavesSnaps(geometry, geometry.faces[0], ELEVATION)[0]).toEqual({
      value: 2.379,
      label: "Highest for the soffit",
    });
  });

  it("take the nearest named snap within reach on screen, then a step, then the value rounded", () => {
    const screenAt = (value: number) => new THREE.Vector2(value * 10, 0);
    const snaps = [{ value: 9.7, label: "Meets House" }];
    expect(snapValue(9.4, snaps, 1, 0.1, screenAt, 5)).toEqual({ value: 9.7, snap: snaps[0] });
    expect(snapValue(10.1, [], 1, 0.1, screenAt, 5)).toEqual({ value: 10 });
    expect(snapValue(10.62, [], 1, 0.1, screenAt, 3).value).toBeCloseTo(10.6, 9);
  });
});
