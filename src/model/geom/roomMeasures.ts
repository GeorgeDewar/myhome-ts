import { difference, type Polygon } from "polygon-clipping";
import type { Level } from "../Level";
import type { Room } from "../Room";
import { polygonsArea } from "./polygonArea";
import { roofGeometry } from "./roofGeometry";
import { polygonsOverlap, roomPolygon } from "./roomPolygon";
import { framingOutline, MIN_AREA, roomInterior, wallLiningPieces } from "./wallLinings";

/**
 * The floor of each of a level's rooms, in plan metres: the room's outline inside the framing and linings of its walls,
 * or to the middle of a virtual wall, where nothing is built. Cladding on a verandah's walls isn't taken off.
 */
export const finishedFloors = (level: Level): Map<Room, Polygon[]> => {
  const framing = framingOutline(level.walls);
  const linings = wallLiningPieces(level);
  return new Map(
    level.rooms.map((room) => {
      const inside = roomInterior(room, framing);
      const cuts = linings.filter((piece) => piece.room === room).map((piece) => piece.polygon);
      const floor = inside.length > 0 && cuts.length > 0 ? difference(inside, ...cuts) : inside;
      return [room, floor.filter((polygon) => polygonsArea([polygon]) > MIN_AREA)];
    }),
  );
};

/**
 * How high a room's ceiling is above its own floor, in millimetres, as drawn. Undefined for one with no ceiling: an
 * outdoor room or attic space, or a room without a ceiling lining that is open to the roof over it.
 */
export const floorToCeiling = (room: Room): number | undefined => {
  const level = room.level;
  if (!level || room.makesFacesExterior) return undefined;
  if (!room.ceilingLining) {
    const outline = roomPolygon(room);
    const underRoof = level.building?.roofs.some((roof) => {
      const geometry = roof.level === level ? roofGeometry(roof) : undefined;
      return geometry !== undefined && polygonsOverlap(outline, geometry.outline);
    });
    if (underRoof) return undefined;
  }
  return level.drawnRoomCeilingHeight(room).plus(room.floorOffset).toJson();
};
