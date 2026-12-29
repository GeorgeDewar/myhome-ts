import type { Wall, WallFace } from "../Wall";

/**
 * Which way a wall's face looks, in degrees clockwise from true north, when the plan's upward axis is at `planBearing`.
 */
export const faceBearing = (wall: Wall, face: WallFace, planBearing: number) => {
  const dx = wall.to.x.metres - wall.from.x.metres;
  const dy = wall.to.y.metres - wall.from.y.metres;
  const sign = face === "A" ? 1 : -1;
  // The face's outward direction, with y down the plan, as an angle clockwise from up the plan
  const angle = (Math.atan2(-sign * dy, -sign * dx) * 180) / Math.PI;
  return (((angle + planBearing) % 360) + 360) % 360;
};

const compassPoints = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** The nearest of the eight compass points to a bearing. */
export const compassPoint = (bearing: number) => compassPoints[Math.round(bearing / 45) % 8];
