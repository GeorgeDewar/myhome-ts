import * as THREE from "three";
import type { Plan } from "../../model/Plan";
import type { Room } from "../../model/Room";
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

const polygonCentroid = (points: { x: number; y: number }[]) => {
  let area = 0;
  let x = 0;
  let y = 0;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    const cross = point.x * next.y - next.x * point.y;
    area += cross;
    x += (point.x + next.x) * cross;
    y += (point.y + next.y) * cross;
  });
  area /= 2;
  return area === 0
    ? { area: 0, x: points[0].x, y: points[0].y }
    : { area: Math.abs(area), x: x / (6 * area), y: y / (6 * area) };
};

const distanceToEdges = (point: { x: number; y: number }, polygon: { x: number; y: number }[]) =>
  Math.min(
    ...polygon.map((from, index) => {
      const to = polygon[(index + 1) % polygon.length];
      const along = { x: to.x - from.x, y: to.y - from.y };
      const squared = along.x ** 2 + along.y ** 2;
      const share = squared && ((point.x - from.x) * along.x + (point.y - from.y) * along.y) / squared;
      const nearest = Math.min(1, Math.max(0, share));
      return Math.hypot(point.x - from.x - along.x * nearest, point.y - from.y - along.y * nearest);
    }),
  );

// A light nearer than this to the middle of a wall might be in the wall, or light the room poorly
const LIGHT_CLEARANCE_METRES = 0.4;

/** Where a room's light goes: its centre, or where there is most space if that is outside it or near a wall. */
export const lightPosition = (polygon: { x: number; y: number }[], centre: { x: number; y: number }) => {
  const space = (point: { x: number; y: number }) =>
    pointInPolygon(point, polygon) ? distanceToEdges(point, polygon) : -1;
  let best = { point: centre, space: space(centre) };
  if (best.space >= LIGHT_CLEARANCE_METRES) return centre;
  const xs = polygon.map(({ x }) => x);
  const ys = polygon.map(({ y }) => y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const steps = 24;
  for (let i = 1; i < steps; i++)
    for (let j = 1; j < steps; j++) {
      const point = { x: left + ((right - left) * i) / steps, y: top + ((bottom - top) * j) / steps };
      const around = space(point);
      if (around > best.space) best = { point, space: around };
    }
  return best.point;
};

/** A light for each indoor room with a ceiling, just below the middle of its ceiling. */
export const roomLights = (plan: Plan): RoomLight[] => {
  const lights: RoomLight[] = [];
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    for (const level of building.levels) {
      const floor = elevations.get(level) ?? 0;
      for (const room of level.rooms) {
        if (room.makesFacesExterior) continue;
        const polygon = roomPolygon(room);
        if (polygon.length < 3 || polygon.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
        const centre = polygonCentroid(polygon);
        const inside = lightPosition(polygon, centre);
        const ceiling = floor + level.drawnRoomCeilingHeight(room).metres;
        lights.push({
          room,
          position: new THREE.Vector3(inside.x, ceiling - 0.15, inside.y),
          lumens: Math.max(400, centre.area * LUMENS_PER_SQUARE_METRE),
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
