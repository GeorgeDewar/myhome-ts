// Measures the 3D view in a real browser, for comparing changes on one machine: `pnpm perf:3d:browser`.
//
// Serves the build in dist/ (or the folder given as an argument), opens it in headless Chromium, loads the test plan and switches to the 3D view several
// times, timing each switch to the third frame drawn. It then profiles the 3D view drawing frames from where the view
// starts, reporting how often frames come and how much JavaScript each takes. The times are only comparable with other
// runs on the same machine and with the same renderer, not with a phone.
//
// Under WSL, Chromium draws on the GPU through Mesa's D3D12 driver, which needs WSLg's display (DISPLAY) even when
// headless; set MESA_D3D12_DEFAULT_ADAPTER_NAME (for example to NVIDIA) to choose between GPUs. Elsewhere, or with
// --software, it draws in software (SwiftShader), which is much slower. It prints the renderer it used.
//
// Needs a Chromium headless shell. It uses CHROME_PATH, or else the newest one Playwright has downloaded to
// ~/.cache/ms-playwright (for example by `pnpm dlx playwright install chromium-headless-shell`).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const SWITCHES = 5;
const FRAMES = 120;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const planFile = path.join(root, "src/testData/McKeefry.json");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const software = process.argv.includes("--software");
const wsl = fs.existsSync("/dev/dxg");

/** The flags and environment to draw with: the GPU under WSL, else software. */
const renderer = () =>
  wsl && !software
    ? { flags: ["--use-angle=gl"], env: { ...process.env, GALLIUM_DRIVER: "d3d12" } }
    : { flags: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], env: process.env };

const findChrome = () => {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = path.join(os.homedir(), ".cache/ms-playwright");
  const shells = fs.existsSync(cache)
    ? fs
        .readdirSync(cache)
        .filter((name) => name.startsWith("chromium_headless_shell-"))
        .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
        .map((name) => path.join(cache, name, "chrome-linux/headless_shell"))
        .filter((file) => fs.existsSync(file))
    : [];
  if (shells.length === 0) throw new Error("No Chromium headless shell found; set CHROME_PATH.");
  return shells[0];
};

/** Starts Chromium with the DevTools protocol, returning a way to send it commands. */
const startChrome = async (url) => {
  const port = 9400 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "myhome-perf-"));
  const { flags, env } = renderer();
  const chrome = spawn(
    findChrome(),
    [
      "--no-sandbox",
      ...flags,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--window-size=1280,800",
      "about:blank",
    ],
    { stdio: "ignore", env },
  );
  let target;
  for (let attempt = 0; attempt < 50 && !target; attempt++) {
    await sleep(200);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = targets.find((candidate) => candidate.type === "page");
    } catch {
      // Not listening yet
    }
  }
  if (!target) throw new Error("Chromium didn't start.");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id === undefined) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? expression);
    return result.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  const close = () => {
    socket.close();
    chrome.kill();
    fs.rmSync(profile, { recursive: true, force: true });
  };
  return { send, evaluate, close };
};

/** Presses a view tab with the mouse, as its tabs activate on pressing rather than clicking. */
const pressTab = async (browser, label) => {
  const [x, y] = await browser.evaluate(`(() => {
    const tab = [...document.querySelectorAll(".view-tab")].find((element) => element.textContent.includes(${JSON.stringify(label)}));
    const box = tab.getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await browser.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
};

/** Switches to the 3D view, returning the milliseconds until the third frame after its canvas appears. */
const timeSwitch = async (browser) => {
  await browser.evaluate(`(() => {
    window.__perf = { start: performance.now() };
    const wait = () => {
      if (!document.querySelector("canvas.plan-view-3d")) return requestAnimationFrame(wait);
      let frames = 0;
      const frame = () => (++frames < 3 ? requestAnimationFrame(frame) : (window.__perf.end = performance.now()));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(wait);
  })()`);
  await pressTab(browser, "3D");
  for (let attempt = 0; attempt < 300; attempt++) {
    const elapsed = await browser.evaluate("window.__perf.end && window.__perf.end - window.__perf.start");
    if (elapsed) return elapsed;
    await sleep(20);
  }
  throw new Error("The 3D view didn't draw.");
};

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const percentile = (values, fraction) =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * fraction))];

const folder = process.argv.slice(2).find((argument) => !argument.startsWith("--"));
const outDir = folder ? path.resolve(folder) : path.join(root, "dist");
const server = await preview({
  root,
  build: { outDir },
  preview: { port: 4317, host: "127.0.0.1" },
  logLevel: "silent",
});
const browser = await startChrome(server.resolvedUrls.local[0]);
try {
  await sleep(2000);
  const gpu = await browser.evaluate(`(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
  })()`);
  const document = await browser.send("DOM.getDocument");
  const input = await browser.send("DOM.querySelector", { nodeId: document.root.nodeId, selector: "input[type=file]" });
  await browser.send("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [planFile] });
  await sleep(2000);

  // The 3D view is built afresh each time it is shown, so each switch is measured
  const switches = [];
  for (let index = 0; index < SWITCHES; index++) {
    if (index > 0) {
      await pressTab(browser, "2D");
      await sleep(500);
    }
    switches.push(await timeSwitch(browser));
  }
  await sleep(1000);

  await browser.send("Profiler.enable");
  await browser.send("Profiler.setSamplingInterval", { interval: 200 });
  await browser.send("Profiler.start");
  const frameTimes = await browser.evaluate(`new Promise((resolve) => {
    const times = [];
    const frame = (time) => {
      times.push(time);
      if (times.length <= ${FRAMES}) requestAnimationFrame(frame);
      else resolve(times);
    };
    requestAnimationFrame(frame);
  })`);
  const { profile } = await browser.send("Profiler.stop");

  // JavaScript time is every sample except idle time, the browser's own work and garbage collection
  const nodes = new Map(profile.nodes.map((node) => [node.id, node.callFrame.functionName]));
  let scriptMicroseconds = 0;
  profile.samples.forEach((sample, index) => {
    if (!["(idle)", "(program)", "(garbage collector)"].includes(nodes.get(sample))) {
      scriptMicroseconds += profile.timeDeltas[index] ?? 0;
    }
  });
  const intervals = frameTimes.slice(1).map((time, index) => time - frameTimes[index]);
  const results = {
    firstSwitchMs: Math.round(switches[0]),
    laterSwitchMs: Math.round(median(switches.slice(1))),
    frameIntervalMedianMs: Number(median(intervals).toFixed(1)),
    frameIntervalP95Ms: Number(percentile(intervals, 0.95).toFixed(1)),
    scriptMsPerFrame: Number((scriptMicroseconds / 1000 / FRAMES).toFixed(1)),
  };
  console.log(`\nTest plan in the 3D view (headless Chromium, ${gpu})`);
  for (const [name, value] of Object.entries(results)) console.log(`${name.padEnd(22)} ${value}`);
  console.log();
} finally {
  browser.close();
  await server.close();
}
