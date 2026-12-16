// Mounts the 2D and 3D views of a plan at a fixed size for the screenshot tests. See docs/visual-tests.md.
import "@fontsource/ibm-plex-sans/400.css";
import "../index.css";
import "../App.css";
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, expect, inject } from "vitest";
import { page } from "vitest/browser";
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

declare module "vitest" {
  export interface ProvidedContext {
    /** Where to save shots instead of comparing them with the references (`pnpm shots`, docs/visual-tests.md). */
    shotsDir: string;
    /** The custom shots to take, and the plan for them as JSON, if not the test plan. */
    shotSpecs: string;
    shotPlan: string;
  }
}

/** Compares the element with its reference image, or when taking shots, saves it as `name`.png. */
export const snap = async (element: Element, name: string) => {
  const dir = inject("shotsDir");
  if (dir) await page.screenshot({ element, path: `${dir}/${name}.png`, save: true });
  else await expect.element(page.elementLocator(element)).toMatchScreenshot(name);
};

/** The test plan, or the plan shots are being taken of, with any changes made to its JSON, such as cladding. */
export const testPlanWith = (change: (json: JsonPlan) => void = () => {}) => {
  // When taking shots of another plan, it stands in for the test plan
  const shotPlan = inject("shotPlan");
  const json = (shotPlan ? JSON.parse(shotPlan) : structuredClone(testPlan)) as JsonPlan;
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

/** Shows the element in a box of the size, replacing what was shown before, and returns the box. */
const show = async (plan: Plan, element: ReactNode, [width, height]: Size = [WIDTH, HEIGHT]) => {
  root?.unmount();
  document.body.replaceChildren();
  document.body.style.margin = "0";
  const box = document.createElement("div");
  box.style.cssText = `position: relative; width: ${width}px; height: ${height}px; display: flex; overflow: hidden`;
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

/** A view's width and height in pixels: by default those of the tests' views. */
export type Size = [number, number];

export type View2D = {
  plan: Plan;
  level: number;
  layers?: Partial<LayerVisibility>;
  selection?: SelectionState;
  /** Zooms in by this factor about a point in the box, as the mouse wheel does. */
  zoom?: { x: number; y: number; factor: number };
  size?: Size;
};

/** Shows the 2D plan of a level, fitted to the box, and returns its canvas. */
export const show2D = async ({ plan, level, layers, selection = noSelection, zoom, size }: View2D) => {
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
      editPlan: new PlanEditor(plan, ignore),
      version: 0,
      onPlaceCamera: ignore,
    }),
    size,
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
export const cameraLooking = (
  from: [number, number, number],
  to: [number, number, number],
  horizontalFov = DEFAULT_HORIZONTAL_FOV,
): CameraState => {
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  return {
    x: from[0],
    y: from[1],
    z: from[2],
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
    horizontalFov,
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

export type View3D = {
  plan: Plan;
  camera: CameraState;
  lighting: LightingSettings;
  layers?: Partial<LayerVisibility>;
  size?: Size;
};

/** Shows the 3D view and returns its canvas once the plan and its light are drawn. */
export const show3D = async ({ plan, camera, lighting, layers, size }: View3D) => {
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
      showSkirting: shown.skirting && shown.wallLinings,
      showCornices: shown.cornices && shown.wallLinings && shown.ceilings,
      // Drawing in software is slow, so the light is worked out in big steps rather than a little each frame
      lightingWorkBudget: 500,
    }),
    size,
  );
  const canvas = box.querySelector("canvas")!;
  // The lighting panel's button isn't part of what is tested
  box.querySelectorAll<HTMLElement>("button, .lighting-panel").forEach((element) => (element.style.display = "none"));
  await expect.poll(() => canvas.dataset.lighting, { timeout: 150_000, interval: 250 }).toBe("finished");
  return canvas;
};
