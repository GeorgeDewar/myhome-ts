import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import { lightMarkers } from "./lightMarkers";
import { highlightSelection } from "./planGeometry";

const plan = () =>
  Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [{ number: 0, name: "Ground", walls: [], ceilingLights: [{ id: "light1", position: [1000, 1000] }] }],
      },
    ],
  });

describe("light markers", () => {
  it("keep their glow's colour unless their light is selected", () => {
    const shown = plan();
    const markers = lightMarkers(shown);
    const mesh = markers.getObjectByProperty("type", "Mesh") as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.MeshBasicMaterial
    >;
    const glow = mesh.material.color.getHex();
    highlightSelection(markers, { targets: [], activeIndex: -1 });
    expect(mesh.material.color.getHex()).toBe(glow);
    const light = shown.buildings[0].levels[0].ceilingLights[0];
    highlightSelection(markers, { targets: [{ kind: "light", item: light }], activeIndex: 0 });
    expect(mesh.material.color.getHex()).toBe(0xd64545);
    highlightSelection(markers, { targets: [], activeIndex: -1 });
    expect(mesh.material.color.getHex()).toBe(glow);
  });
});
