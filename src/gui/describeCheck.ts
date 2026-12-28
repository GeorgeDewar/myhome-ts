import type { SuggestedSpan } from "../model/geom/measurementProgress";

/** Where a suggested check is taken. */
export const describeCheck = ({ check, room }: SuggestedSpan) => {
  const place = check?.place;
  if (place?.kind === "step") return "Outside, along the step in the wall";
  if (place?.kind === "doorways") return `Through ${place.count === 1 ? "a doorway" : `${place.count} doorways`}`;
  return room ? `Across ${room.name}` : "Across the room";
};
