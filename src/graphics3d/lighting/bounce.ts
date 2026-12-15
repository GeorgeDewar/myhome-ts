import * as THREE from "three";
import { MAX_ROOMS, roomContaining, type MappedRoom } from "./roomMap";

/**
 * Light that has bounced around a room, estimated for each room as a whole, and then spread through openings into the
 * rooms next to it (see `bounceSpread.ts`), and the light of room lights.
 *
 * Daylight comes in through a room's glass and room lights add their own. Surfaces reflect about half of what reaches
 * them, again and again, so the light that is reflected at least once spreads fairly evenly over the room: about the
 * light that comes in, times the reflectance of what it first falls on, over one minus the room's reflectance, over
 * the area of the room's surfaces (the split-flux method of lighting design). It lights each surface from all
 * directions, without shadows.
 */

/** A pane of glass between a room and outside. Its normal points outwards. */
export type Pane = {
  room: number;
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  area: number;
  samples: THREE.Vector3[];
};

// The fraction of light that room surfaces reflect, the floor, the ground outside, and that gets through glass and its
// dirt
const ROOM_REFLECTANCE = 0.5;
// Daylight mostly falls on the floor first, which is often darker than the walls and ceiling
const FLOOR_REFLECTANCE = 0.3;
const GROUND_REFLECTANCE = 0.2;
const GLASS_TRANSMISSION = 0.8;

const roomArea = ({ polygon, floor, ceiling }: MappedRoom) => {
  let area = 0;
  let perimeter = 0;
  polygon.forEach((point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    area += point.x * next.y - next.x * point.y;
    perimeter += Math.hypot(next.x - point.x, next.y - point.y);
  });
  // Floor, ceiling and walls
  return Math.abs(area) + perimeter * (ceiling - floor);
};

/** The panes of glass between a room and outside, from the glass in the plan's geometry. */
export const findPanes = (geometry: THREE.Object3D, rooms: MappedRoom[]): Pane[] => {
  geometry.updateMatrixWorld(true);
  const panes: Pane[] = [];
  geometry.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material) || !object.material.userData.glass) return;
    const mesh = object as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    const scale = new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld);
    size.multiply(scale);
    // The glass is thinnest across its pane
    const axis = size.x <= size.y && size.x <= size.z ? 0 : size.y <= size.z ? 1 : 2;
    const local = new THREE.Vector3().setComponent(axis, 1);
    const normal = local.transformDirection(mesh.matrixWorld);
    const [u, v] = [0, 1, 2].filter((index) => index !== axis);
    const area = size.getComponent(u) * size.getComponent(v);
    const centre = box.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
    const front = roomContaining(rooms, centre.clone().addScaledVector(normal, 0.3));
    const back = roomContaining(rooms, centre.clone().addScaledVector(normal, -0.3));
    // Glass between two rooms, or outside both, passes no daylight in
    if (front < 0 === back < 0) return;
    // Points over the pane, for how much of it the sun reaches
    const samples = [
      [0.5, 0.5],
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
      [0.8, 0.8],
    ].map(([a, b]) => {
      const point = box.getCenter(new THREE.Vector3());
      point.setComponent(u, box.min.getComponent(u) + (box.max.getComponent(u) - box.min.getComponent(u)) * a);
      point.setComponent(v, box.min.getComponent(v) + (box.max.getComponent(v) - box.min.getComponent(v)) * b);
      return point.applyMatrix4(mesh.matrixWorld);
    });
    panes.push({ room: front < 0 ? back : front, centre, normal: front < 0 ? normal : normal.negate(), area, samples });
  });
  return panes;
};

/** Estimates each room's bounce light. */
export const createBounce = () => {
  let rooms: MappedRoom[] = [];
  let panes: Pane[] = [];
  let areas: number[] = [];
  let occluders: THREE.Object3D[] = [];
  const raycaster = new THREE.Raycaster();
  // How much of each pane the sun reaches, by the sun's direction, as finding it is slow enough to stutter the time
  // slider on a phone
  const sunlit = new Map<string, number[]>();

  return {
    /** Sets the rooms, and the plan's geometry, which is in the scene. */
    setPlan(nextRooms: MappedRoom[], geometry: THREE.Object3D) {
      rooms = nextRooms.slice(0, MAX_ROOMS);
      areas = rooms.map(roomArea);
      panes = findPanes(geometry, rooms);
      occluders = [];
      sunlit.clear();
      geometry.traverse((object) => {
        if (object instanceof THREE.Mesh && object.castShadow) occluders.push(object);
      });
    },
    /**
     * Each room's bounce light in lux from the sun, from the sky and from its room light, given the daylight in lux,
     * and the daylight that falls straight on its surfaces, on average. `sunDirection` points towards the sun.
     */
    measure(sunDirection: THREE.Vector3, sunLux: number, skyLux: number) {
      const sun = rooms.map(() => 0);
      const sky = rooms.map(() => 0);
      const key = sunDirection
        .toArray()
        .map((value) => value.toFixed(3))
        .join();
      const reached =
        sunlit.get(key) ??
        panes.map((pane) => {
          if (pane.normal.dot(sunDirection) <= 0) return 0;
          // Past the house and anything else in the way
          const lit = pane.samples.filter((sample) => {
            raycaster.set(sample.clone().addScaledVector(pane.normal, 0.05), sunDirection);
            return raycaster.intersectObjects(occluders, false).length === 0;
          }).length;
          return lit / pane.samples.length;
        });
      sunlit.set(key, reached);
      panes.forEach((pane, index) => {
        // A window sees half the sky, and below it the ground, lit by the sun and sky
        let fromSun = (GROUND_REFLECTANCE * sunLux * Math.max(0, sunDirection.y)) / 2;
        const fromSky = skyLux / 2 + (GROUND_REFLECTANCE * skyLux) / 2;
        fromSun += sunLux * Math.max(0, pane.normal.dot(sunDirection)) * reached[index];
        sun[pane.room] += fromSun * pane.area * GLASS_TRANSMISSION;
        sky[pane.room] += fromSky * pane.area * GLASS_TRANSMISSION;
      });
      // Reflected first by what the light falls on, and then again and again by the room's surfaces
      const spread = (first: number) => (flux: number, index: number) =>
        (flux * first) / ((1 - ROOM_REFLECTANCE) * areas[index]);
      return {
        sun: sun.map(spread(FLOOR_REFLECTANCE)),
        sky: sky.map(spread(FLOOR_REFLECTANCE)),
        lamps: rooms.map(({ lumens }, index) => spread(ROOM_REFLECTANCE)(lumens, index)),
        direct: sun.map((flux, index) => (flux + sky[index]) / areas[index]),
      };
    },
  };
};
