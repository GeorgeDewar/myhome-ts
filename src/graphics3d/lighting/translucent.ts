import type * as THREE from "three";

// How much of the daylight on a translucent sheet, such as polycarbonate roofing, it passes on, lit from behind
export const TRANSLUCENT_TRANSMITTANCE = 0.5;

/**
 * Marks a material as a translucent sheet, such as polycarbonate roofing, with its colour: unlit, it is drawn as bright
 * as the daylight it lets through, which a lit surface, lit from the side it is seen from, wouldn't be.
 */
export const markTranslucent = (material: THREE.MeshBasicMaterial, colour: number) => {
  material.userData.translucent = colour;
};
