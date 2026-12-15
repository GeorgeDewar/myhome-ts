import * as THREE from "three";
import type { JsonGeoreference } from "../../model/json/Document";
import { sunDirection } from "./sun";

// The plan's georeference stands in for one that is missing, near the middle of New Zealand
const FALLBACK_REFERENCE: JsonGeoreference = { latitude: -41.3, longitude: 174.8, bearing: 0 };
// Clear-sky illuminance with the sun overhead, in lux: direct sun, and the sky's diffuse light on a level surface
const SUN_LUX = 100000;
const SKY_LUX = 15000;
// The sky's colour as the background, which isn't exposed like the rest of the view
const NIGHT = new THREE.Color(0x0b1626);
const DAY = new THREE.Color(0xa9cbe8);

/** Light from the sun and the sky at a moment, for a plan's georeference if it has one. */
export const daylightAt = (date: Date, reference: JsonGeoreference = FALLBACK_REFERENCE) => {
  const direction = new THREE.Vector3(...sunDirection(date, reference));
  // The atmosphere dims and reddens the sun near the horizon, and the sky fades through twilight
  const height = direction.y;
  const airMass =
    height > 0 ? 1 / (height + 0.15 * Math.pow(93.885 - Math.asin(height) * (180 / Math.PI), -1.253)) : Infinity;
  const transmission = height > 0 ? Math.pow(0.7, Math.pow(airMass, 0.678)) : 0;
  const redness = 1 - THREE.MathUtils.smoothstep(height, 0, 0.35);
  return {
    /** Towards the sun */
    direction,
    sunLux: SUN_LUX * (transmission / 0.7),
    sunColour: new THREE.Color(1, 1 - 0.35 * redness, 1 - 0.65 * redness),
    skyLux: SKY_LUX * THREE.MathUtils.smoothstep(height, -0.1, 0.3) * (0.15 + 0.85 * Math.min(1, height * 2 + 0.2)),
    background: NIGHT.clone().lerp(DAY, THREE.MathUtils.smoothstep(height, -0.12, 0.2)),
  };
};
