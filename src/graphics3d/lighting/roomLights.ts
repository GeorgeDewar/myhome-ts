import * as THREE from "three";
import type { Plan } from "../../model/Plan";
import type { Room } from "../../model/Room";
import { defaultLabelPosition } from "../../model/geom/labelPosition";
import { pointInPolygon, roomPolygon } from "../../model/geom/roomPolygon";
import { levelElevations } from "../planGeometry";
import type { MappedRoom } from "./roomMap";

// Room lights give about this much per square metre of floor, which lights a room to roughly 150 lux
const LUMENS_PER_SQUARE_METRE = 200;

export type RoomLight = MappedRoom & {
  room: Room;
  position: THREE.Vector3;
  /** How far its room reaches from it, in metres */
  radius: number;
};

const polygonArea = (points: { x: number; y: number }[]) =>
  Math.abs(
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0),
  ) / 2;

/**
 * Where a room's light goes: where its label is, or where the label would go unless placed, if it has been placed
 * outside the room. Until lights are part of the plan.
 */
const lightPosition = (room: Room, polygon: { x: number; y: number }[]) => {
  const placed = room.label?.position;
  const point = placed && { x: placed[0] / 1000, y: placed[1] / 1000 };
  return point && pointInPolygon(point, polygon) ? point : defaultLabelPosition(polygon);
};

/** A light for each indoor room with a ceiling, just below its ceiling where its label is. */
export const roomLights = (plan: Plan): RoomLight[] => {
  const lights: RoomLight[] = [];
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    for (const level of building.levels) {
      const levelFloor = elevations.get(level) ?? 0;
      for (const room of level.rooms) {
        // A room's floor can be lower than its level's, as in a garage, and its ceiling is measured from the level's
        const floor = levelFloor - room.floorOffset.metres;
        if (room.makesFacesExterior) continue;
        const polygon = roomPolygon(room);
        if (polygon.length < 3 || polygon.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
        const inside = lightPosition(room, polygon);
        const ceiling = levelFloor + level.drawnRoomCeilingHeight(room).metres;
        lights.push({
          room,
          position: new THREE.Vector3(inside.x, ceiling - 0.15, inside.y),
          lumens: Math.max(400, polygonArea(polygon) * LUMENS_PER_SQUARE_METRE),
          radius: Math.max(...polygon.map(({ x, y }) => Math.hypot(x - inside.x, y - inside.y))),
          polygon,
          floor,
          ceiling,
        });
      }
    }
  }
  return lights;
};
