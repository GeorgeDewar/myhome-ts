import type { Polygon, Ring } from "polygon-clipping";

const ringArea = (ring: Ring) =>
  Math.abs(
    ring.reduce((sum, [x, y], index) => {
      const [nextX, nextY] = ring[(index + 1) % ring.length];
      return sum + x * nextY - nextX * y;
    }, 0),
  ) / 2;

/**
 * The area of polygons less their holes, in the square of their unit. Points are taken from the first corner, so that
 * a shape far from the origin loses nothing to rounding.
 */
export const polygonsArea = (polygons: readonly Polygon[]) =>
  polygons.reduce((sum, [outer, ...holes]) => {
    const [ox, oy] = outer[0];
    const near = (ring: Ring): Ring => ring.map(([x, y]) => [x - ox, y - oy]);
    return sum + ringArea(near(outer)) - holes.reduce((cut, hole) => cut + ringArea(near(hole)), 0);
  }, 0);

/** The length of polygons' edges, including those of their holes. */
export const polygonsPerimeter = (polygons: readonly Polygon[]) =>
  polygons.flat().reduce(
    (sum, ring) =>
      sum +
      ring.reduce((length, [x, y], index) => {
        const [nextX, nextY] = ring[(index + 1) % ring.length];
        return length + Math.hypot(nextX - x, nextY - y);
      }, 0),
    0,
  );
