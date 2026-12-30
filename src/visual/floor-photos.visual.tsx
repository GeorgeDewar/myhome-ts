// Making materials from real photos of floors: what is found in them by itself, and correcting it by hand. The positions
// were read off the photos by eye, not taken from what the app found. See docs/visual-tests.md.
import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import type { MaterialType } from "../model/json/Document";
import type { XY } from "../model/photoTexture";
import boardsAcross from "../testData/boards-across-photo.jpg";
import boardsDown from "../testData/boards-down-photo.jpg";
import carpetDark from "../testData/carpet-dark-photo.jpg";
import carpet from "../testData/carpet-photo.jpg";
import vinylTiles from "../testData/vinyl-tiles-photo.jpg";
import { drag, middleOf, openPhoto, pressKey, touch } from "./photoHarness";

type FloorPhoto = {
  url: string;
  type: MaterialType;
  /** The corners of the A4 sheet, in pixels of the photo. */
  paper: XY[];
  /** How far the floor has to be turned to line up with its joints, worked out from places along them; 0 if it has none. */
  turn: number;
  kind: "Plain" | "Tiled" | "Boards";
  /** The middles of the ends of boards. */
  ends?: XY[];
  /** Places on the joints between rows of boards. */
  joints?: XY[];
  /** Where the joints of tiles would meet, in the middle of a small one, for each corner of four by four of them. */
  tiles?: XY[];
};

const photos: Record<string, FloorPhoto> = {
  "carpet": { url: carpet, type: "carpet", paper: [[370, 1386], [831, 1389.7], [832.9, 1731.7], [358.9, 1729.2]], turn: 0, kind: "Plain" }, // prettier-ignore
  "carpet-dark": { url: carpetDark, type: "carpet", paper: [[568, 1288], [1075.7, 1277], [1087.9, 1645], [572, 1656.9]], turn: 0, kind: "Plain" }, // prettier-ignore
  "vinyl-tiles": {
    url: vinylTiles,
    type: "vinyl",
    paper: [[540.2, 1492], [993, 1482], [1006.2, 1822.7], [541.2, 1831.5]], // prettier-ignore
    turn: 0,
    kind: "Tiled",
    tiles: [[314.6, 581.6], [1036.8, 553.8], [1065.6, 1287], [314, 1306.8]], // prettier-ignore
  },
  "boards-across": {
    url: boardsAcross,
    type: "vinyl",
    paper: [[1221.5, 1288.2], [1538.5, 1322.9], [1535.9, 1570.7], [1205.9, 1530.5]], // prettier-ignore
    turn: 3.8,
    kind: "Boards",
    ends: [[867.7, 299], [1754.7, 295], [723.3, 431], [1614.7, 431], [1028.3, 570], [640.3, 708], [1568, 719], [942, 863], [740.3, 1012], [1738.5, 1048]], // prettier-ignore
    joints: [[276, 631.5], [1770, 648.5], [332, 924.5], [1880, 968.7]], // prettier-ignore
  },
  "boards-down": {
    url: boardsDown,
    type: "vinyl",
    paper: [[319, 1771], [652, 1733], [666, 1997.5], [317.2, 2039.7]], // prettier-ignore
    turn: -1.7,
    kind: "Boards",
    ends: [[511, 763.3], [666, 923.2], [807, 634.2], [863, 1544.3], [984, 970], [340, 1279.8]], // prettier-ignore
    joints: [[738.7, 774], [771.2, 1438], [889.2, 774], [961.3, 1659]], // prettier-ignore
  },
};

type Dialog = Awaited<ReturnType<typeof openPhoto>>;
const farthest = (found: readonly XY[], actual: readonly XY[]) =>
  Math.max(...actual.map(([x, y], index) => Math.hypot(found[index][0] - x, found[index][1] - y)));
/** How far the farthest of some places is from the nearest one that was found to it. */
const farthestNearest = (found: readonly XY[], actual: readonly XY[]) =>
  Math.max(...actual.map(([x, y]) => Math.min(...found.map((place) => Math.hypot(place[0] - x, place[1] - y)))));
const middle = ([x1, y1, x2, y2]: readonly number[]): XY => [(x1 + x2) / 2, (y1 + y2) / 2];
/** How far a place is from the nearest of some lines. */
const offLines = (lines: readonly (readonly [XY, XY])[], [x, y]: XY) =>
  Math.min(...lines.map(([[x1, y1], [x2, y2]]) => Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / Math.hypot(x2 - x1, y2 - y1))); // prettier-ignore

/** Checks the lines on the boards, or the grid on the tiles, against where the joints are in the photo. */
const checkJoints = (dialog: Dialog, { ends, joints, tiles }: FloorPhoto, paper: XY[], turn: number) => {
  const inPhoto = dialog.inPhoto(paper, turn);
  if (tiles) {
    const corners = dialog.onFloor().slice(0, 4).map((place) => inPhoto(...place)); // prettier-ignore
    expect(farthest(corners, tiles)).toBeLessThan(8);
  }
  if (ends) expect(farthestNearest(dialog.ends().map((line) => inPhoto(...middle(line))), ends)).toBeLessThan(6); // prettier-ignore
  if (joints) {
    const lines = dialog.joints().map(([x1, y1, x2, y2]) => [inPhoto(x1, y1), inPhoto(x2, y2)] as const);
    for (const joint of joints) expect(offLines(lines, joint)).toBeLessThan(4);
  }
};
const picture = (dialog: Dialog) => page.elementLocator(dialog.box.querySelector(".photo-pane")!);

describe.for(Object.entries(photos))("%s", ([name, photo]) => {
  test("is found by itself", async () => {
    const dialog = await openPhoto(photo.url, photo.type);
    expect(dialog.note()).toBe("Paper found. Check the corners.");
    const paper = dialog.corners();
    expect(farthest(paper, photo.paper)).toBeLessThan(3);

    await dialog.toLiningUp();
    const turn = dialog.turn();
    expect(Math.abs(turn - photo.turn)).toBeLessThan(0.3);

    await dialog.toChoosing();
    expect(dialog.kind()).toBe(photo.kind);
    checkJoints(dialog, photo, paper, turn);
    await expect.element(picture(dialog)).toMatchScreenshot(`${name}-found`);

    const { canvas } = await dialog.save();
    await expect.element(page.elementLocator(canvas)).toMatchScreenshot(`${name}-texture`);
  });

  test("can be corrected by hand", async () => {
    const dialog = await openPhoto(photo.url, photo.type);

    // Each corner put wrong, then right
    const labels = dialog.all(".photo-corner").map((corner) => corner.ariaLabel!);
    for (const [index, label] of labels.entries()) await dialog.dragHandle(label, [30, -25, -35, 28][index], [-20, 30, -24, -26][index]); // prettier-ignore
    expect(farthestNearest(dialog.corners(), photo.paper)).toBeGreaterThan(40);
    for (const [index, label] of labels.entries()) await dialog.place(label, () => dialog.corners()[index], photo.paper[index]); // prettier-ignore
    const paper = dialog.corners();
    expect(farthest(paper, photo.paper)).toBeLessThan(2);

    // Turned wrong, by dragging the dial, then right, with its keys
    await dialog.toLiningUp();
    const dial = dialog.box.querySelector<HTMLElement>("[role=slider]")!;
    const found = dialog.turn();
    const [x, y] = middleOf(dial);
    await drag([x, y], [x + 72, y]);
    expect(dialog.turn()).toBeCloseTo(found + 6, 0);
    for (let steps = 0; steps < 100 && dialog.turn() > photo.turn + 0.05; steps++) await pressKey(dial, "ArrowLeft");
    const turn = dialog.turn();
    expect(turn).toBeCloseTo(photo.turn, 1);

    await dialog.toChoosing();
    expect(dialog.kind()).toBe(photo.kind);
    const inPhoto = dialog.inPhoto(paper, turn);

    if (photo.kind === "Plain") {
      const label = "Move the top right edge";
      await dialog.dragHandle(label, 60, -80);
      const size = dialog.all(".photo-area > span")[0].textContent;
      expect(size).not.toBe("400 × 400 mm");
      await dialog.dragHandle("Move the left edge", -30, 0);
      expect(dialog.all(".photo-area > span")[0].textContent).not.toBe(size);
    }

    if (photo.tiles) {
      const [first] = dialog.all(".photo-corner").map((corner) => corner.ariaLabel!);
      const where = () => inPhoto(...dialog.onFloor()[0]);
      await dialog.dragHandle(first, 35, 25);
      expect(farthest([where()], photo.tiles.slice(0, 1))).toBeGreaterThan(40);
      await dialog.place(first, where, photo.tiles[0]);
      for (const [index, at] of photo.tiles.entries()) {
        const label = dialog.all(".photo-corner")[index].ariaLabel!;
        await dialog.place(label, () => inPhoto(...dialog.onFloor()[index]), at);
      }
      expect(farthest(dialog.onFloor().map((place) => inPhoto(...place)), photo.tiles)).toBeLessThan(2); // prettier-ignore
      // One row fewer, then back
      const count = () => dialog.all(".photo-count output").map((output) => output.textContent).join(); // prettier-ignore
      expect(count()).toBe("4,4");
      const fewer = dialog.all(".photo-count button")[0];
      fewer.click();
      await dialog.ready();
      expect(count()).toBe("3,4");
      dialog.all(".photo-count button")[1].click();
      await dialog.ready();
      expect(count()).toBe("4,4");
    }

    if (photo.ends) {
      // More boards from more of the floor, fewer from less of it, and as many as before when it is put back
      const used = dialog.boardsUsed();
      if (name === "boards-down") {
        await dialog.dragHandle("Move the bottom right edge", 80, 70);
        await dialog.ready();
        expect(dialog.boardsUsed()).toBeGreaterThan(used);
      } else {
        await dialog.dragHandle("Move the right edge", -90, 0);
        await dialog.ready();
        expect(dialog.boardsUsed()).toBeLessThan(used);
        await dialog.dragHandle("Move the right edge", 90, 0);
        await dialog.ready();
        expect(dialog.boardsUsed()).toBe(used);
      }
      const most = dialog.boardsUsed();
      await dialog.press("Lines");

      const [target] = photo.ends;
      const near = () => {
        const far = dialog.ends().map((line) => Math.hypot(...middle(line).map((_, axis) => inPhoto(...middle(line))[axis] - target[axis]))); // prettier-ignore
        const index = far.indexOf(Math.min(...far));
        return { index, far: far[index], at: inPhoto(...middle(dialog.ends()[index])) };
      };
      const endLabel = () => `End of board ${near().index + 1}`;
      // Taken away with a click, then put back with one
      const place = middleOf(dialog.handle(endLabel()));
      await drag(place, place);
      await dialog.ready();
      expect(near().far).toBeGreaterThan(40);
      // Dragging the picture itself first, which mustn't add one
      await drag(place, [place[0] + 30, place[1] + 30]);
      await dialog.ready();
      expect(near().far).toBeGreaterThan(40);
      await drag(place, place);
      await dialog.ready();
      expect(near().far).toBeLessThan(6);
      expect(dialog.boardsUsed()).toBe(most);

      // A joint put wrong and right
      const joint = () => inPhoto(...(dialog.joints()[2].slice(0, 2) as [number, number]));
      const before = joint();
      const [dx, dy] = name === "boards-down" ? [12, 0] : [0, 12];
      const jointLabel = dialog.all(".photo-corner").map((corner) => corner.ariaLabel!).find((label) => label.startsWith("Joint 3,"))!; // prettier-ignore
      await dialog.dragHandle(jointLabel, dx, dy);
      await dialog.ready();
      expect(farthest([joint()], [before])).toBeGreaterThan(15);
      await dialog.dragHandle(jointLabel, -dx, -dy);
      await dialog.ready();
      checkJoints(dialog, photo, paper, turn);
      expect(dialog.boardsUsed()).toBe(most);

      // Parts of boards as well, then only whole ones again
      const parts = dialog.box.querySelector<HTMLInputElement>("input[type=checkbox]")!;
      parts.click();
      await dialog.ready();
      expect(dialog.boardsUsed()).toBeGreaterThan(most);
      parts.click();
      await dialog.ready();
      expect(dialog.boardsUsed()).toBe(most);
    }

    await expect.element(picture(dialog)).toMatchScreenshot(`${name}-by-hand`);
    const { canvas } = await dialog.save();
    await expect.element(page.elementLocator(canvas)).toMatchScreenshot(`${name}-by-hand-texture`);
  });
});

test("the photo is zoomed and moved with fingers, without moving what is on it", async () => {
  const dialog = await openPhoto(boardsAcross, "vinyl", [390, 844]);
  const before = dialog.corners();
  const pane = dialog.box.querySelector(".photo-pane")!;
  const width = () => dialog.picture().getBoundingClientRect().width;
  const narrow = width();
  const [x, y] = middleOf(pane);
  await touch({ from: [x - 30, y], to: [x - 75, y] }, { from: [x + 30, y], to: [x + 75, y] });
  expect(width() / narrow).toBeCloseTo(2.5, 1);
  expect(dialog.corners()).toEqual(before);

  // With the hand, one finger moves the picture; without it, the nearest corner, a fifth as far as it goes slowly
  const left = () => dialog.picture().getBoundingClientRect().left;
  await dialog.press("Move the picture");
  const start = left();
  await touch({ from: [x, y], to: [x - 50, y - 60] });
  expect(left()).toBeCloseTo(start - 50, 0);
  expect(dialog.corners()).toEqual(before);
  await dialog.press("Move the picture");
  await touch({ from: [x, y], to: [x + 20, y] });
  expect(left()).toBeCloseTo(start - 50, 0);
  expect(farthest(dialog.corners(), before)).toBeGreaterThan(2);
});
