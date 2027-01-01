import type { Opening } from "../Opening";
import type { Wall } from "../Wall";
import { Distance } from "./Distance";
import { leastOpeningWidth, resizeOpening } from "./openingFit";
import { wallLengthMillimetres } from "./openingPlacement";

/** Where an opening's middle goes along its wall and how wide it becomes, in millimetres. */
export type OpeningMove = { distanceAlongWall: number; width: number };
/** A stretch along a wall, in millimetres from its start. */
export type Span = { from: number; to: number };

// Closer than this, in millimetres, counts as touching
const TOUCHING_MM = 1;

export const openingSpan = (opening: Opening): Span => {
  const [centre, half] = [opening.distanceAlongWall.toJson(), opening.width.toJson() / 2];
  return { from: centre - half, to: centre + half };
};

/**
 * The stretch of its wall that an opening can be in: up to the openings either side of it, or the wall's ends. One that
 * overlaps another, such as a window above a door, isn't limited by it, and one past its wall's end can stay there.
 */
export const openingRange = (wall: Wall, opening: Opening): Span => {
  const own = openingSpan(opening);
  const others = wall.openings.filter((other) => other !== opening).map(openingSpan);
  const before = others.filter(({ to }) => to <= own.from + TOUCHING_MM).map(({ to }) => to);
  const after = others.filter(({ from }) => from >= own.to - TOUCHING_MM).map(({ from }) => from);
  return {
    from: Math.min(own.from, Math.max(0, ...before)),
    to: Math.max(own.to, Math.min(wallLengthMillimetres(wall), ...after)),
  };
};

/** The stretches of a wall taken up by the framing of the walls that meet or cross it. Virtual walls take up none. */
export const meetingWallSpans = (wall: Wall): Span[] => {
  const ends = (item: Wall) => {
    const [x, y] = [item.from.x.metres * 1000, item.from.y.metres * 1000];
    const [dx, dy] = [item.to.x.metres * 1000 - x, item.to.y.metres * 1000 - y];
    const length = Math.hypot(dx, dy);
    return { x, y, length, along: { x: dx / length, y: dy / length } };
  };
  const own = ends(wall);
  return (wall.level?.walls ?? []).flatMap((other) => {
    if (other === wall || other.virtual) return [];
    const line = ends(other);
    const slope = own.along.x * line.along.y - own.along.y * line.along.x;
    // Nearly in line with this wall
    if (Math.abs(slope) < 0.1) return [];
    const [dx, dy] = [line.x - own.x, line.y - own.y];
    const at = (dx * line.along.y - dy * line.along.x) / slope;
    const onOther = (dx * own.along.y - dy * own.along.x) / slope;
    const [ownHalf, half] = [wall.width.toJson() / 2, other.width.toJson() / 2];
    if (at < -half || at > own.length + half || onOther < -ownHalf || onOther > line.length + ownHalf) return [];
    return [{ from: at - half / Math.abs(slope), to: at + half / Math.abs(slope) }];
  });
};

/** Why an opening can't be moved or resized like this, or undefined if it can. */
export const openingMoveError = (wall: Wall, opening: Opening, { distanceAlongWall, width }: OpeningMove) => {
  const range = openingRange(wall, opening);
  if (distanceAlongWall - width / 2 < range.from - 0.5 || distanceAlongWall + width / 2 > range.to + 0.5) {
    return "There isn't room for the opening there.";
  }
  if (width < Math.min(opening.width.toJson(), leastOpeningWidth(opening))) {
    return "The opening would be too narrow for what is in it.";
  }
  return undefined;
};

/** Moves an opening, fitting its items to its new width, and returns a function that undoes it. */
export const applyOpeningMove = (opening: Opening, { distanceAlongWall, width }: OpeningMove) => {
  const previous = opening.distanceAlongWall;
  const restoreWidth = width === opening.width.toJson() ? undefined : resizeOpening(opening, width);
  opening.distanceAlongWall = Distance.fromJson(distanceAlongWall);
  return () => {
    restoreWidth?.();
    opening.distanceAlongWall = previous;
  };
};
