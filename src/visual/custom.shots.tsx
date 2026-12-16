// Custom shots, listed in a JSON file given to `pnpm shots`: see docs/visual-tests.md.
import { inject, test } from "vitest";
import { CAMERA_VERTICAL_FOV_DEGREES, horizontalFov } from "../graphics3d/camera";
import type { LayerVisibility } from "../gui/layerVisibility";
import { parseViewLocation } from "../gui/viewLocation";
import {
  cameraLooking,
  cladTestPlan,
  HEIGHT,
  lightingAt,
  show2D,
  show3D,
  snap,
  testPlanWith,
  WIDTH,
  type Size,
} from "./harness";

type Point = [number, number, number];

/** One shot, of the 3D view unless `view` is "2d". */
export type ShotSpec = {
  /** The image's file name, without .png. */
  name: string;
  view?: "2d" | "3d";
  /** Width and height in pixels, by default 640×400 as in the tests. */
  size?: Size;
  /** Layers to show or hide, as in the Layers panel (`LayerVisibility`); the rest are on, as in the tests. */
  layers?: Partial<LayerVisibility>;
  /** Clads the outside walls in weatherboards, as the realistic tests do. */
  clad?: boolean;

  /** 3D: an address copied from the app, or the part after its #, whose 3D camera to use. */
  address?: string;
  /** 3D: or a camera at `from` looking at `to`, in metres (x and z are the plan's x and y, y is up). */
  from?: Point;
  to?: Point;
  /** 3D: "simple" (the default) or "realistic" lighting. */
  lighting?: "simple" | "realistic";
  /** 3D, realistic: the time, as an ISO date and time, by default 2pm on 12 December 2026 in New Zealand. */
  time?: string;
  lightsOn?: boolean;
  /** 3D, realistic: the exposure in stops, as automatic exposure would change over time. */
  stops?: number;

  /** 2D: the level's number, by default 0. */
  level?: number;
  /** 2D: zooms in by `factor` about a point `x`, `y` pixels into the view. */
  zoom?: { x: number; y: number; factor: number };
};

const specs = JSON.parse(inject("shotSpecs") || "[]") as ShotSpec[];

for (const spec of specs) {
  test(spec.name, async () => {
    const size: Size = spec.size ?? [WIDTH, HEIGHT];
    const plan = spec.clad ? cladTestPlan() : testPlanWith();
    if (spec.view === "2d") {
      await snap(await show2D({ plan, level: spec.level ?? 0, layers: spec.layers, zoom: spec.zoom, size }), spec.name);
      return;
    }
    const fov = horizontalFov(CAMERA_VERTICAL_FOV_DEGREES, size[0] / size[1]);
    const pose = spec.address ? parseViewLocation(spec.address.replace(/^[^#]*#?/, "")).camera : undefined;
    if (!pose && !(spec.from && spec.to))
      throw new Error(`${spec.name}: needs an address with a 3D camera, or from and to`);
    const camera = pose ? { ...pose, horizontalFov: fov } : cameraLooking(spec.from!, spec.to!, fov);
    const lighting = lightingAt(spec.lighting ?? "simple", spec.time ? new Date(spec.time) : undefined, {
      lightsOn: spec.lightsOn,
      stops: spec.stops,
    });
    await snap(await show3D({ plan, camera, lighting, layers: spec.layers, size }), spec.name);
  });
}
