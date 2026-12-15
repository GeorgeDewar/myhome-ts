import { DEFAULT_OPENING_HEIGHT_METRES, liningSides, type Opening } from "../Opening";
import type { LiningSide } from "../json/Document";

/**
 * An axis-aligned box in the wall's own coordinates, in metres: x along the wall from its start, y up from the floor
 * of the level and z across the wall, positive towards face A.
 */
export type WallBox = { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number };

export type LiningPiece = WallBox & { side: LiningSide };

/** A curved piece of lining between two arches, spanning z across the wall. */
export type ArchedLiningPiece = { side: LiningSide; inner: Arch; outer: Arch; zMin: number; zMax: number };

export type LiningBounds = {
  /** Length of the wall; pieces are clipped to it. */
  wallLength: number;
  /** Height available on the level; pieces are clipped to the bottom of the wall and this height. */
  wallHeight: number;
  /** Where the wall starts, below the level's floor for a wall of a room with a lower floor; 0 if not given. */
  wallBottom?: number;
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

/**
 * The curve of a half-circle arch: half an ellipse above its spring line, centred across the opening. It rises half
 * the opening's width, or the opening's full height when that is less, so its top is the top of the opening.
 */
export type Arch = { centre: number; spring: number; radiusX: number; radiusY: number };

/** The arch at the top of an arched opening's clear size, or undefined for a rectangular opening. */
export const openingArch = (opening: Opening): Arch | undefined => {
  if (opening.shape !== "halfCircleArch") return undefined;
  const { left, right, bottom, top } = openingRectangle(opening);
  const radiusX = (right - left) / 2;
  const radiusY = Math.min(radiusX, top - bottom);
  return { centre: (left + right) / 2, spring: top - radiusY, radiusX, radiusY };
};

/** An arch offset outwards by a distance, or inwards for a negative distance. */
export const offsetArch = (arch: Arch, by: number): Arch => ({
  ...arch,
  radiusX: arch.radiusX + by,
  radiusY: arch.radiusY + by,
});

/** Points along an arch from its right end at the spring line, over the top, to its left end. */
export const archPoints = (arch: Arch, segments = 32): [number, number][] =>
  Array.from({ length: segments + 1 }, (_, i) => {
    const angle = (Math.PI * i) / segments;
    return [arch.centre + arch.radiusX * Math.cos(angle), arch.spring + arch.radiusY * Math.sin(angle)];
  });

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
 * entirely, are omitted. In an arched opening the sides stop at the arch's spring line and the head is curved
 * (`archedLiningPieces`).
 */
export const liningPieces = (opening: Opening, bounds: LiningBounds): LiningPiece[] => {
  const inner = openingRectangle(opening);
  const outer = liningOuterRectangle(opening);
  const arch = openingArch(opening);
  const sideTop = arch?.spring ?? inner.top;
  const extents: Record<LiningSide, Pick<WallBox, "xMin" | "xMax" | "yMin" | "yMax">> = {
    head: { xMin: outer.left, xMax: outer.right, yMin: inner.top, yMax: outer.top },
    bottom: { xMin: outer.left, xMax: outer.right, yMin: outer.bottom, yMax: inner.bottom },
    left: { xMin: outer.left, xMax: inner.left, yMin: inner.bottom, yMax: sideTop },
    right: { xMin: inner.right, xMax: outer.right, yMin: inner.bottom, yMax: sideTop },
  };
  return liningSides.flatMap((side) => {
    if (arch && side === "head") return [];
    const { xMin, xMax, yMin, yMax } = extents[side];
    const piece: LiningPiece = {
      side,
      xMin: Math.max(0, xMin),
      xMax: Math.min(bounds.wallLength, xMax),
      yMin: Math.max(bounds.wallBottom ?? 0, yMin),
      yMax: Math.min(bounds.wallHeight, yMax),
      zMin: bounds.revealB - opening.liningProjection(side, "B") / 1000,
      zMax: bounds.revealA + opening.liningProjection(side, "A") / 1000,
    };
    return piece.xMin < piece.xMax && piece.yMin < piece.yMax && piece.zMin < piece.zMax ? [piece] : [];
  });
};

// How far a bare reveal's finish stands into the opening, in metres: just enough to draw it over the wall's edge
export const BARE_REVEAL_FINISH_METRES = 0.0005;

/**
 * Finishes for the sides of an opening that have no lining, where the bare wall forms the reveal and takes the
 * lining's colour: thin pieces across the reveal, just inside the opening's clear size, without projections. As for
 * linings, an arched opening's sides stop at the spring line and its head is curved (`archedLiningPieces`).
 */
export const bareRevealPieces = (opening: Opening, bounds: LiningBounds): LiningPiece[] => {
  const { left, right, bottom, top } = openingRectangle(opening);
  const arch = openingArch(opening);
  const sideTop = arch?.spring ?? top;
  const t = BARE_REVEAL_FINISH_METRES;
  const extents: Record<LiningSide, Pick<WallBox, "xMin" | "xMax" | "yMin" | "yMax">> = {
    head: { xMin: left, xMax: right, yMin: top - t, yMax: top },
    bottom: { xMin: left, xMax: right, yMin: bottom, yMax: bottom + t },
    left: { xMin: left, xMax: left + t, yMin: bottom, yMax: sideTop },
    right: { xMin: right - t, xMax: right, yMin: bottom, yMax: sideTop },
  };
  return (
    liningSides
      // The floor is the bottom of an opening that reaches it, as for a lining
      .filter((side) => opening.liningThickness(side) === 0 && (side !== "bottom" || bottom > (bounds.wallBottom ?? 0)))
      .filter((side) => !(arch && side === "head"))
      .flatMap((side) => {
        const { xMin, xMax, yMin, yMax } = extents[side];
        const piece: LiningPiece = {
          side,
          xMin: Math.max(0, xMin),
          xMax: Math.min(bounds.wallLength, xMax),
          yMin: Math.max(bounds.wallBottom ?? 0, yMin),
          yMax: Math.min(bounds.wallHeight, yMax),
          zMin: bounds.revealB,
          zMax: bounds.revealA,
        };
        return piece.xMin < piece.xMax && piece.yMin < piece.yMax && piece.zMin < piece.zMax ? [piece] : [];
      })
  );
};

/**
 * The curved head of an arched opening: its lining, between the arch and the arch offset by the head's thickness,
 * with the head's projections, or with no head lining, a thin finish just inside the arch across the reveal. Empty
 * for a rectangular opening. The curve is not clipped to the wall.
 */
export const archedLiningPieces = (opening: Opening, bounds: LiningBounds): ArchedLiningPiece[] => {
  const arch = openingArch(opening);
  if (!arch) return [];
  const thickness = opening.liningThickness("head") / 1000;
  const piece: ArchedLiningPiece =
    thickness > 0
      ? {
          side: "head",
          inner: arch,
          outer: offsetArch(arch, thickness),
          zMin: bounds.revealB - opening.liningProjection("head", "B") / 1000,
          zMax: bounds.revealA + opening.liningProjection("head", "A") / 1000,
        }
      : {
          side: "head",
          inner: offsetArch(arch, -BARE_REVEAL_FINISH_METRES),
          outer: arch,
          zMin: bounds.revealB,
          zMax: bounds.revealA,
        };
  return piece.zMin < piece.zMax && piece.inner.radiusX > 0 && piece.inner.radiusY > 0 ? [piece] : [];
};
