// Mounts the 2D and 3D views of a plan at a fixed size for the screenshot tests. See docs/visual-tests.md.
import "@fontsource/ibm-plex-sans/400.css";
import "../index.css";
import "../App.css";
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, expect } from "vitest";
import { PlanContext } from "../context/PlanContext";
import { PlanView2D } from "../graphics2d/PlanView2D";
import { PlanView3D } from "../graphics3d/PlanView3D";
import { DEFAULT_HORIZONTAL_FOV, type CameraState } from "../graphics3d/camera";
import { initialLightingSettings, type LightingSettings } from "../graphics3d/lighting/lightingSettings";
import type { LayerVisibility } from "../gui/layerVisibility";
import { noSelection, type SelectionState } from "../gui/selection";
import type { JsonPlan } from "../model/json/Document";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { textureFiles } from "../model/textureFiles";
import { samplePlans } from "../storage/samplePlans";
import testPlan from "../testData/McKeefry.json";

const textures = samplePlans[0].loadTextures();
textureFiles.setSource(async (name) => (await textures).get(name));

export const WIDTH = 640;
export const HEIGHT = 400;

/** The test plan, one for all the tests in a file, so that the 3D view keeps its geometry and light between them. */
export const plan = Plan.fromJson(testPlan as unknown as JsonPlan);

export const allLayers: LayerVisibility = {
  fences: true,
  normalWalls: true,
  virtualWalls: false,
  atticWalls: false,
  roofEdges: false,
  wallLinings: true,
  wallCladding: true,
  roomLabels: true,
  measurements: true,
  angles: false,
  lights: true,
  doors: true,
  compass: true,
  camera: false,
  floorCoverings: true,
  ceilings: true,
  floorStructures: true,
  skirting: true,
  cornices: true,
  roofs: true,
  roofFraming: true,
  trusses: false,
  joists: false,
  decking: true,
};

let root: Root | undefined;
let box: HTMLElement | undefined;
// Releases the view's WebGL context and its timers, so that the run can end
afterAll(() => {
  root?.unmount();
  root = undefined;
});

const frames = async (count: number) => {
  for (let index = 0; index < count; index++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/**
 * Shows the element in a box of the fixed size, and returns the box once it is shown. An element of the same type and
 * key as the last one updates it, rather than replacing it.
 */
const show = async (element: ReactNode) => {
  if (!root || !box) {
    document.body.style.margin = "0";
    box = document.createElement("div");
    box.style.cssText = `position: relative; width: ${WIDTH}px; height: ${HEIGHT}px; display: flex; overflow: hidden`;
    document.body.appendChild(box);
    // Before drawing, as the 2D plan doesn't draw its labels again once the font arrives. The font's styles may not
    // be in the page yet, when loading it finds nothing to load.
    await expect.poll(async () => (await document.fonts.load('16px "IBM Plex Sans"')).length).toBeGreaterThan(0);
    await document.fonts.ready;
    root = createRoot(box);
  }
  // Straight away, with its effects, so that what is drawn from now on is this element
  flushSync(() => root!.render(createElement(PlanContext.Provider, { value: plan }, element)));
  return box;
};

const ignore = () => {};

/** Off by default in the 2D plan, and they would cover much of it at this size. */
const plainPlan: Partial<LayerVisibility> = { measurements: false, floorCoverings: false, lights: false };

let views2D = 0;

export type View2D = {
  level: number;
  layers?: Partial<LayerVisibility>;
  selection?: SelectionState;
  /** Zooms in by this factor about a point in the box, as the mouse wheel does. */
  zoom?: { x: number; y: number; factor: number };
};

/** Shows the 2D plan of a level, fitted to the box, and returns its canvas. */
export const show2D = async ({ level, layers, selection = noSelection, zoom }: View2D) => {
  const box = await show(
    createElement(PlanView2D, {
      // A new view each time, as a view keeps where it was zoomed to
      key: views2D++,
      level,
      layerVisibility: { ...allLayers, ...plainPlan, ...layers },
      onStatusChange: ignore,
      selection,
      onSelectionChange: ignore,
      onToggleRoom: ignore,
      onToggleOpening: ignore,
      onEdit: ignore,
      onContextMenu: () => false,
      onDrawLine: () => false,
      onPlaceOpening: () => false,
      editPlan: new PlanEditor(plan, ignore),
      version: 0,
      onPlaceCamera: ignore,
    }),
  );
  const canvas = box.querySelector("canvas")!;
  // Fitted to the box once its size is known
  await frames(5);
  if (zoom) {
    // Each notch of the wheel zooms by a fixed step, so this is as close as whole notches come
    const bounds = canvas.getBoundingClientRect();
    let factor = 1;
    while (factor < zoom.factor) {
      canvas.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -100,
          clientX: bounds.left + zoom.x,
          clientY: bounds.top + zoom.y,
          bubbles: true,
          cancelable: true,
        }),
      );
      factor *= 1.1;
    }
  }
  return canvas;
};

/** A camera at `from` looking at `to`, in world metres (x and z are the plan's x and y, y is up). */
export const cameraLooking = (from: [number, number, number], to: [number, number, number]): CameraState => {
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  return {
    x: from[0],
    y: from[1],
    z: from[2],
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
    horizontalFov: DEFAULT_HORIZONTAL_FOV,
  };
};

// With automatic exposure, as in the app, so that the tests catch it going wrong
const lighting = (changes: Partial<LightingSettings>): LightingSettings => ({
  ...initialLightingSettings(),
  autoExposure: true,
  // As fast as it can, as it takes many frames otherwise, each of which takes a second or more in software
  adaptSeconds: 0.01,
  ...changes,
});

export const simpleLighting = lighting({ mode: "simple" });

/** Realistic lighting on a summer morning. */
export const dayLighting = lighting({
  mode: "realistic",
  date: new Date("2026-12-12T09:00:00+13:00"),
  lightsOn: false,
});

/** Realistic lighting at night with the room lights on. */
export const nightLighting = lighting({
  mode: "realistic",
  date: new Date("2026-12-12T23:00:00+13:00"),
  lightsOn: true,
});

export type View3D = { camera: CameraState; lighting: LightingSettings; layers?: Partial<LayerVisibility> };

/**
 * Shows the 3D view and returns a still copy of its canvas once the plan and its light are drawn. The view stays open
 * between tests, so that its light, which takes most of the time, is worked out again only when the layers change.
 * Realistic views should be more than 3m from the one before, as from nearer the exposure is kept unless the view is
 * much brighter or darker, and so would depend on which tests ran before.
 */
export const show3D = async ({ camera, lighting, layers }: View3D) => {
  const shown = { ...allLayers, ...layers };
  const box = await show(
    createElement(PlanView3D, {
      camera,
      onCameraChange: ignore,
      onStatusChange: ignore,
      selection: noSelection,
      onSelectionChange: ignore,
      onToggleRoom: ignore,
      onToggleOpening: ignore,
      onEdit: ignore,
      onContextMenu: () => false,
      lightingSettings: lighting,
      onLightingSettingsChange: ignore,
      version: 0,
      showWallLinings: shown.wallLinings,
      showWallCladding: shown.wallCladding,
      showCeilings: shown.ceilings,
      showFloorStructures: shown.floorStructures,
      showDecking: shown.decking,
      showSkirting: shown.skirting && shown.wallLinings,
      showCornices: shown.cornices && shown.wallLinings && shown.ceilings,
      showFloorCoverings: shown.floorCoverings && shown.decking && shown.floorStructures,
      showRoofs: shown.roofs,
      showRoofFraming: shown.roofFraming,
      showLights: shown.lights,
      // Drawing in software is slow, so the light is worked out in big steps rather than a little each frame
      lightingWorkBudget: 500,
    }),
  );
  const canvas = box.querySelector("canvas")!;
  // The lighting panel's button isn't part of what is tested
  box.querySelectorAll<HTMLElement>("button, .lighting-panel").forEach((element) => (element.style.display = "none"));
  return stillCopy(canvas);
};

/** Has the 3D view draw a frame, which it otherwise does only when something changes, and waits for it. */
const nextDrawn = (canvas: HTMLCanvasElement, onDrawn = () => {}) =>
  new Promise<void>((resolve) => {
    const drawn = () => {
      onDrawn();
      resolve();
    };
    canvas.addEventListener("drawn", drawn, { once: true });
    canvas.dispatchEvent(new Event("redraw"));
  });

let lastCopy: HTMLCanvasElement | undefined;

/**
 * A still copy of the 3D view, over the top of it, once its light is worked out and its exposure has settled. The browser's screenshots of the view
 * itself are slow in software, as they wait for frames that each take seconds.
 */
const stillCopy = async (canvas: HTMLCanvasElement) => {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.style.cssText = "position: absolute; left: 0; top: 0";
  // Whether it is finished is known only from a frame drawn since the view was last changed
  await nextDrawn(canvas);
  while (canvas.dataset.lighting !== "finished" || canvas.dataset.textures === "loading") await frames(1);
  // Copied as soon as it is drawn, as what is drawn is kept only until it is shown. Only this one frame, as copying each
  // one while the light is worked out is slow.
  await nextDrawn(canvas, () => copy.getContext("2d")!.drawImage(canvas, 0, 0));
  lastCopy?.remove();
  lastCopy = copy;
  document.body.appendChild(copy);
  return copy;
};
