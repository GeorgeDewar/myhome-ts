// Opens the photo dialog on a real photo of a floor, and drives it with the mouse and fingers. See docs/visual-tests.md.
import "../index.css";
import "../theme.css";
import "../App.css";
import "../gui/SettingsDialog.css";
import "../gui/SettingRows.css";
import "../gui/SettingsSections.css";
import "../gui/PropertyWindow.css";
import "../gui/PhoneDialogs.css";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect } from "vitest";
import { cdp, page } from "vitest/browser";
import { PhotoDialog } from "../gui/PhotoDialog";
import { readPhoto } from "../gui/photoImages";
import type { JsonMaterial, JsonPlan, MaterialType } from "../model/json/Document";
import { straightenPhoto, turnFloor, type Pixels, type XY } from "../model/photoTexture";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import { textureFiles } from "../model/textureFiles";
import testPlan from "../testData/McKeefry.json";

const A4 = { width: 210, height: 297 };

let root: Root | undefined;
let shown: HTMLElement[] = [];
afterEach(() => {
  root?.unmount();
  root = undefined;
  for (const element of shown) element.remove();
  shown = [];
});

const send = (method: string, parameters: object) =>
  (cdp() as unknown as { send: (method: string, parameters: object) => Promise<unknown> }).send(method, parameters);

/** From a place in the tests' frame to one in the browser's page, which real input is given in. */
const inPage = ([x, y]: XY) => {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  return { x: frame.left + x * scale, y: frame.top + y * scale };
};
const between = ([x1, y1]: XY, [x2, y2]: XY, part: number): XY => [x1 + (x2 - x1) * part, y1 + (y2 - y1) * part];
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Presses the mouse at a place, moves it to another and lets go. */
export const drag = async (from: XY, to: XY) => {
  const send1 = (type: string, at: XY, buttons: number) =>
    send("Input.dispatchMouseEvent", { type, ...inPage(at), button: "left", buttons, clickCount: 1 });
  await send1("mouseMoved", from, 0);
  await send1("mousePressed", from, 1);
  for (let step = 1; step <= 8; step++) await send1("mouseMoved", between(from, to, step / 8), 1);
  await send1("mouseReleased", to, 0);
  await frame();
};

/** Moves some fingers from places to others at once, then lifts them. */
export const touch = async (...fingers: { from: XY; to: XY }[]) => {
  const send1 = (type: string, places: XY[]) =>
    send("Input.dispatchTouchEvent", { type, touchPoints: places.map((at, id) => ({ ...inPage(at), id })) });
  // One after the other, as fingers are put down
  for (let count = 1; count <= fingers.length; count++) {
    await send1("touchStart", fingers.slice(0, count).map(({ from }) => from)); // prettier-ignore
  }
  for (let step = 1; step <= 10; step++) {
    await send1("touchMove", fingers.map(({ from, to }) => between(from, to, step / 10))); // prettier-ignore
    await frame();
  }
  await send1("touchEnd", []);
  await frame();
};

/** Presses a key on something. */
export const pressKey = async (element: HTMLElement, key: string) => {
  element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  element.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }));
  await frame();
};

export const middleOf = (element: Element): XY => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
};

/** Opens the dialog on a photo, once it has looked for the paper. */
export const openPhoto = async (url: string, type: MaterialType, screen: XY = [1280, 860]) => {
  await page.viewport(...screen);
  const file = new File([await (await fetch(url)).blob()], "photo.jpg", { type: "image/jpeg" });
  const pixels: Pixels = await readPhoto(file);
  const plan = Plan.fromJson({ ...testPlan, materials: [] } as unknown as JsonPlan);
  const added: JsonMaterial[] = [];
  const box = document.createElement("div");
  // As the app does on a screen this narrow
  if (screen[0] < 700) box.className = "is-phone";
  document.body.appendChild(box);
  shown.push(box);
  // Drawn in a font that depends on the machine
  const style = document.createElement("style");
  style.textContent = ".photo-area > span { visibility: hidden }";
  box.appendChild(style);
  const inside = document.createElement("div");
  box.appendChild(inside);
  root = createRoot(inside);
  root.render(
    createElement(PhotoDialog, {
      file,
      type,
      plan,
      editor: new PlanEditor(plan, () => {}),
      onAdd: (material) => added.push(material),
      onClose: () => {},
    }),
  );
  await expect.poll(() => box.querySelector(".photo-corner")).toBeTruthy();
  const all = (selector: string) => [...box.querySelectorAll<HTMLElement>(selector)];
  const button = (name: string) =>
    all("button").find((element) => (element.ariaLabel ?? element.textContent).trim() === name)!;
  const note = () => box.querySelector(".photo-found")?.textContent;
  /** Waits until nothing is being looked for. */
  const ready = async () => {
    // Longer than a drag has to pause for before boards are looked for
    await new Promise((resolve) => setTimeout(resolve, 250));
    await expect.poll(() => !note()?.startsWith("Finding"), { timeout: 30_000 }).toBe(true);
    await frame();
  };
  const press = async (name: string) => {
    expect(button(name), `the ${name} button`).toBeTruthy();
    button(name).click();
    await frame();
  };
  const next = async (selector: string) => {
    await press("Next");
    await expect.poll(() => box.querySelector(selector), { timeout: 30_000 }).toBeTruthy();
    await ready();
  };
  const turn = () => Number(box.querySelector("[role=slider]")!.getAttribute("aria-valuenow"));
  const handle = (label: string) => {
    const found = all(".photo-picture button").find((element) => element.ariaLabel === label);
    if (!found) throw new Error(`There is no handle called ${label}`);
    return found;
  };
  /** Drags a handle with the mouse by some pixels of the screen. */
  const dragHandle = async (label: string, dx: number, dy: number) => {
    const [x, y] = middleOf(handle(label));
    await drag([x, y], [x + dx, y + dy]);
  };
  /**
   * Puts a handle at a place in the photo as a person would: drags it there, then moves it a step at a time with the arrow
   * keys while that brings it nearer. `where` says where in the photo it is now.
   */
  const place = async (label: string, where: () => XY, to: XY) => {
    const far = () => Math.hypot(where()[0] - to[0], where()[1] - to[1]);
    for (let tries = 0; tries < 4 && far() > 3; tries++) {
      // How far it goes in the photo for each pixel of the screen, found by moving it
      const start = where();
      await dragHandle(label, 10, 0);
      const across = where();
      await dragHandle(label, 0, 10);
      const down = where();
      const [a, b, c, d] = [across[0] - start[0], down[0] - across[0], across[1] - start[1], down[1] - across[1]];
      const [x, y] = [to[0] - down[0], to[1] - down[1]];
      const size = a * d - b * c;
      if (Math.abs(size) > 1e-6) await dragHandle(label, (10 * (d * x - b * y)) / size, (10 * (a * y - c * x)) / size);
      // One that only goes across or down
      else await dragHandle(label, (10 * x * a + 10 * y * c) / (a * a + c * c || 1), (10 * x * b + 10 * y * d) / (b * b + d * d || 1)); // prettier-ignore
    }
    for (const [key, back] of [
      ["ArrowLeft", "ArrowRight"],
      ["ArrowRight", "ArrowLeft"],
      ["ArrowUp", "ArrowDown"],
      ["ArrowDown", "ArrowUp"],
    ]) {
      // prettier-ignore
      for (let steps = 0; steps < 20; steps++) {
        const before = far();
        await pressKey(handle(label), key);
        if (far() < before) continue;
        await pressKey(handle(label), back);
        break;
      }
    }
  };
  /** Where the handles are, as parts of the picture they are on. */
  const handles = () =>
    all(".photo-corner").map((element): XY => [parseFloat(element.style.left) / 100, parseFloat(element.style.top) / 100]); // prettier-ignore
  const corners = () => handles().map(([x, y]): XY => [x * pixels.width, y * pixels.height]);
  const lines = (selector: string) =>
    all(selector).map((line) => ["x1", "y1", "x2", "y2"].map((name) => Number(line.getAttribute(name))) as [number, number, number, number]); // prettier-ignore
  return {
    box,
    pixels,
    all,
    button,
    note,
    ready,
    press,
    handle,
    dragHandle,
    place,
    corners,
    turn,
    /** How many boards, or parts of them, the new floor is laid from. */
    boardsUsed: () => (box.querySelector(".photo-boards path")!.getAttribute("d")!.match(/M/g)?.length ?? 1) - 1,
    ends: () => lines(".photo-boards .is-end"),
    joints: () => lines(".photo-boards line:not(.is-end)"),
    toLiningUp: () => next(".photo-line-up"),
    toChoosing: () => next(".photo-picture"),
    kind: () => all('[aria-label="Floor"] [aria-pressed="true"]')[0].textContent,
    picture: () => box.querySelector(".photo-picture")!,
    /** Where the handles are on the floor, in millimetres. */
    onFloor: () => {
      const [x, y, width, height] = box.querySelector(".photo-picture svg")!.getAttribute("viewBox")!.split(" ").map(Number); // prettier-ignore
      return handles().map(([across, down]): XY => [x + across * width, y + down * height]);
    },
    /** From places on the floor, in millimetres, to pixels in the photo, with the paper and the turn as they were set. */
    inPhoto: (marked: XY[], degrees: number) => {
      const [a, b, c, d, e, f, g, h, i] = turnFloor(straightenPhoto(pixels, marked, A4)!, degrees).toPhoto;
      return (x: number, y: number): XY => {
        const w = g * x + h * y + i;
        return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
      };
    },
    /** Saves the material, and returns it with a picture of its texture, repeated two by two to show how its edges join. */
    save: async () => {
      await press("Save and use");
      await expect.poll(() => added.length, { timeout: 30_000 }).toBe(1);
      const [{ texture }] = added;
      const bytes = (await textureFiles.load(texture.file))!;
      const image = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
      const canvas = document.createElement("canvas");
      const scale = 240 / Math.max(texture.width, texture.height);
      canvas.width = Math.round(texture.width * scale) * 2;
      canvas.height = Math.round(texture.height * scale) * 2;
      const context = canvas.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      const [width, height] = [canvas.width / 2, canvas.height / 2];
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) context.drawImage(image, x * width, y * height, width, height); // prettier-ignore
      root!.unmount();
      root = undefined;
      canvas.style.cssText = "position: absolute; left: 0; top: 0";
      document.body.appendChild(canvas);
      shown.push(canvas);
      return { texture, canvas };
    },
  };
};
