import * as THREE from "three";
import type { SelectionTarget } from "../gui/selection";
import { CeilingLight } from "../model/Light";
import type { Plan } from "../model/Plan";
import { drawnLampColour } from "./lighting/colourTemperature";
import { MOUNTED_CLEARANCE_METRES, planLights } from "./lighting/planLights";

/**
 * Stand-ins for the fittings of a plan's lights, until there are models of them: a disc for a downlight, a drum for a
 * light on a ceiling, a globe on a cord for a pendant, and a block on a wall. They glow in their light's colour when the
 * lights are on, and are white otherwise, and cast no shadows, so they don't block their own light.
 */

// Sizes in metres
const DOWNLIGHT_RADIUS = 0.045;
const DRUM_RADIUS = 0.15;
const DRUM_DEPTH = 0.06;
const GLOBE_RADIUS = 0.1;
const CORD_RADIUS = 0.003;
const WALL_LIGHT_SIZE = { width: 0.14, height: 0.2, depth: 0.07 };

/** The colour of a marker's glow, for its light's colour: as bright as it can be, so it isn't toned down. */
const glow = (colour: THREE.Color) => {
  const peak = Math.max(colour.r, colour.g, colour.b, 1e-6);
  return new THREE.Color(colour.r / peak, colour.g / peak, colour.b / peak);
};

/** A glowing part of a marker: its material when its light is on, and when it is off. */
type MarkerMaterials = { on: THREE.MeshBasicMaterial; off: THREE.MeshStandardMaterial };

const markerMaterials = (colour: THREE.Color): MarkerMaterials => ({
  on: new THREE.MeshBasicMaterial({ color: glow(colour), toneMapped: false }),
  // Like opal glass
  off: new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.4 }),
});

const markerMaterialsOf = (object: THREE.Object3D): MarkerMaterials | undefined => object.userData.markerMaterials;

/** A marker for each light in the plan, each picking its light. */
export const lightMarkers = (plan: Plan) => {
  const group = new THREE.Group();
  group.name = "light markers";
  group.userData.lightMarkers = true;
  for (const lamp of planLights(plan).lamps) {
    const light = lamp.light;
    if (!light) continue;
    const target: SelectionTarget = { kind: "light", item: light };
    const marker = new THREE.Group();
    marker.position.copy(lamp.position);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material | MarkerMaterials, at?: THREE.Vector3) => {
      const glowing = !(material instanceof THREE.Material);
      const mesh = new THREE.Mesh(geometry, glowing ? material.on : material);
      if (glowing) mesh.userData.markerMaterials = material;
      if (at) mesh.position.copy(at);
      mesh.userData.target = target;
      marker.add(mesh);
      return mesh;
    };
    if (light instanceof CeilingLight) {
      const ceiling = MOUNTED_CLEARANCE_METRES;
      if (light.mount === "recessed") {
        const disc = add(new THREE.CircleGeometry(DOWNLIGHT_RADIUS, 24), markerMaterials(lamp.colour));
        // Facing down, just under the ceiling
        disc.rotation.x = Math.PI / 2;
        disc.position.y = ceiling - 0.002;
      } else if (light.mount === "surface") {
        add(
          new THREE.CylinderGeometry(DRUM_RADIUS, DRUM_RADIUS, DRUM_DEPTH, 32),
          markerMaterials(lamp.colour),
          new THREE.Vector3(0, ceiling - DRUM_DEPTH / 2, 0),
        );
      } else {
        const drop = light.drop.metres;
        add(new THREE.SphereGeometry(GLOBE_RADIUS, 24, 16), markerMaterials(lamp.colour));
        add(
          new THREE.CylinderGeometry(CORD_RADIUS, CORD_RADIUS, drop, 6),
          new THREE.MeshStandardMaterial({ color: 0x222222 }),
          new THREE.Vector3(0, drop / 2, 0),
        );
      }
    } else if (lamp.facing) {
      const { width, height, depth } = WALL_LIGHT_SIZE;
      const block = add(new THREE.BoxGeometry(width, height, depth), markerMaterials(lamp.colour));
      // Against the wall, facing out from it
      block.position.copy(lamp.facing).multiplyScalar(depth / 2 - MOUNTED_CLEARANCE_METRES);
      block.rotation.y = Math.atan2(lamp.facing.x, lamp.facing.z);
    }
    group.add(marker);
  }
  return group;
};

/** Whether an object is part of a marker, which casts no shadows. */
export const isLightMarker = (object: THREE.Object3D) => {
  for (let parent = object.parent; parent; parent = parent.parent) if (parent.userData.lightMarkers) return true;
  return false;
};

/** Shows the markers glowing, or not, for whether the lights are on. */
export const switchMarkers = (root: THREE.Object3D, on: boolean) =>
  root.traverse((object) => {
    const materials = markerMaterialsOf(object);
    if (materials && object instanceof THREE.Mesh) object.material = on ? materials.on : materials.off;
  });

/** Has the markers glow in the colours their lights are drawn in, cooler than their own by a number of mireds. */
export const colourMarkers = (root: THREE.Object3D, coolerMireds: number) =>
  root.traverse((object) => {
    const target = object.userData.target as SelectionTarget | undefined;
    const on = markerMaterialsOf(object)?.on;
    if (!on || target?.kind !== "light") return;
    const colour = glow(drawnLampColour(target.item.colourTemperature, coolerMireds));
    // One that is highlighted stays so, and gets its new colour afterwards
    const usual = on.userData.colour as THREE.Color | undefined;
    if (!usual || on.color.equals(usual)) on.color.copy(colour);
    on.userData.colour = colour;
  });

/** The materials of a glowing part of a marker that aren't in use: to be lit, or thrown away, as the others are. */
export const unusedMarkerMaterials = (object: THREE.Object3D): THREE.Material[] => {
  const materials = markerMaterialsOf(object);
  if (!materials || !(object instanceof THREE.Mesh)) return [];
  return [materials.on, materials.off].filter((material) => material !== object.material);
};

/** Shows which markers are selected while they glow, by their colour, as surfaces are by their glow. Returns whether the mesh is a glowing part of a marker. */
export const highlightMarker = (mesh: THREE.Mesh, active: boolean, selected: boolean, colour: THREE.Color) => {
  const materials = markerMaterialsOf(mesh);
  if (!materials) return false;
  if (!materials.on.userData.colour) materials.on.userData.colour = materials.on.color.clone();
  materials.on.color.copy(active || selected ? colour : materials.on.userData.colour);
  return true;
};
