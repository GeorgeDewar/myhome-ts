import * as THREE from "three";
import type { FixedLight } from "../../model/Light";
import type { Plan } from "../../model/Plan";
import type { Room } from "../../model/Room";
import { defaultLabelPosition } from "../../model/geom/labelPosition";
import { pointInPolygon, roomPolygon } from "../../model/geom/roomPolygon";
import { indoorSoffitHeights, SOFFIT_THICKNESS_METRES } from "../../model/geom/roofFinishes";
import { roofGeometry } from "../../model/geom/roofGeometry";
import { levelElevations } from "../planGeometry";
import { colourOfTemperature, drawnLampTemperature } from "./colourTemperature";
import type { MappedRoom } from "./roomMap";

/**
 * The rooms and the lights of a plan, for lighting: each indoor room with a ceiling, and each light in the plan, with a
 * light standing in for those of a room that has none of its own, unless its defaults turn that off.
 */

// A room with no lights of its own is lit as if it had one giving about this much per square metre of floor, which
// lights a room to roughly 150 lux
const DEFAULT_LUMENS_PER_SQUARE_METRE = 200;
// That light's colour, warmer than daylight, and how far below the ceiling it is, in metres
const DEFAULT_COLOUR = new THREE.Color(0xffe2b8);
const DEFAULT_BELOW_CEILING_METRES = 0.15;
// How far a light on a ceiling or wall shines from in front of it, in metres, so that what it is on doesn't shade it
export const MOUNTED_CLEARANCE_METRES = 0.02;
// How far a light reaches without shadows when it is in no room, in metres
const ROOMLESS_RADIUS_METRES = 3;

/** An indoor room with a ceiling, for lighting. Its lumens are those of its lights. */
export type LitRoom = MappedRoom & { room: Room };

/** A light, as it shines. */
export type Lamp = {
  position: THREE.Vector3;
  lumens: number;
  /** In linear sRGB, with a luminance of 1, except for a room's default light, which is as it has always been. */
  colour: THREE.Color;
  /** The colour of its light once it has bounced, if not its own: white for a room's default light, as it has been. */
  bounceColour?: THREE.Color;
  /** The way it faces, when it lights only the half of everything in front of it, as on a ceiling or wall. */
  facing?: THREE.Vector3;
  /** The room it is in, by its index in the rooms, or -1. */
  room: number;
  /** How far its room reaches from it, in metres. */
  radius: number;
  /** The light in the plan it is, if not a room's default light. */
  light?: FixedLight;
};

const polygonArea = (points: { x: number; y: number }[]) =>
  Math.abs(
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0),
  ) / 2;

/** Where a room's default light goes: where its label is, or where the label would go if it is placed outside. */
const defaultLightPosition = (room: Room, polygon: { x: number; y: number }[]) => {
  const placed = room.label?.position;
  const point = placed && { x: placed[0] / 1000, y: placed[1] / 1000 };
  return point && pointInPolygon(point, polygon) ? point : defaultLabelPosition(polygon);
};

const radiusFrom = (point: { x: number; y: number }, polygon: { x: number; y: number }[] | undefined) =>
  polygon ? Math.max(...polygon.map(({ x, y }) => Math.hypot(x - point.x, y - point.y))) : ROOMLESS_RADIUS_METRES;

/** Each indoor room with a ceiling, with the lumens of its lights, and its lights. */
export const planLights = (plan: Plan): { rooms: LitRoom[]; lamps: Lamp[] } => {
  const rooms: LitRoom[] = [];
  const lamps: Lamp[] = [];
  const roomIndex = new Map<Room, number>();
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    // A room with an eaves soffit carried across it reaches up to the soffit, which may be above its ceiling height
    const soffits = indoorSoffitHeights(building.roofs.map(roofGeometry).filter((geometry) => geometry !== undefined));
    for (const level of building.levels) {
      const levelFloor = elevations.get(level) ?? 0;
      for (const room of level.rooms) {
        if (room.makesFacesExterior) continue;
        const polygon = roomPolygon(room);
        if (polygon.length < 3 || polygon.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
        // A room's floor can be lower than its level's, as in a garage, and its ceiling is measured from the level's
        roomIndex.set(room, rooms.length);
        rooms.push({
          room,
          polygon,
          floor: levelFloor - room.floorOffset.metres,
          ceiling:
            levelFloor +
            Math.max(level.drawnRoomCeilingHeight(room).metres, (soffits.get(room) ?? 0) + SOFFIT_THICKNESS_METRES),
          lumens: 0,
        });
      }
      const add = (light: FixedLight, position: THREE.Vector3, facing?: THREE.Vector3) => {
        const room = light.room ? (roomIndex.get(light.room) ?? -1) : -1;
        lamps.push({
          position,
          lumens: light.lumens,
          colour: colourOfTemperature(drawnLampTemperature(light.colourTemperature)),
          ...(facing ? { facing } : {}),
          room,
          radius: radiusFrom({ x: position.x, y: position.z }, rooms[room]?.polygon),
          light,
        });
      };
      for (const light of level.ceilingLights) {
        const room = light.room;
        const ceiling = levelFloor + (room ? level.drawnRoomCeilingHeight(room) : level.drawnCeilingHeight).metres;
        const pendant = light.mount === "pendant";
        const below = pendant ? light.drop.metres : MOUNTED_CLEARANCE_METRES;
        add(
          light,
          new THREE.Vector3(light.position.x.metres, ceiling - below, light.position.y.metres),
          pendant ? undefined : new THREE.Vector3(0, -1, 0),
        );
      }
      for (const wall of level.walls) {
        const dx = wall.to.x.metres - wall.from.x.metres;
        const dy = wall.to.y.metres - wall.from.y.metres;
        const length = Math.hypot(dx, dy);
        for (const light of wall.lights) {
          const along = light.distanceAlongWall.metres;
          // Face A is on the side of the wall's normal
          const sign = light.face === "A" ? 1 : -1;
          const normal = { x: (-sign * dy) / length, y: (sign * dx) / length };
          const out = wall.finishedOffset(light.face, along) + MOUNTED_CLEARANCE_METRES;
          add(
            light,
            new THREE.Vector3(
              wall.from.x.metres + (dx * along) / length + normal.x * out,
              levelFloor + light.distanceFromFloor.metres,
              wall.from.y.metres + (dy * along) / length + normal.y * out,
            ),
            new THREE.Vector3(normal.x, 0, normal.y),
          );
        }
      }
    }
  }
  for (const lamp of lamps) if (lamp.room >= 0) rooms[lamp.room].lumens += lamp.lumens;
  rooms.forEach((lit, index) => {
    if (lit.lumens > 0 || !lit.room.defaultLighting) return;
    const inside = defaultLightPosition(lit.room, lit.polygon);
    const lumens = Math.max(400, polygonArea(lit.polygon) * DEFAULT_LUMENS_PER_SQUARE_METRE);
    lit.lumens = lumens;
    lamps.push({
      position: new THREE.Vector3(inside.x, lit.ceiling - DEFAULT_BELOW_CEILING_METRES, inside.y),
      lumens,
      colour: DEFAULT_COLOUR.clone(),
      bounceColour: new THREE.Color(1, 1, 1),
      room: index,
      radius: radiusFrom(inside, lit.polygon),
    });
  });
  return { rooms, lamps };
};
