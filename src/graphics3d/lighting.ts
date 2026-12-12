import * as THREE from "three";
import type { Plan } from "../model/Plan";
import type { Room } from "../model/Room";
import { pointInPolygon, roomPolygon } from "../model/geom/roomPolygon";
import { levelElevations } from "./planGeometry";
import { sunDirection } from "./sun";
import { DEFAULT_OPENING_HEIGHT_METRES } from "../model/Opening";
import { createBounce, type BounceOpening } from "./bounce";
import { createSkyBake } from "./skyBake";

/**
 * Proof of concept: daylight from the sun and sky that comes in through the windows, and a light in each room.
 *
 * Light is in physical units: illuminance in lux for the sun and sky, and lumens for room lights. Exposure then adapts,
 * like an eye or camera, to whether the camera is inside a room or out.
 */
export type LightingMode = "simple" | "daylight";
/** Whether the sky is a few shadowed lights, or worked out once for the plan from many directions. */
export type SkyMethod = "lights" | "precomputed";

export type LightingSettings = {
  mode: LightingMode;
  date: Date;
  lightsOn: boolean;
  /** Added to the automatic exposure, in stops. */
  exposureStops: number;
  skyMethod: SkyMethod;
  /** Whether the sky's lights have shadows; without them, the sky lights rooms as if they had no walls. */
  skyShadows: boolean;
  /** Light straight from the sun, and from the sky, and light that has bounced around rooms, for comparing them. */
  sun: boolean;
  sky: boolean;
  bounce: boolean;
  /** How strong bounce light is, as a fraction of the estimate, which assumes nothing in rooms absorbs light. */
  bounceStrength: number;
};

// The plan's georeference stands in for one that is missing, near the middle of New Zealand
const FALLBACK_REFERENCE = { latitude: -41.3, longitude: 174.8, bearing: 0 };
// Clear-sky illuminance with the sun overhead, in lux: direct sun, and the sky's diffuse light on a level surface
const SUN_LUX = 100000;
const SKY_LUX = 15000;
// The sky is lights from these directions, each with its own shadow, so that it only lights what it can see
const SKY_RING = 6;
const SKY_RING_ELEVATION = 30 * (Math.PI / 180);
// Light bounced around, which reaches everywhere without shadows, as a fraction of the sky's
const BOUNCE_FRACTION = 0.01;
// Room lights give about this much per square metre of floor, which lights a room to roughly 150 lux
const LUMENS_PER_SQUARE_METRE = 200;
// Room lights draw at once, as each light adds work to every pixel; the nearest rooms to the camera get them
export const ROOM_LIGHT_COUNT = 8;
const SUN_SHADOW_SIZE = 4096;
const SKY_SHADOW_SIZE = 2048;
// Time each frame for working out the sky light
const SKY_BUDGET_MILLISECONDS = 6;
/** How much of the difference in light between a darker room and where the eye has adapted is made up, from 0 to 1. */
const LOCAL_ADAPTATION = 0.5;

type RoomLight = {
  room: Room;
  position: THREE.Vector3;
  lumens: number;
  radius: number;
  polygon: { x: number; y: number }[];
  floor: number;
  ceiling: number;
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
        // In an L-shaped room the centroid can be outside it; any corner's neighbourhood will do then
        const inside = pointInPolygon(centre, polygon)
          ? centre
          : (() => {
              const [a, b, c] = polygon;
              return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
            })();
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

// Openings that start this close to the floor are ways through
const OPENING_FLOOR_METRES = 0.1;
// The height of a virtual wall, which is open all the way up
const VIRTUAL_WALL_METRES = 4;
// Linings either side of a wall, which aren't in its width
const LINING_METRES = 0.03;

/** The doorways and other openings down to the floor, and the virtual walls, that light passes through. */
export const planOpenings = (plan: Plan): BounceOpening[] => {
  const openings: BounceOpening[] = [];
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    for (const level of building.levels) {
      const floor = elevations.get(level) ?? 0;
      for (const wall of level.walls) {
        if (wall.attic) continue;
        const from = { x: wall.from.x.metres, y: wall.from.y.metres };
        const to = { x: wall.to.x.metres, y: wall.to.y.metres };
        const thickness = wall.width.metres + LINING_METRES;
        if (wall.virtual) {
          openings.push({ from, to, thickness, floor, top: floor + VIRTUAL_WALL_METRES });
          continue;
        }
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        for (const opening of wall.openings) {
          const bottom = opening.distanceFromFloor?.metres ?? 0;
          if (bottom > OPENING_FLOOR_METRES) continue;
          const at = (distance: number) => ({
            x: from.x + ((to.x - from.x) * distance) / length,
            y: from.y + ((to.y - from.y) * distance) / length,
          });
          const start = opening.distanceAlongWall.metres;
          openings.push({
            from: at(start),
            to: at(start + opening.width.metres),
            thickness,
            floor,
            top: floor + bottom + (opening.height?.metres ?? DEFAULT_OPENING_HEIGHT_METRES),
          });
        }
      }
    }
  }
  return openings;
};

const skyDirections = () => [
  new THREE.Vector3(0, 1, 0),
  ...Array.from({ length: SKY_RING }, (_, index) => {
    const angle = (index / SKY_RING) * Math.PI * 2;
    return new THREE.Vector3(
      Math.cos(SKY_RING_ELEVATION) * Math.cos(angle),
      Math.sin(SKY_RING_ELEVATION),
      Math.cos(SKY_RING_ELEVATION) * Math.sin(angle),
    );
  }),
];

const shadowed = (size: number) => {
  const light = new THREE.DirectionalLight(0xffffff, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(size, size);
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.01;
  // Drawn again only when the plan or the light's direction changes
  light.shadow.autoUpdate = false;
  return light;
};

/** `simpleOnly` are shown only with simple lighting, such as the grid, which the ground covers in daylight. */
export const createLighting = (
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  simpleOnly: THREE.Object3D[] = [],
  /**
   * Called as the sky and its bounce are worked out for a plan, with how much of each is done, and once each is, how
   * long it took in ms.
   */
  onSkyProgress?: (progress: {
    done: number;
    milliseconds: number;
    bounce: number;
    bounceMilliseconds: number;
  }) => void,
) => {
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const simple = new THREE.HemisphereLight(0xffffff, 0x999999, 2);
  const sun = shadowed(SUN_SHADOW_SIZE);
  const sky = skyDirections().map((direction) => ({ direction, light: shadowed(SKY_SHADOW_SIZE) }));
  const bounce = new THREE.AmbientLight(0xffffff, 0);
  const rooms = Array.from({ length: ROOM_LIGHT_COUNT }, () => {
    const light = new THREE.PointLight(0xffe2b8, 0, 0, 2);
    return light;
  });
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(200, 64),
    new THREE.MeshStandardMaterial({ color: 0x9aa58a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  // Just below the ground floor, so that it doesn't flicker through floors at 0
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  const daylightObjects: THREE.Object3D[] = [
    sun,
    sun.target,
    ...sky.flatMap(({ light }) => [light, light.target]),
    bounce,
    ...rooms,
    ground,
  ];
  scene.add(simple, ...daylightObjects);

  let settings: LightingSettings = {
    mode: "simple",
    date: new Date(),
    lightsOn: false,
    exposureStops: 0,
    skyMethod: "precomputed",
    skyShadows: true,
    sun: true,
    sky: true,
    bounce: true,
    bounceStrength: 0.3,
  };
  let plan: Plan | undefined;
  let lights: RoomLight[] = [];
  const bounds = new THREE.Sphere(new THREE.Vector3(), 20);
  const skyBake = createSkyBake();
  const roomBounce = createBounce(skyBake.light);
  // The plan's geometry, and that which the sky was last worked out for
  let geometry: THREE.Object3D | undefined;
  let skyWorkedOutFor: THREE.Object3D | undefined;
  roomBounce.apply(ground.material);
  // Each room's light in lux on average with all daylight, for adapting the exposure
  let roomLux: number[] = [];
  let exposure: number | undefined;

  const box = new THREE.Box3();
  const view = new THREE.OrthographicCamera();

  /** Aims a light at the plan. `fit` fits its shadow tightly around the plan, rather than also the ground around it. */
  const aim = (light: THREE.DirectionalLight, direction: THREE.Vector3, fit = false) => {
    light.target.position.copy(bounds.center);
    light.position.copy(bounds.center).addScaledVector(direction, bounds.radius * 2);
    const camera = light.shadow.camera;
    if (fit && !box.isEmpty()) {
      // The plan's corners as the light's shadow camera sees them, which looks from the light at its target
      view.position.copy(light.position);
      view.lookAt(light.target.position);
      view.updateMatrixWorld();
      const inverse = view.matrixWorld.clone().invert();
      const seen = new THREE.Box3();
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z]) seen.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(inverse));
      const margin = 0.1;
      camera.left = seen.min.x - margin;
      camera.right = seen.max.x + margin;
      camera.bottom = seen.min.y - margin;
      camera.top = seen.max.y + margin;
      // The camera looks along -z
      camera.near = -seen.max.z - margin;
      camera.far = -seen.min.z + margin;
    } else {
      // Wider than the plan, so that long shadows from a low sun fall on the ground around it
      const reach = bounds.radius * 1.5;
      camera.left = -reach;
      camera.right = reach;
      camera.top = reach;
      camera.bottom = -reach;
      camera.near = bounds.radius * 0.5;
      camera.far = bounds.radius * 3.5;
    }
    camera.updateProjectionMatrix();
    light.shadow.needsUpdate = true;
  };

  const markMaterials = () =>
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => (material.needsUpdate = true));
    });

  const daylight = () => {
    const reference = plan?.georeference ?? FALLBACK_REFERENCE;
    const direction = new THREE.Vector3(...sunDirection(settings.date, reference));
    // The atmosphere dims and reddens the sun near the horizon, and the sky fades through twilight
    const height = direction.y;
    const airMass =
      height > 0 ? 1 / (height + 0.15 * Math.pow(93.885 - Math.asin(height) * (180 / Math.PI), -1.253)) : Infinity;
    const transmission = height > 0 ? Math.pow(0.7, Math.pow(airMass, 0.678)) : 0;
    const sunLux = SUN_LUX * (transmission / 0.7);
    const skyLux =
      SKY_LUX * THREE.MathUtils.smoothstep(height, -0.1, 0.3) * (0.15 + 0.85 * Math.min(1, height * 2 + 0.2));
    return {
      direction,
      height,
      sunLux: Math.max(0, sunLux),
      skyLux: Math.max(0, skyLux),
      redness: 1 - THREE.MathUtils.smoothstep(height, 0, 0.35),
    };
  };

  const apply = () => {
    const isDaylight = settings.mode === "daylight";
    simple.visible = !isDaylight;
    simpleOnly.forEach((object) => (object.visible = !isDaylight));
    daylightObjects.forEach((object) => (object.visible = isDaylight));
    const precomputed = settings.skyMethod === "precomputed";
    for (const { light } of sky) light.visible = isDaylight && !precomputed;
    if (!isDaylight) {
      roomBounce.show([]);
      skyBake.light.uniforms.skyLight.value.setRGB(0, 0, 0);
      return;
    }
    if (precomputed && geometry && skyWorkedOutFor !== geometry) {
      skyWorkedOutFor = geometry;
      skyBake.start(renderer, geometry, roomBounce.uniforms, ground.position.y);
    }
    const { direction, sunLux, skyLux, redness } = daylight();
    sun.intensity = settings.sun ? sunLux : 0;
    sun.color.setRGB(1, 1 - 0.35 * redness, 1 - 0.65 * redness);
    aim(sun, direction);
    // The ring is lit along its circle, and so, like the sky, lights a level surface with skyLux
    const ringShare = 0.6;
    const shownSky = settings.sky ? skyLux : 0;
    sky[0].light.intensity = shownSky * (1 - ringShare);
    for (const { light } of sky.slice(1))
      light.intensity = (shownSky * ringShare) / SKY_RING / Math.sin(SKY_RING_ELEVATION);
    const measured = roomBounce.measure(direction, sunLux, skyLux);
    const strength = settings.bounceStrength;
    const lamps = (index: number) => (settings.lightsOn ? measured.lamps[index] : 0);
    roomLux = measured.sun.map(
      (sunPart, index) => measured.direct[index] + (sunPart + measured.sky[index] + lamps(index)) * strength,
    );
    // With the whole sky, daylight's bounce is worked out on its grid, and only room lights' is estimated room by room
    roomBounce.show(
      settings.bounce
        ? measured.sun.map(
            (sunPart, index) =>
              ((precomputed ? 0 : (settings.sun ? sunPart : 0) + (settings.sky ? measured.sky[index] : 0)) +
                lamps(index)) *
              strength,
          )
        : [],
    );
    skyBake.setSun(sunLux > 0 && direction.y > 0 ? direction : undefined);
    const gridBounce = precomputed && settings.bounce ? strength : 0;
    skyBake.setBounceLight(
      new THREE.Color(0.78, 0.86, 1).multiplyScalar(settings.sky ? skyLux * gridBounce : 0),
      sun.color.clone().multiplyScalar(settings.sun ? sunLux * gridBounce : 0),
    );
    for (const { light } of sky) light.color.setRGB(0.78, 0.86, 1);
    skyBake.light.uniforms.skyLight.value.setRGB(0.78, 0.86, 1).multiplyScalar(precomputed ? shownSky : 0);
    // Worked out room by room instead with the whole sky, so only a little to keep shadows from being black
    bounce.intensity = (precomputed ? 0 : skyLux * BOUNCE_FRACTION) + (settings.lightsOn ? 2 : 0.2);
    ground.material.color.setHex(0x9aa58a);
  };

  return {
    /** Sets the plan whose geometry is in the scene, after it has been added. */
    setPlan(next: Plan, nextGeometry: THREE.Object3D) {
      plan = next;
      geometry = nextGeometry;
      nextGeometry.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
        // Glass and highlights let light through
        const opaque = materials.every((material) => !material.transparent);
        object.castShadow = opaque;
        object.receiveShadow = opaque;
        for (const material of materials) {
          // Both sides, as walls are open at the top without a roof, and light would otherwise pass down through them
          material.shadowSide = THREE.DoubleSide;
          if (!material.transparent) roomBounce.apply(material);
        }
      });
      box.setFromObject(nextGeometry);
      if (!box.isEmpty()) box.getBoundingSphere(bounds);
      bounds.radius = Math.max(bounds.radius, 5);
      lights = roomLights(next);
      roomBounce.setPlan(lights, nextGeometry, planOpenings(next));
      for (const { light, direction } of sky) aim(light, direction, true);
      apply();
    },
    update(next: LightingSettings) {
      const modeChanged = next.mode !== settings.mode || next.skyShadows !== settings.skyShadows;
      settings = next;
      renderer.shadowMap.enabled = settings.mode === "daylight";
      for (const { light } of sky) light.castShadow = settings.skyShadows;
      renderer.toneMapping = settings.mode === "daylight" ? THREE.AgXToneMapping : THREE.NoToneMapping;
      apply();
      if (modeChanged) {
        for (const { light } of sky) light.shadow.needsUpdate = true;
        markMaterials();
      }
    },
    /** Puts room lights in the rooms nearest the camera, and adapts the exposure to where it is. */
    beforeRender(camera: THREE.Camera, seconds: number) {
      if (settings.mode !== "daylight") {
        renderer.toneMappingExposure = 1;
        roomBounce.lift([]);
        return;
      }
      if (settings.skyMethod === "precomputed") {
        // A little more each frame, so that the view doesn't stop while it is worked out
        const progress = skyBake.step(renderer, SKY_BUDGET_MILLISECONDS);
        if (progress) onSkyProgress?.(progress);
      }
      const position = camera.position;
      const nearest = [...lights]
        .sort((a, b) => a.position.distanceToSquared(position) - b.position.distanceToSquared(position))
        .slice(0, ROOM_LIGHT_COUNT);
      rooms.forEach((light, index) => {
        const room = nearest[index];
        if (!room || !settings.lightsOn) {
          light.intensity = 0;
          return;
        }
        light.position.copy(room.position);
        light.power = room.lumens;
        // Past this, its light would reach well into other rooms, as it has no shadows
        light.distance = room.radius * 1.6 + 1;
      });
      const { sunLux, skyLux } = daylight();
      const room = roomBounce.roomAt(position);
      const inside = room >= 0;
      // What the eye adapts to: daylight outdoors, or indoors the room's light on average, from the daylight that comes
      // in, the light bounced around the room, and the room lights. It doesn't change with which parts of the light are
      // shown, for comparing them.
      const inRoom = (index: number) => roomLux[index] + (settings.lightsOn ? 100 : 5);
      const adapted = inside ? inRoom(room) : sunLux * 0.5 + skyLux + (settings.lightsOn ? 40 : 2);
      const target = (0.5 * Math.PI) / adapted;
      // Adapts over about a second, like an eye
      exposure =
        exposure === undefined
          ? target
          : Math.exp(THREE.MathUtils.lerp(Math.log(exposure), Math.log(target), Math.min(1, seconds * 3)));
      renderer.toneMappingExposure = exposure * Math.pow(2, settings.exposureStops);
      // An eye also adapts to the part of the view it looks at, so the inside of the house, seen from outside, doesn't
      // look as dark as the difference in light. It is shown part of the way to how bright it would look adapted to
      // its rooms on average. It is lifted all alike, as lifting rooms by different amounts makes a step in the light
      // where they meet, and not at all from inside, where the eye has adapted to the house.
      const current = (0.5 * Math.PI) / exposure;
      const average = roomLux.reduce((sum, _, index) => sum + inRoom(index), 0) / Math.max(1, roomLux.length);
      const lift = inside || roomLux.length === 0 ? 1 : Math.max(1, (current / average) ** LOCAL_ADAPTATION);
      roomBounce.lift(roomLux.map(() => lift));
    },
    /** The colour of the sky, for the background. */
    background() {
      if (settings.mode !== "daylight") return new THREE.Color("#ffffff");
      const { height } = daylight();
      const day = THREE.MathUtils.smoothstep(height, -0.12, 0.2);
      return new THREE.Color(0x0b1626).lerp(new THREE.Color(0xa9cbe8), day);
    },
    dispose() {
      scene.remove(simple, ...daylightObjects);
      for (const light of [sun, ...sky.map(({ light }) => light)]) light.shadow.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      roomBounce.dispose();
      skyBake.dispose();
    },
  };
};

export type Lighting = ReturnType<typeof createLighting>;
