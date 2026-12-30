import { describe, expect, it } from "vitest";
import { findBoards, moveEnd, moveJoint, toggleEnd } from "./findBoards";
import { laidSize, layBoards } from "./layBoards";
import { straightenPhoto, type FloorArea, type Pixels, type XY } from "./photoTexture";

const noise = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
const [WIDTH, LENGTH] = [120, 400];
// Where the first board of each row ends, across the photo
const FIRST_ENDS = [150, 320, 230, 90, 270, 180];

/** A floor from straight above, a pixel to a millimetre, with a sheet of paper whose corner is at 700, 40. */
const floorWith = (lightness: (x: number, y: number) => number) => {
  const [width, height] = [1000, 720];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      data.fill(lightness(x, y) + 8 * noise(x >> 1, y >> 1), at, at + 3);
    }
  }
  const sheet: XY[] = [[700, 40], [910, 40], [910, 337], [700, 337]]; // prettier-ignore
  return straightenPhoto({ width, height, data } satisfies Pixels, sheet, { width: 210, height: 297 })!;
};
const boards = (x: number, y: number) => {
  const row = Math.floor(y / WIDTH);
  const along = x - FIRST_ENDS[row] + LENGTH;
  if (y % WIDTH < 2 || along % LENGTH < 2) return 60;
  return 120 + 12 * noise(row, Math.floor(along / LENGTH));
};
/** An area of the photo, as it is on the floor. */
const areaAt = (x: number, y: number, width: number, height: number): FloorArea => ({ x: x - 700, y: y - 40, width, height }); // prettier-ignore
const endsAlong = (ends: readonly { x1: number; y1: number; x2: number; y2: number }[]) =>
  ends.map(({ x1, x2, y1, y2 }) => [Math.floor(((y1 + y2) / 2 + 40) / WIDTH), (x1 + x2) / 2 + 700]);

describe("boards of a floor", () => {
  const floor = floorWith(boards);
  // Most of the way into the first and last rows, which are left out
  const area = areaAt(20, 20, 900, 680);
  const found = findBoards(floor, area)!;

  it("finds the rows, and the ends of boards in them", () => {
    expect(found.isDown).toBe(false);
    expect(found.rows.count).toBe(4);
    expect(Math.abs(found.boardWidth - WIDTH)).toBeLessThan(1);
    expect(Math.abs(found.boardLength! - LENGTH)).toBeLessThan(4);
    const ends = endsAlong(found.ends);
    const expected = [1, 2, 3, 4].flatMap((row) =>
      [0, 1, 2].map((board) => [row, FIRST_ENDS[row] + board * LENGTH]).filter(([, x]) => x < 900),
    );
    expect(ends).toHaveLength(expected.length);
    expected.forEach(([row, x], index) => {
      expect(ends[index][0]).toBe(row);
      expect(Math.abs(ends[index][1] - x)).toBeLessThan(4);
    });
  });

  it("finds none on a plain floor", () => {
    expect(
      findBoards(
        floorWith(() => 120),
        area,
      ),
    ).toBeUndefined();
  });

  it("takes rows as they are set by hand", () => {
    const byHand = findBoards(floor, areaAt(20, WIDTH, 900, WIDTH * 2), { isDown: false, rows: 2 })!;
    expect(byHand.rows.count).toBe(2);
    expect(Math.abs(byHand.boardWidth - WIDTH)).toBeLessThan(1.5);
  });

  it("takes away the end of a board that is pointed at, and puts one back on the line there", () => {
    const place: XY = [FIRST_ENDS[2] - 700 + 9, WIDTH * 2.5 - 40];
    const isThere = (ends: ReturnType<typeof endsAlong>) =>
      ends.some(([row, x]) => row === 2 && Math.abs(x - FIRST_ENDS[2]) < 4);
    const removed = toggleEnd(found, { added: [], removed: [] }, place, 20);
    const without = findBoards(floor, area, { ends: removed })!;
    expect(without.ends).toHaveLength(found.ends.length - 1);
    expect(isThere(endsAlong(without.ends))).toBe(false);
    const again = findBoards(floor, area, { ends: toggleEnd(without, removed, place, 20) })!;
    expect(again.ends).toHaveLength(found.ends.length);
    expect(isThere(endsAlong(again.ends))).toBe(true);
  });

  it("moves the end of a board, and a joint, to just where they are put", () => {
    const index = found.ends.findIndex(({ x1, y1 }) => y1 < 200 && Math.abs(x1 + 700 - FIRST_ENDS[1]) < 4);
    const [{ y1, y2 }] = [found.ends[index]];
    const ends = moveEnd(found, { added: [], removed: [] }, index, [FIRST_ENDS[1] - 700 + 12, (y1 + y2) / 2]);
    const { x1, x2 } = found.joints[2];
    const y = found.joints[2].y1 + 7;
    const joints = moveJoint(found, [], 2, { x1, x2, y1: y, y2: y });
    const moved = findBoards(floor, area, { ends, joints })!;
    expect(moved.ends).toHaveLength(found.ends.length);
    expect(moved.joints[2].y1).toBeCloseTo(y, 1);
    expect(moved.joints[2].y2).toBeCloseTo(y, 1);
    expect(moved.ends.some((end) => Math.abs(end.x1 - (FIRST_ENDS[1] - 700 + 12)) < 1.5)).toBe(true);
    // Moved again, it is still the same joint
    const again = moveJoint(moved, joints, 2, { x1, x2, y1: y - 5, y2: y - 5 });
    expect(again).toHaveLength(1);
    expect(findBoards(floor, area, { joints: again })!.joints[2].y1).toBeCloseTo(y - 5, 1);
  });

  it("uses only what is in the photo of an area that goes past its edges", () => {
    // 100 mm beyond the left of the photo, and 60 mm above it
    const beyond = findBoards(floor, areaAt(-100, -60, 1000, 760))!;
    expect(Math.abs(beyond.boardWidth - WIDTH)).toBeLessThan(1);
    expect(beyond.ends.every(({ x1 }) => x1 > -695)).toBe(true);
    const corners = beyond.pieces.flatMap((piece) => piece.corners);
    expect(corners.every(([x, y]) => x >= -701 && y >= -41)).toBe(true);
  });

  it("leaves out what is on the floor", () => {
    // Something white over the lower part of a row, but not all of it
    const covered = floorWith((x, y) => (x > 300 && x < 420 && y > 338 && y < 358 ? 250 : boards(x, y)));
    const clear = findBoards(covered, area)!;
    expect(clear.rows.count).toBe(4);
    const brightest = Math.max(
      ...clear.pieces.map(({ picture }) => picture.values.reduce((a, b) => Math.max(a, b), 0)),
    );
    expect(brightest).toBeLessThan(200);
  });

  it("lays whole rows and boards, so that the floor repeats", () => {
    const layout = { boardWidth: 120, boardLength: 500, arrangement: "half", shuffle: 1 } as const;
    const size = laidSize(found, layout);
    expect(size.width % 500).toBe(0);
    // An even number of rows, for the last to be half a board from the first
    expect(size.height % 240).toBe(0);
    const { width, height } = layBoards(found, layout, 1000);
    expect(Math.max(width, height)).toBeLessThanOrEqual(1000);
    expect(Math.abs(width / height / (size.width / size.height) - 1)).toBeLessThan(0.05);
  });
});
