import * as THREE from "three";
import { colourMarkers, isLightMarker, switchMarkers, unusedMarkerMaterials } from "../lightMarkers";
import type { Plan } from "../../model/Plan";
import { createBounce } from "./bounce";
import { drawnLampColour } from "./colourTemperature";
import { daylightAt } from "./daylight";
import { LIVING_ROOM_EXPOSURE, createAdaptation, createMeter } from "./exposure";
import { createGround } from "./ground";
import { applyHighlight } from "./highlight";
import { createRoomLightShadows } from "./roomLightShadows";
import { changesLight, initialLightingSettings, type LightingSettings } from "./lightingSettings";
import { planLights, type Lamp, type LitRoom } from "./planLights";
import { MAX_ROOMS, planOpenings, roomContaining } from "./roomMap";
import { createSkyLight } from "./skyLight";
import { createSurfaceLight } from "./surfaceLight";
import { TRANSLUCENT_TRANSMITTANCE } from "./translucent";

/**
 * The 3D view's lighting: either simple, even light, or daylight from the sun and sky that comes in through the windows
 * and bounces around the rooms, and the plan's lights, or one standing in for those of each room without any.
 * docs/lighting.md explains it.
 *
 * Light is in physical units: illuminance in lux for the sun and sky, and lumens for room lights. Exposure then adapts,
 * like an eye or camera, to how bright the view is (see `exposure.ts`).
 */

const SKY_COLOUR = new THREE.Color(0.78, 0.86, 1);
// A little light everywhere, in lux, with the room lights on or off, to keep shadows from being black
const FAINT_LUX = { on: 2, off: 0.2 };
// Room lights aren't drawn where they would give less than this
const FAINTEST_LAMP_LUX = 2.5;
const SUN_SHADOW_SIZE = 4096;
// Surfaces are kept from shading themselves by looking for shadows this far towards the light, in metres, which has to
// be less than a ceiling lining's thickness so that light doesn't get through it, and this many of the shadow's pixels
// in front of them
const SHADOW_BIAS_METRES = 0.002;
const SHADOW_NORMAL_BIAS_PIXELS = 1.5;
// Time each frame for working out the sky light, or the room lights' shadows
const WORK_BUDGET_MILLISECONDS = 6;
// How much of the difference in light between indoors and outdoors is made up by brightening the house, from 0 to 1
const INDOOR_BOOST = 0.5;
// How bright outdoors counts as for that, as a fraction of its light, as most of what is in view around a house is in
// shade. Chosen to look right from the garden
const INDOOR_BOOST_OUTDOORS = 0.25;
// How often the view's brightness is measured, and how many times at once when it opens, as each gets nearer where the
// view was first drawn much too bright or dark
const METER_SECONDS = 0.2;
const METER_AT_ONCE = 4;
// A camera that moves this far between frames has been put somewhere else, rather than walked there
const JUMP_METRES = 3;

const materialsOf = (object: THREE.Object3D): THREE.Material[] =>
  object instanceof THREE.Mesh ? (Array.isArray(object.material) ? object.material : [object.material]) : [];

/** `simpleOnly` are shown only with simple lighting, such as the grid, as the ground has its own. */
export const createLighting = (
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  simpleOnly: THREE.Object3D[] = [],
  /** Called as the sky is worked out for a plan, with how much is done, and once it is, how long it took in ms. */
  onSkyProgress?: (done: number, milliseconds: number) => void,
  /** How long to spend working out the light each frame, in milliseconds; tests raise it to finish sooner. */
  workBudget = WORK_BUDGET_MILLISECONDS,
) => {
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const skyLight = createSkyLight(() => surfaceLight.uniforms);
  const roomLightShadows = createRoomLightShadows();
  const surfaceLight = createSurfaceLight(skyLight.light, roomLightShadows.lookup);
  const bounce = createBounce();

  // Tilted, so that walls facing different ways are shaded differently and the corners between them show: more along one
  // axis than the other, so that the four ways walls mostly face are about evenly spaced in brightness
  const simple = new THREE.HemisphereLight(0xffffff, 0x888888, 2.7);
  simple.position.set(0.75, 1, 0.25);
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SUN_SHADOW_SIZE, SUN_SHADOW_SIZE);
  // Drawn again only when the plan or the sun's direction changes
  sun.shadow.autoUpdate = false;
  const faint = new THREE.AmbientLight(0xffffff, 0);
  const ground = createGround(surfaceLight.apply);
  const realisticObjects: THREE.Object3D[] = [sun, sun.target, faint, ground];
  scene.add(simple, ...realisticObjects);

  let settings = initialLightingSettings();
  let daylight = daylightAt(settings.date);
  let plan: Plan | undefined;
  let geometry: THREE.Object3D | undefined;
  const bounds = new THREE.Sphere(new THREE.Vector3(), 20);
  let rooms: LitRoom[] = [];
  let lights: Lamp[] = [];
  // The colour of each room's lights together, weighted by their lumens
  let roomLampColours: THREE.Color[] = [];
  // How much cooler than their own colour the lights were last given theirs, if they have been since the plan was set
  let lampsColouredCooler: number | undefined;
  let translucent: THREE.MeshBasicMaterial[] = [];
  // How bright translucent sheets are, as the light through them, by their colour
  let sheetLux = 1;
  // The plan's geometry that the rooms, the sky and the room lights' shadows were last worked out for, which is only
  // done once they are to be shown
  let roomsWorkedOutFor: THREE.Object3D | undefined;
  let skyWorkedOutFor: THREE.Object3D | undefined;
  let lampsWorkedOutFor: THREE.Object3D | undefined;
  // Each room's light in lux on average with all daylight, for brightening the house and first adapting the exposure
  let roomLux: number[] = [];
  const meter = createMeter();
  let adaptation: ReturnType<typeof createAdaptation> | undefined;
  let measureAtOnce = 0;
  // Whether the view has just opened, and so is still to settle to its brightness once the sky is worked out, as the
  // light is only roughly right until then
  let settle = false;
  let skyUnfinished = false;
  let lastMeasuredTime = -Infinity;
  /** Whether it is time to measure the view again. */
  const measureDue = () => measureAtOnce > 0 || performance.now() - lastMeasuredTime >= METER_SECONDS * 1000;
  const lastPosition = new THREE.Vector3(Infinity, 0, 0);
  // What the view was last drawn with, in stops
  let drawnExposure = 0;
  // Counts the changes to what is in view or its light, as a measurement started before one says nothing about it
  let changes = 0;
  // The exposure the view was last measured at since it last changed, if it has been, and whether it said nothing, as
  // a view of hardly anything but sky doesn't
  let measuredExposure: number | undefined;
  let saidNothing = false;
  // Whether a measurement is still to come back
  let beingMeasured = false;
  let manual = false;

  const aimSun = () => {
    sun.target.position.copy(bounds.center);
    sun.position.copy(bounds.center).addScaledVector(daylight.direction, bounds.radius * 2);
    // Wider than the plan, so that long shadows from a low sun fall on the ground around it
    const reach = bounds.radius * 1.5;
    const camera = sun.shadow.camera;
    camera.left = -reach;
    camera.right = reach;
    camera.top = reach;
    camera.bottom = -reach;
    camera.near = bounds.radius * 0.5;
    camera.far = bounds.radius * 3.5;
    camera.updateProjectionMatrix();
    sun.shadow.bias = -SHADOW_BIAS_METRES / (camera.far - camera.near);
    sun.shadow.normalBias = (SHADOW_NORMAL_BIAS_PIXELS * reach * 2) / SUN_SHADOW_SIZE;
    sun.shadow.needsUpdate = true;
  };

  /** Puts on the room lights, or none, and starts working out their shadows the first time. */
  const showLamps = () => {
    const lamps = settings.lightsOn
      ? lights.slice(0, MAX_ROOMS).map(({ position, lumens, radius, colour, facing }) => {
          // Spread over the half of all directions in front of it, or all of them
          const candela = lumens / ((facing ? 2 : 4) * Math.PI);
          const shadowlessReach = radius * 1.6 + 1;
          // Through doorways and windows, for as far as it makes much difference
          const reach = Math.max(shadowlessReach, Math.sqrt(candela / FAINTEST_LAMP_LUX));
          return {
            position,
            candela,
            reach,
            shadowlessReach,
            colour,
            ...(facing ? { facing } : {}),
            upward: !facing || facing.y > -0.5,
          };
        })
      : [];
    surfaceLight.setLamps(lamps);
    if (geometry) switchMarkers(geometry, lamps.length > 0 && settings.mode === "realistic");
    if (lamps.length > 0 && geometry && lampsWorkedOutFor !== geometry) {
      lampsWorkedOutFor = geometry;
      roomLightShadows.start(renderer, geometry, lamps);
    }
  };

  const lightSheet = (material: THREE.MeshBasicMaterial) =>
    material.color.setHex(material.userData.translucent as number).multiplyScalar(sheetLux);

  const apply = () => {
    const isRealistic = settings.mode === "realistic";
    simple.visible = !isRealistic;
    simpleOnly.forEach((object) => (object.visible = !isRealistic));
    realisticObjects.forEach((object) => (object.visible = isRealistic));
    // Translucent sheets in simple light are their colour, and in daylight as bright as the light they let through,
    // which is mostly the sky's, as it reaches them from all over it
    const throughSheets = (lux: number) => {
      sheetLux = lux;
      translucent.forEach(lightSheet);
    };
    if (!isRealistic) {
      throughSheets(1);
      return;
    }
    if (plan && geometry && roomsWorkedOutFor !== geometry) {
      roomsWorkedOutFor = geometry;
      ({ rooms, lamps: lights } = planLights(plan));
      lampsColouredCooler = undefined;
      bounce.setPlan(rooms, geometry);
      surfaceLight.setPlan(rooms, planOpenings(plan));
    }
    if (geometry && lampsColouredCooler !== settings.lampCoolerMireds) {
      lampsColouredCooler = settings.lampCoolerMireds;
      for (const lamp of lights)
        if (lamp.light) lamp.colour = drawnLampColour(lamp.light.colourTemperature, lampsColouredCooler);
      colourMarkers(geometry, lampsColouredCooler);
      roomLampColours = rooms.map((_, index) => {
        const colour = new THREE.Color(0, 0, 0);
        for (const lamp of lights)
          if (lamp.room === index) colour.add((lamp.bounceColour ?? lamp.colour).clone().multiplyScalar(lamp.lumens));
        const luminance = 0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;
        return luminance > 0 ? colour.multiplyScalar(1 / luminance) : new THREE.Color(1, 1, 1);
      });
    }
    showLamps();
    if (geometry && skyWorkedOutFor !== geometry) {
      skyWorkedOutFor = geometry;
      skyLight.start(renderer, geometry);
    }
    daylight = daylightAt(settings.date, plan?.georeference);
    const { direction, sunLux, sunColour, skyLux } = daylight;
    sun.intensity = settings.sun ? sunLux : 0;
    throughSheets(
      (TRANSLUCENT_TRANSMITTANCE * ((settings.sky ? skyLux : 0) + (settings.sun ? sunLux * 0.5 : 0))) / Math.PI,
    );
    sun.color.copy(sunColour);
    aimSun();
    skyLight.light.uniforms.skyLight.value.copy(SKY_COLOUR).multiplyScalar(settings.sky ? skyLux : 0);
    faint.intensity = settings.lightsOn ? FAINT_LUX.on : FAINT_LUX.off;

    const measured = bounce.measure(direction, sunLux, skyLux);
    const strength = settings.bounceStrength;
    const lamps = (index: number) => (settings.lightsOn ? measured.lamps[index] : 0);
    roomLux = measured.sun.map(
      (sunPart, index) => measured.direct[index] + (sunPart + measured.sky[index] + lamps(index)) * strength,
    );
    surfaceLight.show(
      settings.bounce
        ? measured.sun.map(
            (sunPart, index) => ((settings.sun ? sunPart : 0) + (settings.sky ? measured.sky[index] : 0)) * strength,
          )
        : [],
      settings.bounce ? measured.sun.map((_, index) => lamps(index) * strength) : [],
      roomLampColours,
    );
  };
  /** Sets up the renderer and the materials for the mode. */
  const setUpMode = () => {
    const isRealistic = settings.mode === "realistic";
    renderer.shadowMap.enabled = isRealistic;
    renderer.toneMapping = isRealistic ? THREE.AgXToneMapping : THREE.NoToneMapping;
    surfaceLight.enable(isRealistic);
    scene.traverse((object) =>
      [...materialsOf(object), ...unusedMarkerMaterials(object)].forEach((material) => (material.needsUpdate = true)),
    );
  };
  setUpMode();
  apply();

  /** Sets up the materials and shadows of meshes added to the plan's geometry. */
  const prepare = (added: THREE.Object3D) =>
    added.traverse((object) => {
      const materials = [...materialsOf(object), ...unusedMarkerMaterials(object)];
      // The fittings of lights cast no shadows, so that they don't block their own light
      if (isLightMarker(object)) {
        object.castShadow = false;
        object.receiveShadow = false;
        for (const material of materials) {
          material.shadowSide = THREE.DoubleSide;
          if (material instanceof THREE.MeshStandardMaterial) surfaceLight.apply(material);
        }
        return;
      }
      if (materials.length === 0) return;
      for (const material of materials) {
        if (material instanceof THREE.MeshBasicMaterial && material.userData.translucent !== undefined) {
          translucent.push(material);
          lightSheet(material);
        }
      }
      // Glass and highlights let light through
      const opaque = materials.every((material) => !material.transparent);
      object.castShadow = opaque;
      object.receiveShadow = opaque;
      for (const material of materials) {
        // Both sides, as walls are open at the top without a roof, and light would otherwise pass down through them
        material.shadowSide = THREE.DoubleSide;
        if (!material.transparent) surfaceLight.apply(material);
        else if (material instanceof THREE.MeshStandardMaterial) applyHighlight(material);
      }
    });

  return {
    /**
     * Lights meshes added to the plan's geometry for a while, such as a roof drawn again as its handles are dragged,
     * without working out the light again: they are lit by the light worked out for the plan as it was.
     */
    addToPlan(added: THREE.Object3D) {
      prepare(added);
    },
    /** Sets the plan whose geometry is in the scene, after it has been added. */
    setPlan(next: Plan, nextGeometry: THREE.Object3D) {
      // Until there is a plan there is nothing to adapt to
      if (!geometry) adaptation = undefined;
      plan = next;
      geometry = nextGeometry;
      translucent = [];
      prepare(nextGeometry);
      const box = new THREE.Box3().setFromObject(nextGeometry);
      if (!box.isEmpty()) box.getBoundingSphere(bounds);
      bounds.radius = Math.max(bounds.radius, 5);
      apply();
    },
    update(next: LightingSettings) {
      const modeChanged = next.mode !== settings.mode;
      const lightChanged = changesLight(settings, next);
      settings = next;
      // Working out the light again would make dragging the exposure sluggish
      if (!lightChanged) return;
      if (modeChanged) setUpMode();
      apply();
    },
    /** Says that what is in view may have changed, so that an adapting exposure measures it again. */
    viewChanged() {
      changes++;
      measuredExposure = undefined;
    },
    /** Adapts the exposure, and how much the house is brightened, to the view. */
    beforeRender(camera: THREE.Camera, seconds: number) {
      if (settings.mode !== "realistic") {
        renderer.toneMappingExposure = 1;
        adaptation = undefined;
        return;
      }
      if (!this.finished) this.viewChanged();
      if (!roomLightShadows.step(renderer, workBudget)) {
        // A little more each frame, so that the view doesn't stop while it is worked out
        const progress = skyLight.step(renderer, workBudget);
        if (progress) onSkyProgress?.(progress.done, progress.milliseconds);
        skyUnfinished = progress !== undefined && progress.done < 1;
      }
      const position = camera.position;
      const inRoom = (index: number) => roomLux[index] + (settings.lightsOn ? 100 : 5);
      const outdoorLux = daylight.sunLux * 0.5 + daylight.skyLux + (settings.lightsOn ? 40 : 2);
      const jumped = position.distanceTo(lastPosition) > JUMP_METRES;
      lastPosition.copy(position);
      if (settings.autoExposure) {
        if (!adaptation || jumped) {
          // Until the view has been measured, what it was set to by hand, or else a first guess from the daylight
          // outdoors or the room's light on average
          const room = roomContaining(rooms, position);
          adaptation = createAdaptation(
            manual
              ? drawnExposure - settings.exposureStops
              : Math.log2((0.5 * Math.PI) / (room >= 0 ? inRoom(room) : outdoorLux)),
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
      const average = roomLux.reduce((sum, _, index) => sum + inRoom(index), 0) / Math.max(1, roomLux.length);
      surfaceLight.lift(
        roomLux.length === 0 ? 1 : Math.max(1, (outdoorLux * INDOOR_BOOST_OUTDOORS) / average) ** INDOOR_BOOST,
      );
    },
    /** Measures how bright the view is, once it has been drawn, for the exposure to adapt to. */
    afterRender() {
      if (settings.mode !== "realistic" || !adaptation) return;
      if (!measureDue()) return;
      const exposure = drawnExposure;
      const adapting = adaptation;
      const measuredChanges = changes;
      const measuring = meter.measure(renderer, daylight.background, (drawn) => {
        // How bright the view is in the scene, whatever it was drawn with
        const level = drawn - exposure;
        if (measureAtOnce > 0) {
          const before = adapting.exposure;
          adapting.see(level, "atOnce");
          // Measuring again would only say the same
          const same = adapting.exposure === before;
          measureAtOnce = same ? 0 : measureAtOnce - 1;
          if (same && measuredChanges === changes) settle = false;
        } else if (settle && !skyUnfinished && measuredChanges === changes) {
          settle = false;
          adapting.see(level, "settle");
        } else adapting.see(level);
      });
      if (!measuring) return;
      lastMeasuredTime = performance.now();
      beingMeasured = true;
      measuring.then((said) => {
        beingMeasured = false;
        if (measuredChanges !== changes) return;
        measuredExposure = exposure;
        saidNothing = !said;
      });
    },
    /** Whether the light has been worked out for the plan, so that the view won't change unless something does. */
    get finished() {
      return settings.mode !== "realistic" || (!!geometry && !skyLight.working && !roomLightShadows.working);
    },
    /**
     * Whether the view won't change unless something does: the light is worked out and an adapting exposure has settled
     * to the view as last drawn.
     */
    get settled() {
      if (!this.finished) return false;
      if (settings.mode !== "realistic" || !settings.autoExposure) return true;
      return (
        !!adaptation &&
        adaptation.settled &&
        measuredExposure === drawnExposure &&
        (saidNothing || (measureAtOnce === 0 && !settle))
      );
    },
    /**
     * Whether drawing the view again, from where it was last drawn, would draw it the same for now: it has settled, or
     * is only waiting to hear how bright it was drawn, or until it is time to measure that.
     */
    get idle() {
      return (
        this.settled ||
        (this.finished &&
          !!adaptation?.settled &&
          adaptation.exposure + settings.exposureStops === drawnExposure &&
          (beingMeasured || !measureDue()))
      );
    },
    /** What the view was last drawn with, in stops brighter than suits a living room by day. */
    get exposure() {
      return drawnExposure - LIVING_ROOM_EXPOSURE;
    },
    /** The colour of the sky, for the background, or undefined with simple lighting. */
    get background() {
      return settings.mode === "realistic" ? daylight.background : undefined;
    },
    dispose() {
      scene.remove(simple, ...realisticObjects);
      sun.shadow.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      surfaceLight.dispose();
      meter.dispose();
      roomLightShadows.dispose();
      skyLight.dispose();
    },
  };
};

export type Lighting = ReturnType<typeof createLighting>;
