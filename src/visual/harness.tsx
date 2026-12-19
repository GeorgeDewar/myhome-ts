// Mounts the 2D and 3D views of a plan at a fixed size for the screenshot tests. See docs/visual-tests.md.
import "@fontsource/ibm-plex-sans/400.css";
import "../index.css";
import "../App.css";
import { createElement, type ReactNode } from "react";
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
import testPlan from "../testData/McKeefry.json";

export const WIDTH = 640;
export const HEIGHT = 400;

/** The test plan, with any changes made to its JSON, such as cladding. */
export const testPlanWith = (change: (json: JsonPlan) => void = () => {}) => {
  const json = structuredClone(testPlan) as unknown as JsonPlan;
  change(json);
  return Plan.fromJson(json);
};

/** The test plan clad in weatherboards, as walls are otherwise open between their studs to the outside. */
export const cladTestPlan = () =>
  testPlanWith((json) => {
    json.defaults ??= {};
    json.defaults.exteriorWall = { ...json.defaults.exteriorWall, cladding: { type: "weatherboard" } };
  });

export const allLayers: LayerVisibility = {
  fences: true,
  normalWalls: true,
  virtualWalls: false,
  atticWalls: false,
  wallLinings: true,
  wallCladding: true,
  roomLabels: true,
  doors: true,
  compass: true,
  camera: false,
  ceilings: true,
  floorStructures: true,
  skirting: true,
  cornices: true,
  roofs: true,
  joists: false,
  decking: true,
};

let root: Root | undefined;
// Releases the last view's WebGL context and its timers, so that the run can end
afterAll(() => {
  root?.unmount();
  root = undefined;
});

const frames = async (count: number) => {
  for (let index = 0; index < count; index++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/** Shows the element in a box of the fixed size, replacing what was shown before, and returns the box. */
const show = async (plan: Plan, element: ReactNode) => {
  root?.unmount();
  document.body.replaceChildren();
  document.body.style.margin = "0";
  const box = document.createElement("div");
  box.style.cssText = `position: relative; width: ${WIDTH}px; height: ${HEIGHT}px; display: flex; overflow: hidden`;
  document.body.appendChild(box);
  // Before drawing, as the 2D plan doesn't draw its labels again once the font arrives. The font's styles may not be
  // in the page yet, when loading it finds nothing to load.
  await expect.poll(async () => (await document.fonts.load('16px "IBM Plex Sans"')).length).toBeGreaterThan(0);
  await document.fonts.ready;
  root = createRoot(box);
  root.render(createElement(PlanContext.Provider, { value: plan }, element));
  await frames(2);
  return box;
};

const ignore = () => {};

export type View2D = {
  plan: Plan;
  level: number;
  layers?: Partial<LayerVisibility>;
  selection?: SelectionState;
  /** Zooms in by this factor about a point in the box, as the mouse wheel does. */
  zoom?: { x: number; y: number; factor: number };
};

/** Shows the 2D plan of a level, fitted to the box, and returns its canvas. */
export const show2D = async ({ plan, level, layers, selection = noSelection, zoom }: View2D) => {
  const box = await show(
    plan,
    createElement(PlanView2D, {
      level,
      layerVisibility: { ...allLayers, ...layers },
      onStatusChange: ignore,
      selection,
      onSelectionChange: ignore,
      onToggleRoom: ignore,
      onToggleOpening: ignore,
      onEdit: ignore,
      onContextMenu: () => false,
      onDrawLine: () => false,
      onPlaceOpening: () => false,
      onPlaceRoom: () => false,
      editPlan: new PlanEditor(plan, ignore),
      version: 0,
      onPlaceCamera: ignore,
    }),
  );
  const canvas = box.querySelector("canvas")!;
  // Fitted to the box once its size is known
  await frames(3);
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

/** Simple lighting, or realistic lighting at a time with a fixed exposure, as the automatic one changes over time. */
export const lightingAt = (
  mode: "simple" | "realistic",
  date = new Date("2026-12-12T14:00:00+13:00"),
  { lightsOn = false, stops = 0 }: { lightsOn?: boolean; stops?: number } = {},
): LightingSettings => ({
  ...initialLightingSettings(),
  mode,
  date,
  lightsOn,
  autoExposure: false,
  manualStops: stops,
});

export type View3D = { plan: Plan; camera: CameraState; lighting: LightingSettings; layers?: Partial<LayerVisibility> };

/** Shows the 3D view and returns a still copy of its canvas once the plan and its light are drawn. */
export const show3D = async ({ plan, camera, lighting, layers }: View3D) => {
  const shown = { ...allLayers, ...layers };
  const box = await show(
    plan,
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
      showRoofs: shown.roofs,
      // Drawing in software is slow, so the light is worked out in big steps rather than a little each frame
      lightingWorkBudget: 500,
    }),
  );
  const canvas = box.querySelector("canvas")!;
  // The lighting panel's button isn't part of what is tested
  box.querySelectorAll<HTMLElement>("button, .lighting-panel").forEach((element) => (element.style.display = "none"));
  // CI's runners draw about four times slower than a desktop, and the slowest realistic views take minutes there
  await expect.poll(() => canvas.dataset.lighting, { timeout: 420_000, interval: 250 }).toBe("finished");
  return stillCopy(box, canvas);
};

/**
 * Replaces the 3D view with a still copy of its next frame. The view draws every frame, and in software each frame
 * with realistic lighting takes seconds and they queue up, so the browser's screenshots of the live view, which need
 * two frames the same, took 10 to 20 seconds; a still copy is screenshotted at once.
 */
const stillCopy = async (box: HTMLElement, canvas: HTMLCanvasElement) => {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  // Copied as soon as the next frame is drawn, as what is drawn is kept only until it is shown
  const copied = new Promise((resolve) =>
    canvas.addEventListener(
      "drawn",
      () => {
        copy.getContext("2d")!.drawImage(canvas, 0, 0);
        resolve(undefined);
      },
      { once: true },
    ),
  );
  // In case the view draws only when something changes
  canvas.dispatchEvent(new Event("redraw"));
  await copied;
  root?.unmount();
  root = undefined;
  box.replaceChildren(copy);
  return copy;
};
