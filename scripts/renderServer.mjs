// Keeps the render page open in a browser, so that views of a plan can be captured quickly with `pnpm render`:
// `pnpm render:serve`, left running. See docs/rendering.md.
//
// It serves the working tree with Vite's dev server, so a change to the code reloads the page and the next render shows
// it. Under WSL it draws on the GPU, through Mesa's D3D12 driver, in Chromium in a window off screen, as the GPU can't
// be reached headless there; with --software, or elsewhere, it draws in software (SwiftShader), headless. GPU and
// software images differ by a pixel at edges, so the visual tests keep to software.
//
// Requests are JSON over HTTP on 127.0.0.1: POST /render with { views: [...], out }, POST /sheet to put images side by
// side, GET /status, and POST /stop.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// RENDER_PORT moves both ports, so that another checkout can run its own render page at the same time
const VITE_PORT = Number(process.env.RENDER_PORT || 5190);
export const CONTROL_PORT = VITE_PORT + 1;
const software = process.argv.includes("--software") || !fs.existsSync("/dev/dxg");

const vite = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  logLevel: "warn",
  server: { host: "127.0.0.1", port: VITE_PORT, strictPort: true, open: false },
});
await vite.listen();

const browser = await chromium.launch(
  software
    ? {
        headless: true,
        args: [
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          "--force-color-profile=srgb",
        ],
      }
    : {
        headless: false,
        args: [
          "--use-angle=gl",
          "--ozone-platform=x11",
          "--window-position=-3000,0",
          // Or it barely draws while off screen
          "--disable-backgrounding-occluded-windows",
          "--disable-renderer-backgrounding",
          "--force-color-profile=srgb",
          "--ignore-gpu-blocklist",
        ],
        env: {
          ...process.env,
          DISPLAY: process.env.DISPLAY || ":0",
          GALLIUM_DRIVER: "d3d12",
          // The discrete GPU, where there is one; Mesa uses the default one otherwise
          MESA_D3D12_DEFAULT_ADAPTER_NAME: process.env.MESA_D3D12_DEFAULT_ADAPTER_NAME || "NVIDIA",
        },
      },
);
const context = await browser.newContext({
  viewport: { width: 1920, height: 1200 },
  deviceScaleFactor: 1,
  timezoneId: "Pacific/Auckland",
  locale: "en-NZ",
});
const page = await context.newPage();
// Each message once, as some repeat every time the light is worked out
const logged = new Set();
page.on("console", (message) => {
  const text = `[page ${message.type()}] ${message.text()}`;
  if ((message.type() === "error" || message.type() === "warning") && !logged.has(text)) {
    logged.add(text);
    console.log(text);
  }
});
page.on("pageerror", (error) => console.log("[page error]", error.message));
await page.goto(`http://127.0.0.1:${VITE_PORT}/render.html`);
const renderer = await page.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "no WebGL";
});
console.log(`Render page open, drawing with ${renderer}`);
if (!software && renderer.includes("SwiftShader"))
  console.log("The GPU wasn't reached, so it draws in software: is WSLg's display running?");

// Plans read so far, by file, kept until the file changes
const plans = new Map();
const readPlan = (file) => {
  const { mtimeMs } = fs.statSync(file);
  const key = `${file}@${mtimeMs}`;
  if (plans.get(file)?.key !== key) {
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    // In a folder beside the plan, as in its repository
    const textures = {};
    for (const { texture } of json.materials ?? []) {
      const picture = path.join(path.dirname(file), "textures", path.basename(texture.file));
      if (fs.existsSync(picture)) textures[texture.file] = fs.readFileSync(picture, "base64");
    }
    plans.set(file, { key, json, textures });
  }
  return plans.get(file);
};

/** Renders one view to a PNG file. A view is a RenderRequest (src/render/renderRequest.ts) with `planFile` for its plan. */
const render = async ({ planFile, file, ...view }) => {
  const plan = readPlan(planFile);
  // After a change to the code, the page reloads
  await page.waitForFunction(() => window.renderView !== undefined, undefined, { timeout: 120_000 });
  const { png, ...result } = await page.evaluate((request) => window.renderView(request), {
    ...view,
    planKey: plan.key,
    plan: plan.json,
    textures: plan.textures,
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // The 3D view's image comes from its canvas, as the browser's screenshots of it take ten seconds or more in software
  if (png) fs.writeFileSync(file, Buffer.from(png.slice(png.indexOf(",") + 1), "base64"));
  else await page.locator("#box").screenshot({ path: file });
  return { file, ...result };
};

/** Puts images side by side in rows, with their names above them, in one PNG file. */
const sheet = async ({ rows, file }) => {
  const sheetPage = await context.newPage();
  try {
    const image = (item) =>
      `<figure><figcaption>${item.label ?? ""}</figcaption><img src="data:image/png;base64,${fs
        .readFileSync(item.file)
        .toString("base64")}"></figure>`;
    await sheetPage.setContent(
      `<style>body{margin:0;background:#fff;font:14px sans-serif;display:inline-block}.row{display:flex}` +
        `figure{margin:4px}figcaption{padding:2px 0}img{display:block}</style>` +
        `<div id="sheet">${rows.map((row) => `<div class="row">${row.map(image).join("")}</div>`).join("")}</div>`,
    );
    await sheetPage.locator("#sheet").screenshot({ path: file });
  } finally {
    await sheetPage.close();
  }
  return { file };
};

// One request at a time, as there is one page
let queue = Promise.resolve();
const serialised = (work) => {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
};

const body = (request) =>
  new Promise((resolve, reject) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", () => {
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch (error) {
        reject(error);
      }
    });
  });

const stop = async () => {
  await browser.close().catch(() => {});
  await vite.close().catch(() => {});
  process.exit(0);
};

const control = http.createServer(async (request, response) => {
  const reply = (status, value) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(value));
  };
  try {
    if (request.method === "GET" && request.url === "/status") return reply(200, { renderer, software });
    if (request.method === "POST" && request.url === "/render") {
      const { views } = await body(request);
      const results = await serialised(async () => {
        const done = [];
        for (const view of views) done.push(await render(view));
        return done;
      });
      return reply(200, { results });
    }
    if (request.method === "POST" && request.url === "/sheet")
      return reply(200, await serialised(async () => sheet(await body(request))));
    if (request.method === "POST" && request.url === "/stop") {
      reply(200, { stopping: true });
      return void setTimeout(stop, 100);
    }
    reply(404, { error: "Unknown request" });
  } catch (error) {
    reply(500, { error: error instanceof Error ? error.message : String(error) });
  }
});
control.listen(CONTROL_PORT, "127.0.0.1", () => console.log(`Taking requests on http://127.0.0.1:${CONTROL_PORT}`));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
