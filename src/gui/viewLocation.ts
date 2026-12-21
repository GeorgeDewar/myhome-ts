import type { CameraPose } from "../graphics3d/camera";
import type { LevelPath } from "./targetPaths";

/** Where the 2D plan is looking: the plan point at the middle of the view, in metres, and pixels per metre. */
export type PlanView2DPosition = { x: number; y: number; scale: number };

/**
 * What the address keeps after `#`, so that a discarded tab, a link or a bookmark opens the plan where it was:
 * the plan open, the view shown, the floor and both views' positions.
 */
export type ViewLocation = {
  /**
   * Which plan, such as `github:owner/name`, or `browser:` or `file:` and an ID (`planAddress`), or `sample:` and
   * the ID of a sample plan, which opens a new copy of it.
   */
  plan?: string;
  view?: "2d" | "3d";
  level?: LevelPath;
  camera?: CameraPose;
  plan2D?: PlanView2DPosition;
};

const PLAN_ADDRESS = /^(github|browser|file|sample):./;

const degrees = (radians: number) => (radians * 180) / Math.PI;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

// Millimetres and hundredths of a degree are close enough, and keep the address short
const fixed = (value: number, digits: number) => String(Number(value.toFixed(digits)));

const numbers = (text: string | null, count: number): number[] | undefined => {
  if (text === null) return undefined;
  const values = text.split(",").map(Number);
  return values.length === count && values.every(Number.isFinite) ? values : undefined;
};

/** Reads the part of the address after `#`, ignoring anything it doesn't recognise. */
export function parseViewLocation(hash: string): ViewLocation {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const location: ViewLocation = {};
  const plan = params.get("plan");
  if (plan && PLAN_ADDRESS.test(plan)) location.plan = plan;
  const view = params.get("view");
  if (view === "2d" || view === "3d") location.view = view;
  // Building names may contain colons, so the level number is after the last
  const level = params.get("level");
  const colon = level?.lastIndexOf(":") ?? -1;
  if (level && colon > 0) {
    const number = Number(level.slice(colon + 1));
    if (level.slice(colon + 1) !== "" && Number.isInteger(number))
      location.level = { building: level.slice(0, colon), level: number };
  }
  const camera = numbers(params.get("3d"), 5);
  if (camera) {
    const [x, y, z, yaw, pitch] = camera;
    location.camera = { x, y, z, yaw: radians(yaw), pitch: radians(pitch) };
  }
  const plan2D = numbers(params.get("2d"), 3);
  if (plan2D && plan2D[2] > 0) location.plan2D = { x: plan2D[0], y: plan2D[1], scale: plan2D[2] };
  return location;
}

// Slashes, colons and commas are allowed after `#`, and read better left as they are
const encode = (value: string) =>
  encodeURIComponent(value).replace(/%2F/gi, "/").replace(/%3A/gi, ":").replace(/%2C/gi, ",");

/** Writes a location as the part of the address after `#`, or an empty string if there is nothing to keep. */
export function formatViewLocation(location: ViewLocation): string {
  const parts: [string, string][] = [];
  if (location.plan) parts.push(["plan", location.plan]);
  if (location.view) parts.push(["view", location.view]);
  if (location.level) parts.push(["level", `${location.level.building}:${location.level.level}`]);
  const { camera, plan2D } = location;
  if (camera)
    parts.push([
      "3d",
      [
        fixed(camera.x, 3),
        fixed(camera.y, 3),
        fixed(camera.z, 3),
        fixed(degrees(camera.yaw), 2),
        fixed(degrees(camera.pitch), 2),
      ].join(","),
    ]);
  if (plan2D)
    parts.push(["2d", [fixed(plan2D.x, 3), fixed(plan2D.y, 3), String(Number(plan2D.scale.toPrecision(4)))].join(",")]);
  return parts.length ? `#${parts.map(([name, value]) => `${name}=${encode(value)}`).join("&")}` : "";
}
