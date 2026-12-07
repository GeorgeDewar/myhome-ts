import { DEFAULT_OPENING_HEIGHT_METRES, liningSides, type Opening } from "../Opening";
import type { LiningSide } from "../json/Document";

/**
 * An axis-aligned box in the wall's own coordinates, in metres: x along the wall from its start, y up from the floor
 * of the level and z across the wall, positive towards face A.
 */
export type WallBox = { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number };

export type LiningPiece = WallBox & { side: LiningSide };

export type LiningBounds = {
  /** Length of the wall; pieces are clipped to it. */
  wallLength: number;
  /** Height available on the level; pieces are clipped to the floor and this height. */
  wallHeight: number;
  /**
   * The z coordinates where the reveal meets each face, before projection: the finished faces, including any wall
   * lining. They could later be limited by the position of a frame within the wall.
   */
  revealA: number;
  revealB: number;
};

/** The opening's clear size in wall coordinates, before clipping. */
export const openingRectangle = (opening: Opening) => {
  const bottom = opening.distanceFromFloor?.metres ?? 0;
  return {
    left: opening.distanceAlongWall.metres - opening.width.metres / 2,
    right: opening.distanceAlongWall.metres + opening.width.metres / 2,
    bottom,
    top: bottom + (opening.height?.metres ?? DEFAULT_OPENING_HEIGHT_METRES),
  };
};

/** The opening plus its lining, which is the size of the hole needed in the wall, before clipping. */
export const liningOuterRectangle = (opening: Opening) => {
  const { left, right, bottom, top } = openingRectangle(opening);
  const thickness = (side: LiningSide) => opening.liningThickness(side) / 1000;
  return {
    left: left - thickness("left"),
    right: right + thickness("right"),
    bottom: bottom - thickness("bottom"),
    top: top + thickness("head"),
  };
};

/**
 * The pieces of lining around an opening. The lining sits outside the opening's clear size. The head and bottom
 * span the full outer width and the sides fit between them. Sides with no thickness, and pieces clipped away
 * entirely, are omitted. Shapes other than rectangles are treated as their bounding rectangle.
 */
export const liningPieces = (opening: Opening, bounds: LiningBounds): LiningPiece[] => {
  const inner = openingRectangle(opening);
  const outer = liningOuterRectangle(opening);
  const extents: Record<LiningSide, Pick<WallBox, "xMin" | "xMax" | "yMin" | "yMax">> = {
    head: { xMin: outer.left, xMax: outer.right, yMin: inner.top, yMax: outer.top },
    bottom: { xMin: outer.left, xMax: outer.right, yMin: outer.bottom, yMax: inner.bottom },
    left: { xMin: outer.left, xMax: inner.left, yMin: inner.bottom, yMax: inner.top },
    right: { xMin: inner.right, xMax: outer.right, yMin: inner.bottom, yMax: inner.top },
  };
  return liningSides.flatMap((side) => {
    const { xMin, xMax, yMin, yMax } = extents[side];
    const piece: LiningPiece = {
      side,
      xMin: Math.max(0, xMin),
      xMax: Math.min(bounds.wallLength, xMax),
      yMin: Math.max(0, yMin),
      yMax: Math.min(bounds.wallHeight, yMax),
      zMin: bounds.revealB - opening.liningProjection(side, "B") / 1000,
      zMax: bounds.revealA + opening.liningProjection(side, "A") / 1000,
    };
    return piece.xMin < piece.xMax && piece.yMin < piece.yMax && piece.zMin < piece.zMax ? [piece] : [];
  });
};
