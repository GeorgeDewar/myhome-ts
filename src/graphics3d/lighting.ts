import * as THREE from "three";
import type { Plan } from "../model/Plan";
import type { Room } from "../model/Room";
import { pointInPolygon, roomPolygon } from "../model/geom/roomPolygon";
import { levelElevations } from "./planGeometry";
import { sunDirection } from "./sun";
import { DEFAULT_OPENING_HEIGHT_METRES } from "../model/Opening";
import { MAX_ROOMS, createBounce, type BounceOpening } from "./bounce";
import { LIVING_ROOM_EXPOSURE, createAdaptation, createMeter } from "./exposure";
import { applyHighlight } from "./highlight";
import { createLampShadows } from "./lampShadows";
import { createSkyBake } from "./skyBake";

/**
 * Proof of concept: daylight from the sun and sky that comes in through the windows, and a light in each room.
 *
 * Light is in physical units: illuminance in lux for the sun and sky, and lumens for room lights. Exposure then adapts,
 * like an eye or camera, to how bright the view is (see `exposure.ts`).
 */
export type LightingMode = "simple" | "daylight";
/** Whether the sky is a few shadowed lights, or worked out once for the plan from many directions. */
export type SkyMethod = "lights" | "precomputed";

/** When the inside of the house is brightened, to see into it from outside. */
export type IndoorBoost = "off" | "outside" | "always";

export type LightingSettings = {
  mode: LightingMode;
  date: Date;
  lightsOn: boolean;
  /** Whether the exposure adapts to the view, or is `manualStops`. */
  autoExposure: boolean;
  /** Added to the automatic exposure, in stops. */
  exposureStops: number;
  /** About how long the automatic exposure takes to adapt. */
  adaptSeconds: number;
  /** In stops brighter than suits a living room by day. */
  manualStops: number;
  indoorBoost: IndoorBoost;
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

// The settings that only change how light is shown, and not the light itself
const VIEW_SETTINGS = new Set<keyof LightingSettings>([
  "autoExposure",
  "exposureStops",
  "adaptSeconds",
  "manualStops",
  "indoorBoost",
]);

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
// Room lights aren't drawn where they would give less than this
const FAINTEST_LAMP_LUX = 2.5;
const SUN_SHADOW_SIZE = 4096;
const SKY_SHADOW_SIZE = 2048;
// Surfaces are kept from shading themselves by looking for shadows this far towards the light, in metres, which has to be
// less than a ceiling lining's thickness so that light doesn't get through it, and this many of the shadow's pixels in
// front of them
const SHADOW_BIAS_METRES = 0.002;
const SHADOW_NORMAL_BIAS_PIXELS = 1.5;
// Time each frame for working out the sky light, or the room lights' shadows
const SKY_BUDGET_MILLISECONDS = 6;
// How much of the difference in light between indoors and outdoors is made up when the house is brightened, from 0 to 1
const INDOOR_BOOST = 0.5;
// How bright outdoors counts as for that, as a fraction of its light, as most of what is in view around a house is in
// shade. Chosen to look right from the garden
const INDOOR_BOOST_OUTDOORS = 0.25;
// How long that takes to come and go as the camera goes out and in
const INDOOR_BOOST_SECONDS = 4;
// How often the view's brightness is measured, and how many times at once when it opens, as each gets nearer where the
// view was first drawn much too bright or dark
const METER_SECONDS = 0.2;
const METER_AT_ONCE = 4;
// A camera that moves this far between frames has been put somewhere else, rather than walked there
const JUMP_METRES = 3;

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

// Openings that start this close to the floor are ways through
const OPENING_FLOOR_METRES = 0.1;
// The height of a virtual wall, which is open all the way up
const VIRTUAL_WALL_METRES = 4;
// Linings either side of a wall, which aren't in its width
const LINING_METRES = 0.03;
// A virtual wall's ends are kept this far from the middle of the walls they meet, which is within those walls, so that
// light isn't blended through them
const VIRTUAL_WALL_END_METRES = 0.05;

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
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        const at = (distance: number) => ({
          x: from.x + ((to.x - from.x) * distance) / length,
          y: from.y + ((to.y - from.y) * distance) / length,
        });
        if (wall.virtual) {
          if (length > VIRTUAL_WALL_END_METRES * 2)
            openings.push({
              from: at(VIRTUAL_WALL_END_METRES),
              to: at(length - VIRTUAL_WALL_END_METRES),
              thickness,
              floor,
              top: floor + VIRTUAL_WALL_METRES,
            });
          continue;
        }
        for (const opening of wall.openings) {
          const bottom = opening.distanceFromFloor?.metres ?? 0;
          if (bottom > OPENING_FLOOR_METRES) continue;
          // From its middle
          const middle = opening.distanceAlongWall.metres;
          openings.push({
            from: at(middle - opening.width.metres / 2),
            to: at(middle + opening.width.metres / 2),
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
  // Drawn again only when the plan or the light's direction changes
  light.shadow.autoUpdate = false;
  return light;
};

/**
 * Draws a 1m grid on the ground, over the same area as the grid shown with simple lighting. It is part of the ground's
 * shader, as lines just above the ground flicker. The lines are about a pixel wide, with soft edges. They are a little
 * brighter than the ground is drawn, so that they show by day without glaring at night, and fade out where they are too
 * close together to tell apart.
 */
const drawGroundGrid = (material: THREE.Material) => {
  const patch = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    patch.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <colorspace_fragment>",
      `{
  vec2 gridAcross = dFdx(vBounceWorld.xz);
  vec2 gridDown = dFdy(vBounceWorld.xz);
  // How far it is across a pixel, in metres
  vec2 gridPixel = max(sqrt(gridAcross * gridAcross + gridDown * gridDown), vec2(1e-5));
  vec2 gridAway = abs(fract(vBounceWorld.xz - 0.5) - 0.5) / gridPixel;
  vec2 gridLines = (1.0 - min(gridAway, 1.0)) * (1.0 - smoothstep(0.15, 0.5, gridPixel));
  vec2 gridInside = step(abs(vBounceWorld.xz), vec2(50.0) + gridPixel);
  float gridLine = max(gridLines.x, gridLines.y) * gridInside.x * gridInside.y;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 1.5 + 0.02, gridLine);
}
#include <colorspace_fragment>`,
    );
  };
  material.customProgramCacheKey = () => "ground";
};

/** `simpleOnly` are shown only with simple lighting, such as the grid, as the ground has its own. */
export const createLighting = (
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  simpleOnly: THREE.Object3D[] = [],
  /** Called as the sky is worked out for a plan, with how much is done, and once it is, how long it took in ms. */
  onSkyProgress?: (done: number, milliseconds: number) => void,
) => {
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const simple = new THREE.HemisphereLight(0xffffff, 0x999999, 2);
  const sun = shadowed(SUN_SHADOW_SIZE);
  const sky = skyDirections().map((direction) => ({ direction, light: shadowed(SKY_SHADOW_SIZE) }));
  const bounce = new THREE.AmbientLight(0xffffff, 0);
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
    ground,
  ];
  scene.add(simple, ...daylightObjects);

  let settings: LightingSettings = {
    mode: "simple",
    date: new Date(),
    lightsOn: false,
    autoExposure: true,
    exposureStops: 0,
    adaptSeconds: 1,
    manualStops: 0,
    indoorBoost: "always",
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
  const skyBake = createSkyBake(() => roomBounce.uniforms);
  const lampShadows = createLampShadows();
  const roomBounce = createBounce(skyBake.light, lampShadows.lookup);
  // The plan's geometry, and that which the sky was last worked out for
  let geometry: THREE.Object3D | undefined;
  let skyWorkedOutFor: THREE.Object3D | undefined;
  let lampsWorkedOutFor: THREE.Object3D | undefined;
  roomBounce.apply(ground.material);
  drawGroundGrid(ground.material);
  // Each room's light in lux on average with all daylight, for adapting the exposure
  let roomLux: number[] = [];
  const meter = createMeter();
  let adaptation: ReturnType<typeof createAdaptation> | undefined;
  let measureAtOnce = 0;
  // Whether the view has just opened, and so is still to settle to its brightness once the sky is worked out, as the
  // light is only roughly right until then
  let settle = false;
  let skyUnfinished = false;
  let sinceMeasured = 0;
  // How much of the boost to the light indoors is shown, from 0 to 1, which follows the camera in and out
  let boost = 0;
  let boostAtOnce = false;
  const lastPosition = new THREE.Vector3(Infinity, 0, 0);
  // What the view was last drawn with, in stops
  let drawnExposure = 0;
  let manual = false;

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
    light.shadow.bias = -SHADOW_BIAS_METRES / (camera.far - camera.near);
    const pixel = Math.max(camera.right - camera.left, camera.top - camera.bottom) / light.shadow.mapSize.x;
    light.shadow.normalBias = SHADOW_NORMAL_BIAS_PIXELS * pixel;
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
    const roomLamps =
      isDaylight && settings.lightsOn
        ? lights.slice(0, MAX_ROOMS).map(({ position, lumens, radius }) => {
            const candela = lumens / (4 * Math.PI);
            const shadowlessReach = radius * 1.6 + 1;
            // Through doorways and windows, for as far as it makes much difference
            const reach = Math.max(shadowlessReach, Math.sqrt(candela / FAINTEST_LAMP_LUX));
            return { position, candela, reach, shadowlessReach };
          })
        : [];
    roomBounce.setLamps(roomLamps);
    if (roomLamps.length > 0 && geometry && lampsWorkedOutFor !== geometry) {
      lampsWorkedOutFor = geometry;
      lampShadows.start(renderer, geometry, roomLamps);
    }
    if (!isDaylight) {
      roomBounce.show([]);
      skyBake.light.uniforms.skyLight.value.setRGB(0, 0, 0);
      return;
    }
    if (precomputed && geometry && skyWorkedOutFor !== geometry) {
      skyWorkedOutFor = geometry;
      skyBake.start(renderer, geometry);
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
    roomBounce.show(
      settings.bounce
        ? measured.sun.map(
            (sunPart, index) =>
              ((settings.sun ? sunPart : 0) + (settings.sky ? measured.sky[index] : 0) + lamps(index)) * strength,
          )
        : [],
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
      // Until there is a plan there is nothing to adapt to
      if (!geometry) adaptation = undefined;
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
          else if (material instanceof THREE.MeshStandardMaterial) applyHighlight(material);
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
      // A choice shows straight away, for comparing them
      if (next.indoorBoost !== settings.indoorBoost) boostAtOnce = true;
      const lightChanged = (Object.keys(next) as (keyof LightingSettings)[]).some(
        (key) => !VIEW_SETTINGS.has(key) && next[key] !== settings[key],
      );
      settings = next;
      // Working out the light again would make dragging the exposure sluggish
      if (!lightChanged) return;
      renderer.shadowMap.enabled = settings.mode === "daylight";
      for (const { light } of sky) light.castShadow = settings.skyShadows;
      renderer.toneMapping = settings.mode === "daylight" ? THREE.AgXToneMapping : THREE.NoToneMapping;
      apply();
      if (modeChanged) {
        for (const { light } of sky) light.shadow.needsUpdate = true;
        markMaterials();
      }
    },
    /** Adapts the exposure, and the boost to the light indoors, to the view. */
    beforeRender(camera: THREE.Camera, seconds: number) {
      if (settings.mode !== "daylight") {
        renderer.toneMappingExposure = 1;
        roomBounce.lift([]);
        adaptation = undefined;
        return;
      }
      if (!lampShadows.step(renderer, SKY_BUDGET_MILLISECONDS) && settings.skyMethod === "precomputed") {
        // A little more each frame, so that the view doesn't stop while it is worked out
        const progress = skyBake.step(renderer, SKY_BUDGET_MILLISECONDS);
        if (progress) onSkyProgress?.(progress.done, progress.milliseconds);
        skyUnfinished = progress !== undefined && progress.done < 1;
      }
      const position = camera.position;
      const { sunLux, skyLux } = daylight();
      const room = roomBounce.roomAt(position);
      const inside = room >= 0;
      const inRoom = (index: number) => roomLux[index] + (settings.lightsOn ? 100 : 5);
      const outdoorLux = sunLux * 0.5 + skyLux + (settings.lightsOn ? 40 : 2);
      const jumped = position.distanceTo(lastPosition) > JUMP_METRES;
      lastPosition.copy(position);
      if (settings.autoExposure) {
        if (!adaptation || jumped) {
          // Until the view has been measured, what it was set to by hand, or else a first guess from the daylight
          // outdoors or the room's light on average
          adaptation = createAdaptation(
            manual
              ? drawnExposure - settings.exposureStops
              : Math.log2((0.5 * Math.PI) / (inside ? inRoom(room) : outdoorLux)),
          );
          measureAtOnce = METER_AT_ONCE;
          settle = true;
        }
        adaptation.step(seconds, settings.adaptSeconds);
        drawnExposure = adaptation.exposure + settings.exposureStops;
      } else {
        adaptation = undefined;
        drawnExposure = LIVING_ROOM_EXPOSURE + settings.manualStops;
      }
      manual = !settings.autoExposure;
      renderer.toneMappingExposure = 2 ** drawnExposure;
      // An eye also adapts to the part of the view it looks at, so the inside of the house, seen from outside, doesn't
      // look as dark as the difference in light. It is shown part of the way to how bright it would look adapted to
      // its rooms on average. It is lifted all alike, as lifting rooms by different amounts makes a step in the light
      // where they meet. It doesn't depend on the exposure, so that changing that changes the whole view alike.
      const shown = settings.indoorBoost === "always" || (settings.indoorBoost === "outside" && !inside) ? 1 : 0;
      const change = jumped || boostAtOnce ? 1 : seconds / INDOOR_BOOST_SECONDS;
      boostAtOnce = false;
      boost = THREE.MathUtils.clamp(shown, boost - change, boost + change);
      const average = roomLux.reduce((sum, _, index) => sum + inRoom(index), 0) / Math.max(1, roomLux.length);
      const lift =
        roomLux.length === 0
          ? 1
          : Math.max(1, (outdoorLux * INDOOR_BOOST_OUTDOORS) / average) ** (INDOOR_BOOST * boost);
      roomBounce.lift(roomLux.map(() => lift));
    },
    /** Measures how bright the view is, once it has been drawn, for the exposure to adapt to. */
    afterRender(seconds: number) {
      if (settings.mode !== "daylight" || !adaptation) return;
      sinceMeasured += seconds;
      if (measureAtOnce === 0 && sinceMeasured < METER_SECONDS) return;
      sinceMeasured = 0;
      const exposure = drawnExposure;
      const adapting = adaptation;
      meter.measure(renderer, this.background(), (drawn) => {
        // How bright the view is in the scene, whatever it was drawn with
        if (measureAtOnce > 0) {
          measureAtOnce--;
          adapting.see(drawn - exposure, "atOnce");
        } else if (settle && !skyUnfinished) {
          settle = false;
          adapting.see(drawn - exposure, "settle");
        } else adapting.see(drawn - exposure);
      });
    },
    /** What the view was last drawn with, in stops brighter than suits a living room by day. */
    get exposure() {
      return drawnExposure - LIVING_ROOM_EXPOSURE;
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
      meter.dispose();
      lampShadows.dispose();
      skyBake.dispose();
    },
  };
};

export type Lighting = ReturnType<typeof createLighting>;
