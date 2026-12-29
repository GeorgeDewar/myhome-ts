import { difference, intersection, type Polygon } from "polygon-clipping";
import type { Opening, SlidingDoor, StandardDoor, Window } from "../Opening";
import {
  doorGlassRectangle,
  doorGlazingBarRectangles,
  doorMidRailRectangle,
  glazingBarRectangles,
  windowGlassRectangle,
} from "./glazingBars";
import { itemRectangle } from "./openingArrangement";
import { openingRectangle } from "./openingLining";
import { polygonsArea } from "./polygonArea";

type Rectangle = { x: number; y: number; width: number; height: number };

const rectangle = ({ x, y, width, height }: Rectangle): Polygon => [
  [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
    [x, y],
  ],
];

/**
 * The area of the glass that shows in a window or door, in square metres: inside its sash, or its stiles and rails, less
 * its glazing bars. A solid door has none. `head` cuts the glass to what is under it, as in a glazed wall's frame: points
 * [along the wall, height above the level's floor] in metres.
 */
export const glassArea = (
  opening: Opening,
  item: Window | StandardDoor | SlidingDoor,
  head?: readonly (readonly [number, number])[],
): number => {
  if (item.type !== "Window" && !opening.doorGlazed(item)) return 0;
  const size = itemRectangle(opening, item);
  const glass =
    item.type === "Window" ? windowGlassRectangle(opening, item, size) : doorGlassRectangle(opening, item, size);
  if (glass.width <= 0 || glass.height <= 0) return 0;
  const rail = item.type === "Window" ? undefined : doorMidRailRectangle(opening, item, size);
  const bars =
    item.type === "Window"
      ? glazingBarRectangles(opening, item, size)
      : [...doorGlazingBarRectangles(opening, item, size), ...(rail ? [rail] : [])];
  let shown = [rectangle(glass)];
  if (head && head.length > 1) {
    // In the item's millimetres, from its top-left corner as seen from face A, where the wall's start is on the left
    const { left, top } = openingRectangle(opening);
    const points = head.map(([along, height]): [number, number] => [
      (along - left) * 1000 - size.x,
      (top - height) * 1000 - size.y,
    ]);
    const below = size.height + 1;
    const under: Polygon = [[...points, [points.at(-1)![0], below], [points[0][0], below], points[0]]];
    shown = intersection(shown, under);
  }
  if (shown.length > 0 && bars.length > 0) shown = difference(shown, ...bars.map(rectangle));
  return polygonsArea(shown) / 1e6;
};
