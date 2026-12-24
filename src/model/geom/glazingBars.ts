import type { DoorFrameField, Opening, SlidingDoor, StandardDoor, Window } from "../Opening";
import { windowTypes } from "../windowTypes";

type Size = { width: number; height: number };
type Rectangle = { x: number; y: number; width: number; height: number };

/** A glazing bar seen face on, in millimetres from the top-left corner of its window. */
export type GlazingBarRectangle = Rectangle & { orientation: "vertical" | "horizontal" };

/** A bevel on one face of a glazing bar, in millimetres. */
export type GlazingBarBevel = { width: number; depth: number };

/** Centres of the bars that divide a length into equal lites, with bars of the given width between them. */
export const barCentres = (length: number, lites: number, barWidth: number) =>
  Array.from(
    { length: Math.max(0, lites - 1) },
    (_, index) => ((index + 1) * (length + barWidth)) / lites - barWidth / 2,
  );

// The space inside a frame whose sides have the given widths, kept within the frame's size
const insideFrame = (size: Size, width: (side: DoorFrameField) => number): Rectangle => {
  const left = Math.min(size.width, width("widthLeft"));
  const right = Math.max(left, size.width - width("widthRight"));
  const top = Math.min(size.height, width("widthTop"));
  const bottom = Math.max(top, size.height - width("widthBottom"));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** The glass of a window of the given size, inside its sash if it has one, in millimetres from its top-left corner. */
export const windowGlassRectangle = (opening: Opening, window: Window, size: Size): Rectangle =>
  windowTypes[window.windowType].sashRequired
    ? insideFrame(size, (side) => opening.sashDimension(window, side))
    : { x: 0, y: 0, ...size };

/**
 * The glass of a glazed door leaf of the given size, inside its stiles and rails, in millimetres from its top-left
 * corner as seen from face A.
 */
export const doorGlassRectangle = (opening: Opening, door: StandardDoor | SlidingDoor, size: Size): Rectangle =>
  insideFrame(size, (side) => opening.doorFrameWidth(door, side));

/**
 * The glazing bars dividing a window's glass into equal lites. Vertical bars run the full height of the glass and
 * horizontal bars its full width, crossing where they meet. Bars are kept within the glass.
 */
export const glazingBarRectangles = (opening: Opening, window: Window, size: Size): GlazingBarRectangle[] =>
  liteBarRectangles(
    windowGlassRectangle(opening, window, size),
    window.liteColumns,
    window.liteRows,
    opening.glazingBarDimension(window, "barWidth"),
  );

/** The middle rail of a glazed door leaf of the given size, if it has one, kept within the glass it divides. */
export const doorMidRailRectangle = (
  opening: Opening,
  door: StandardDoor | SlidingDoor,
  size: Size,
): Rectangle | undefined => {
  if (!door.midRail) return undefined;
  const glass = doorGlassRectangle(opening, door, size);
  const underside = size.height - door.midRail.height.toJson();
  const top = Math.max(glass.y, underside - opening.doorMidRailWidth(door));
  const bottom = Math.min(glass.y + glass.height, underside);
  return glass.width > 0 && bottom > top ? { ...glass, y: top, height: bottom - top } : undefined;
};

/**
 * The glazing bars of a glazed door leaf of the given size, as for a window's. The glass above and below a middle
 * rail is divided separately, each into the door's lites.
 */
export const doorGlazingBarRectangles = (
  opening: Opening,
  door: StandardDoor | SlidingDoor,
  size: Size,
): GlazingBarRectangle[] => {
  const glass = doorGlassRectangle(opening, door, size);
  const rail = doorMidRailRectangle(opening, door, size);
  const railBottom = rail && rail.y + rail.height;
  const panes =
    rail && railBottom !== undefined
      ? [
          { ...glass, height: rail.y - glass.y },
          { ...glass, y: railBottom, height: glass.y + glass.height - railBottom },
        ]
      : [glass];
  const barWidth = opening.doorGlazingBarDimension(door, "barWidth");
  return panes.flatMap((pane) => liteBarRectangles(pane, door.liteColumns, door.liteRows, barWidth));
};

/** The bars of the given width that divide glass into equal lites, as for a window's. */
export const liteBarRectangles = (
  glass: Rectangle,
  columns: number,
  rows: number,
  barWidth: number,
): GlazingBarRectangle[] => {
  if (glass.width <= 0 || glass.height <= 0) return [];
  const span = (centre: number, length: number) => {
    const start = Math.max(0, centre - barWidth / 2);
    return { start, size: Math.min(length, centre + barWidth / 2) - start };
  };
  return [
    ...barCentres(glass.width, columns, barWidth).map((centre): GlazingBarRectangle => {
      const { start, size } = span(centre, glass.width);
      return { orientation: "vertical", x: glass.x + start, y: glass.y, width: size, height: glass.height };
    }),
    ...barCentres(glass.height, rows, barWidth).map((centre): GlazingBarRectangle => {
      const { start, size } = span(centre, glass.height);
      return { orientation: "horizontal", x: glass.x, y: glass.y + start, width: glass.width, height: size };
    }),
  ].filter((bar) => bar.width > 0 && bar.height > 0);
};

/**
 * The cross-section of a glazing bar or sash member, as [across, depth] points in millimetres anticlockwise around
 * its centre, with the exterior face towards positive depth. A bevel is cut along both edges of a face, or for a
 * sash member only along its inner edge, at positive across; it is square if either of its dimensions is zero.
 * Bevels too big for the member are scaled down, keeping their angle.
 */
const bevelledProfile = (
  width: number,
  depth: number,
  interior: GlazingBarBevel,
  exterior: GlazingBarBevel,
  bothEdges: boolean,
): [number, number][] => {
  const available = bothEdges ? width / 2 : width;
  const fitAcross = (bevel: GlazingBarBevel) => {
    if (bevel.width <= 0 || bevel.depth <= 0) return { width: 0, depth: 0 };
    const scale = Math.min(1, available / bevel.width);
    return { width: bevel.width * scale, depth: bevel.depth * scale };
  };
  const inner = fitAcross(interior);
  const outer = fitAcross(exterior);
  const depthScale = Math.min(1, depth / (inner.depth + outer.depth || 1));
  const [iw, id, ow, od] = [inner.width, inner.depth, outer.width, outer.depth].map((value) => value * depthScale);
  const [w, d] = [width / 2, depth / 2];
  const points: [number, number][] = [
    [bothEdges ? -w + iw : -w, -d],
    [w - iw, -d],
    [w, -d + id],
    [w, d - od],
    [w - ow, d],
    [bothEdges ? -w + ow : -w, d],
    [-w, bothEdges ? d - od : d],
    [-w, bothEdges ? -d + id : -d],
  ];
  const same = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  return points.filter((point, index) => !same(point, points[(index + 1) % points.length]));
};

/** The cross-section of a glazing bar, bevelled along both edges; see {@link bevelledProfile}. */
export const glazingBarProfile = (width: number, depth: number, interior: GlazingBarBevel, exterior: GlazingBarBevel) =>
  bevelledProfile(width, depth, interior, exterior, true);

/**
 * The cross-section of one side of a sash, bevelled only along its inner edge next to the glass, which is at
 * positive across; see {@link bevelledProfile}.
 */
export const sashMemberProfile = (width: number, depth: number, interior: GlazingBarBevel, exterior: GlazingBarBevel) =>
  bevelledProfile(width, depth, interior, exterior, false);
