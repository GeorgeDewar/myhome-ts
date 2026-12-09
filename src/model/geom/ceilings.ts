import type { Polygon } from "polygon-clipping";
import { resolveDefault } from "../defaults";
import type { JsonColourRef } from "../json/Document";
import type { Level } from "../Level";
import type { Room } from "../Room";
import { framingOutline, roomInterior } from "./wallLinings";

/**
 * A room's ceiling lining: its outline inside the wall framing, in plan metres, and how high its underside is above the
 * level's structural floor surface, in metres.
 */
export type CeilingPiece = {
  room: Room;
  polygons: Polygon[];
  bottom: number;
  thickness: number;
  /** The ceiling's paint, or where it isn't painted, the bare lining's colour. */
  colour: JsonColourRef;
};

/** The ceiling linings of a level's indoor rooms, at each room's ceiling height as drawn. */
export const ceilingPieces = (level: Level): CeilingPiece[] => {
  const framing = framingOutline(level.walls);
  const pieces: CeilingPiece[] = [];
  for (const room of level.rooms) {
    if (room.outdoor) continue;
    const lining = room.ceilingLining;
    if (!lining) continue;
    const polygons = roomInterior(room, framing);
    if (polygons.length === 0) continue;
    const paint = resolveDefault(room.defaultsScopes(), "ceiling", "colour");
    pieces.push({
      room,
      polygons,
      bottom: level.drawnRoomCeilingHeight(room).metres,
      thickness: lining.thickness.metres,
      colour: paint ?? lining.colour,
    });
  }
  return pieces;
};
