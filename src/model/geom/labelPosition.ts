import polylabel from "polylabel";

/**
 * Where a room's label goes unless it has been placed: the point inside the room that is furthest from its edges, given
 * its corners in metres.
 */
export const defaultLabelPosition = (corners: { x: number; y: number }[]) => {
  const ring = [...corners, corners[0]].map(({ x, y }) => [x, y] as [number, number]);
  const [x, y] = polylabel([ring], 0.01);
  return { x, y };
};
