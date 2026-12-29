import type { SuggestedSpan } from "../model/geom/measurementProgress";

/** Where a suggested check is taken. */
export const describeCheck = ({ check, room }: SuggestedSpan) => {
  const place = check?.place;
  if (place?.kind === "step") return "Outside, at the step in the wall";
  if (place?.kind === "doorways") return `Through ${place.count === 1 ? "a doorway" : `${place.count} doorways`}`;
  return room ? `Across ${room.name}` : "Across the room";
};

/** What a suggested check would do for how accurate the walls are. */
export const describeGain = ({ across, before, after }: NonNullable<SuggestedSpan["check"]>) => {
  const [now, then] = [before, after].map((error) => Math.max(1, Math.round(error)));
  // Rounding can make a difference too small to matter look like a whole millimetre
  return then < now && before - after >= 0.5
    ? `${across ? "Left to right" : "Top to bottom"} ±${now} → ±${then} mm`
    : "Makes some walls more accurate";
};
