// The render page, which `pnpm render:serve` keeps open so that views of a plan can be captured quickly: it keeps one
// view mounted and changes only what each request needs, so that the light, worked out once for the plan's geometry,
// is kept while the camera, time or exposure change. See docs/rendering.md.
import "@fontsource/ibm-plex-sans/400.css";
import "../index.css";
import "../App.css";
import { createRoot } from "react-dom/client";
import { defaultLayerVisibility } from "../gui/settingsStorage";
import { Plan } from "../model/Plan";
import { RenderView } from "./RenderView";
import type { RenderRequest, RenderResult } from "./renderRequest";

declare global {
  interface Window {
    renderView?: (request: RenderRequest) => Promise<RenderResult>;
  }
}

// The adapting exposure counts as settled once it hasn't changed for this long
const SETTLED_MILLISECONDS = 1000;

const frames = async (count: number) => {
  for (let index = 0; index < count; index++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const until = async (done: () => boolean, timeout: number, what: string) => {
  const end = performance.now() + timeout;
  while (!done()) {
    if (performance.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

/**
 * The canvas's image, as a PNG data URL. Copied straight after a frame is drawn, as the 3D view's drawing buffer is
 * cleared once the frame is shown; the browser's own screenshots take ten seconds or more each in software.
 */
const capture = (canvas: HTMLCanvasElement) =>
  new Promise<string>((resolve) => {
    // Copied as soon as the next frame is drawn
    canvas.addEventListener(
      "drawn",
      () => {
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext("2d")!.drawImage(canvas, 0, 0);
        resolve(copy.toDataURL("image/png"));
      },
      { once: true },
    );
    // In case the view draws only when something changes
    canvas.dispatchEvent(new Event("redraw"));
  });

const box = document.getElementById("box")!;
document.body.style.margin = "0";
const root = createRoot(box);
let current: { key: string; plan: Plan } | undefined;
let nextId = 0;
let waiting: { id: number; resolve: () => void } | undefined;
const committed = (id: number) => {
  if (waiting?.id === id) waiting.resolve();
};

window.renderView = async (request) => {
  const started = performance.now();
  // The 2D plan doesn't draw its labels again once their font arrives
  await document.fonts.load('16px "IBM Plex Sans"');
  await document.fonts.ready;
  const unknown = Object.keys(request.layers).filter((id) => !(id in defaultLayerVisibility));
  if (unknown.length) throw new Error(`Unknown layers: ${unknown.join(", ")}`);
  if (current?.key !== request.planKey) current = { key: request.planKey, plan: Plan.fromJson(request.plan) };
  box.style.cssText = `position: relative; width: ${request.width}px; height: ${request.height}px; display: flex; overflow: hidden`;
  const id = ++nextId;
  await new Promise<void>((resolve) => {
    waiting = { id, resolve };
    root.render(<RenderView request={request} plan={current!.plan} id={id} onCommit={committed} />);
  });
  // The view takes in its new props over the next frames
  await frames(3);
  const canvas = box.querySelector("canvas");
  if (!canvas) throw new Error("The view has no canvas");
  if (request.kind === "3d") {
    box.querySelectorAll<HTMLElement>("button, .lighting-panel").forEach((element) => (element.style.display = "none"));
    await until(() => canvas.dataset.lighting === "finished", 600_000, "the light to be worked out");
    if (request.lighting.mode === "realistic" && request.lighting.stops === undefined) {
      let exposure = canvas.dataset.exposure;
      let since = performance.now();
      await until(
        () => {
          if (canvas.dataset.exposure !== exposure) {
            exposure = canvas.dataset.exposure;
            since = performance.now();
          }
          return performance.now() - since > SETTLED_MILLISECONDS;
        },
        30_000,
        "the exposure to settle",
      );
    }
  }
  await frames(2);
  const milliseconds = Math.round(performance.now() - started);
  // The 2D plan's compass is drawn over its canvas, and the browser's screenshots of it are quick
  return request.kind === "3d" ? { milliseconds, png: await capture(canvas) } : { milliseconds };
};
