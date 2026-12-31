/** A rectangle on the screen, in pixels. */
export type ScreenArea = { left: number; top: number; right: number; bottom: number };

/** The space kept between a window and the edges of the screen, in pixels. */
export const MARGIN = 12;

const overlap = (a: ScreenArea, b: ScreenArea) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * Where to open a window over the plan so that it covers as little as it can of the item it edits: in the corner of the
 * view that hides least of it, or the first, at the top left, when that hides nothing.
 */
export const placeWindow = (
  size: { width: number; height: number },
  view: ScreenArea,
  item?: ScreenArea,
): { x: number; y: number } => {
  // A window too big for the view goes over what is to the left of or above it, rather than off the screen
  const left = Math.max(MARGIN, Math.min(view.left + MARGIN, view.right - MARGIN - size.width));
  const top = Math.max(MARGIN, Math.min(view.top + MARGIN, view.bottom - MARGIN - size.height));
  const right = Math.max(left, view.right - MARGIN - size.width);
  const bottom = Math.max(top, view.bottom - MARGIN - size.height);
  const corners = [
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ];
  if (!item) return corners[0];
  const covered = corners.map(({ x, y }) =>
    overlap({ left: x, top: y, right: x + size.width, bottom: y + size.height }, item),
  );
  return corners[covered.indexOf(Math.min(...covered))];
};
