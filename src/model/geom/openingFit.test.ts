import { describe, expect, it } from "vitest";
import type { JsonOpening } from "../json/Document";
import { Opening } from "../Opening";
import { fitOpenings, resizeOpening } from "./openingFit";

const opening = (id: string, distanceAlongWall: number, width: number, more: Partial<JsonOpening> = {}) =>
  Opening.fromJson({ id, distanceAlongWall, width, ...more });
const summary = (fits: ReturnType<typeof fitOpenings>) =>
  fits && Object.fromEntries(fits.map(({ opening: { id }, shift, width }) => [id, [shift, width]]));

// A 5m wall whose far end moves back, met there by a 90mm wall
const shortened = (by: number) => [
  { before: 0, after: 0, half: 45 },
  { before: 5000, after: 5000 - by, half: 45 },
];

describe("fitting openings between walls", () => {
  it("leaves openings that still have room", () => {
    expect(fitOpenings([opening("a", 4000, 800)], shortened(500))).toEqual([]);
  });

  it("pushes one opening along with another, then narrows the one being pushed", () => {
    const openings = [opening("a", 1000, 1000), opening("b", 4000, 1000)];
    expect(summary(fitOpenings(openings, shortened(3000)))).toEqual({ a: [-455, 1000], b: [-2500, 910] });
  });

  it("lets an opening keep an overlap it had, but no more", () => {
    expect(summary(fitOpenings([opening("a", 4500, 1000)], shortened(100)))).toEqual({ a: [-100, 1000] });
  });

  it("doesn't push an opening that is above another", () => {
    const openings = [opening("door", 4000, 1000), opening("fanlight", 4000, 1000)];
    expect(summary(fitOpenings(openings, shortened(600)))).toEqual({ door: [-145, 1000], fanlight: [-145, 1000] });
  });
});

describe("resizing an opening", () => {
  it("keeps its posts and shares the difference between its windows, and can be undone", () => {
    const item = (id: string, type: "Window" | "Post", x: number, width: number) => ({ id, type, x, width });
    const contents = [item("w1", "Window", 0, 600), item("p", "Post", 600, 100), item("w2", "Window", 700, 1200)];
    const resized = opening("a", 1000, 1900, { contents: contents as JsonOpening["contents"] });
    const before = resized.toJson();
    const undo = resizeOpening(resized, 1000);
    expect(resized.contents.map(({ x, width }) => [x?.toJson(), width?.toJson()])).toEqual([
      [0, 300],
      [300, 100],
      [400, 600],
    ]);
    undo();
    expect(resized.toJson()).toEqual(before);
  });
});
