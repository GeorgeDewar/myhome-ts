// Captures views of a plan with the render page that `pnpm render:serve` keeps open: `pnpm render [options] view...`.
// See docs/rendering.md.
//
// Each view is written like the part of the app's address after `#`, so a link copied from the app works as it is:
//   view=3d&3d=20.05,4.42,21.31,54.18,-9.63     the 3D camera, as in the address: x, y, z, yaw and pitch in degrees
//   view=2d&2d=16.1,14.57,112.9&level=House:0   the 2D plan's middle in metres, its pixels per metre, and the level
// and these can be added:
//   name=lounge          the image's file name, without .png
//   layers=-roofs,+joists  layers to hide or show, by their ids in src/gui/layerVisibility.ts
//   light=simple         or realistic, the default
//   time=09:30           or an ISO date and time; the default is 2026-12-12T14:00:00+13:00, as in the visual tests
//   lights=on            room lights
//   stops=-2             a fixed exposure, in stops; otherwise it adapts to the view, as in the app
//   size=800x500         instead of --size
//
// Options: --plan <file> (default the test plan), --out <folder> (default .renders), --size <width>x<height> (default
// 640x400), --sheet <file> to put the images side by side as well, --columns <n> for the sheet (default 2), --status,
// and --stop to close the render page.
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// RENDER_PORT as given to the render page, if it was
const CONTROL = `http://127.0.0.1:${Number(process.env.RENDER_PORT || 5190) + 1}`;
const DEFAULT_DATE = "2026-12-12";
const DEFAULT_TIME = "14:00:00";
const DEFAULT_OFFSET = "+13:00";

const args = process.argv.slice(2);
const options = {
  plan: path.join(root, "src/testData/McKeefry.json"),
  out: path.join(root, ".renders"),
  size: "640x400",
  columns: "2",
};
const views = [];
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  if (arg === "--status" || arg === "--stop") options[arg.slice(2)] = true;
  else if (arg.startsWith("--")) options[arg.slice(2)] = args[++index];
  else views.push(arg);
}

const call = async (route, value) => {
  let response;
  try {
    response = await fetch(`${CONTROL}${route}`, {
      method: value === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json" },
      body: value === undefined ? undefined : JSON.stringify(value),
    });
  } catch {
    console.error("The render page isn't open: start it with `pnpm render:serve`, and leave it running.");
    process.exit(1);
  }
  const result = await response.json();
  if (!response.ok) {
    console.error(`Render failed: ${result.error}`);
    process.exit(1);
  }
  return result;
};

if (options.status) {
  console.log(await call("/status"));
  process.exit(0);
}
if (options.stop) {
  await call("/stop", {});
  console.log("Render page closed");
  process.exit(0);
}
if (views.length === 0) {
  console.error("Give at least one view, such as 'view=3d&3d=20,4,21,54,-9&name=garage' or a link from the app.");
  process.exit(1);
}

const numbers = (text, count, what) => {
  const values = text.split(",").map(Number);
  if (values.length !== count || !values.every(Number.isFinite))
    throw new Error(`${what} needs ${count} numbers: ${text}`);
  return values;
};
const radians = (degrees) => (degrees * Math.PI) / 180;
const sized = (text) => {
  const [width, height] = text.split("x").map(Number);
  if (!(width > 0 && height > 0)) throw new Error(`A size is <width>x<height>: ${text}`);
  return { width, height };
};

/** Reads a view, written like the app's address after `#`, into a request for the render server. */
const parse = (text, index) => {
  const params = new URLSearchParams(text.includes("#") ? text.slice(text.indexOf("#") + 1) : text);
  const camera = params.get("3d");
  const plan2D = params.get("2d");
  const kind = params.get("view") ?? (camera ? "3d" : plan2D ? "2d" : "3d");
  if (kind !== "2d" && kind !== "3d") throw new Error(`view is 2d or 3d: ${kind}`);
  const view = {
    planFile: path.resolve(options.plan),
    kind,
    ...sized(params.get("size") ?? options.size),
    layers: {},
    lighting: { mode: params.get("light") ?? "realistic", lightsOn: params.get("lights") === "on" },
  };
  if (!["simple", "realistic"].includes(view.lighting.mode)) throw new Error(`light is simple or realistic`);
  const level = params.get("level");
  if (level) {
    const colon = level.lastIndexOf(":");
    view.level = { building: level.slice(0, colon), level: Number(level.slice(colon + 1)) };
  }
  if (camera) {
    const [x, y, z, yaw, pitch] = numbers(camera, 5, "3d");
    view.camera = { x, y, z, yaw: radians(yaw), pitch: radians(pitch) };
  }
  if (plan2D) {
    const [x, y, scale] = numbers(plan2D, 3, "2d");
    view.plan2D = { x, y, scale };
  }
  for (const item of (params.get("layers") ?? "").split(",").filter(Boolean)) {
    const hide = item.startsWith("-");
    // A + in an address stands for a space
    view.layers[item.replace(/^[+ -]/, "")] = !hide;
  }
  const time = params.get("time");
  view.lighting.date = !time
    ? `${DEFAULT_DATE}T${DEFAULT_TIME}${DEFAULT_OFFSET}`
    : /^\d{1,2}:\d{2}$/.test(time)
      ? `${DEFAULT_DATE}T${time.padStart(5, "0")}:00${DEFAULT_OFFSET}`
      : time;
  if (Number.isNaN(new Date(view.lighting.date).getTime())) throw new Error(`Not a time: ${time}`);
  const stops = params.get("stops");
  if (stops !== null) view.lighting.stops = Number(stops);
  view.file = path.resolve(options.out, `${params.get("name") ?? `view-${index + 1}`}.png`);
  return view;
};

let requests;
try {
  requests = views.map(parse);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const started = performance.now();
const { results } = await call("/render", { views: requests });
for (const result of results) console.log(`${result.file} (${(result.milliseconds / 1000).toFixed(1)} s)`);
if (options.sheet) {
  const columns = Math.max(1, Number(options.columns));
  const items = results.map((result) => ({ file: result.file, label: path.basename(result.file, ".png") }));
  const rows = [];
  for (let index = 0; index < items.length; index += columns) rows.push(items.slice(index, index + columns));
  const { file } = await call("/sheet", { rows, file: path.resolve(options.sheet) });
  console.log(file);
}
console.log(`${((performance.now() - started) / 1000).toFixed(1)} s in all`);
