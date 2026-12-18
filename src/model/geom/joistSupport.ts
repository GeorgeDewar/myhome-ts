import type { Polygon } from "polygon-clipping";
import type { Level } from "../Level";
import type { Room } from "../Room";
import { floorStructurePieces, type FloorStructurePiece } from "./floorStructures";
import { floatingEnds, joistRuns, supportWalls } from "./joistBearing";

export { JOIST_END_ALLOWANCE } from "./joistBearing";

/**
 * A piece of a joist with an end that nothing carries, in one room: its outline in plan metres, and which of the whole
 * joist's ends float.
 */
export type FloatingJoist = { polygon: Polygon; ends: ("start" | "end")[] };

/**
 * The joists of a level's rooms with an end that reaches more than `JOIST_END_ALLOWANCE` past the last wall under it,
 * by room, after floor structures have extended the ends they can to walls below (`floorStructurePieces`). Joists of
 * neighbouring rooms that meet end to end, in line, of the same size and at the same height, are one joist
 * (`joistRuns`). Walls of the level below carry joists, but not virtual or attic walls; a lowest level's joists sit on
 * foundations that aren't modelled, so none of them float. A joist with nothing under it floats at both ends.
 */
export const floatingJoists = (
  level: Level,
  pieces: readonly FloorStructurePiece[] = floorStructurePieces(level),
): Map<Room, FloatingJoist[]> => {
  const result = new Map<Room, FloatingJoist[]>();
  const supports = supportWalls(level);
  if (!supports) return result;
  for (const run of joistRuns(pieces)) {
    const floats = floatingEnds(run, supports);
    const ends: FloatingJoist["ends"] = [];
    if (floats.start) ends.push("start");
    if (floats.end) ends.push("end");
    // All of the joist, in every room it runs through
    if (ends.length === 0) continue;
    for (const { piece, polygon } of run.spans) {
      result.set(piece.room, [...(result.get(piece.room) ?? []), { polygon, ends }]);
    }
  }
  return result;
};
