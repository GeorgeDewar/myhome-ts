import { describe, expect, it } from "vitest";
import { straightSkeleton, type SkeletonLine, type Vec } from "./roofSkeleton";

/** Lines along the edges of an anticlockwise polygon, each moving in at its speed from time 0. */
const linesOf = (points: Vec[], speeds: number[]): SkeletonLine[] =>
  points.map((point, index) => {
    const next = points[(index + 1) % points.length];
    const length = Math.hypot(next.x - point.x, next.y - point.y);
    const n = { x: -(next.y - point.y) / length, y: (next.x - point.x) / length };
    return { n, c: n.x * point.x + n.y * point.y, speed: speeds[index] };
  });

const area = (points: Vec[]) =>
  Math.abs(
    points.reduce(
      (sum, p, i) => sum + p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y,
      0,
    ),
  ) / 2;

/** The area each edge sweeps, in plan. */
const sweptAreas = (lines: SkeletonLine[], start = 0) => {
  const areas = lines.map(() => 0);
  for (const quad of straightSkeleton(lines, start).quads) areas[quad.edge] += area(quad.points);
  return areas;
};

const round = (value: number) => Math.round(value * 1e6) / 1e6;
const ridgesOf = (lines: SkeletonLine[]) =>
  straightSkeleton(lines, 0).ridges.map(({ from, to, time }) => ({
    from: { x: round(from.x), y: round(from.y) },
    to: { x: round(to.x), y: round(to.y) },
    time: round(time),
  }));

const rectangle = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 4 },
  { x: 0, y: 4 },
];

describe("straightSkeleton", () => {
  it("makes a hip roof over a rectangle, with a ridge along the middle", () => {
    const lines = linesOf(rectangle, [1, 1, 1, 1]);
    const ridges = ridgesOf(lines);
    expect(ridges).toHaveLength(1);
    const xs = [ridges[0].from.x, ridges[0].to.x].sort((a, b) => a - b);
    expect(xs).toEqual([2, 8]);
    expect(ridges[0].from.y).toBe(2);
    expect(ridges[0].time).toBe(2);
    // Each long side sweeps a trapezoid and each end a triangle, together the whole rectangle
    expect(sweptAreas(lines).map(round)).toEqual([16, 4, 16, 4]);
  });

  it("makes a gable roof when the ends don't move, with the ridge reaching the gables", () => {
    const lines = linesOf(rectangle, [1, 0, 1, 0]);
    const ridges = ridgesOf(lines);
    expect(ridges).toHaveLength(1);
    expect([ridges[0].from.x, ridges[0].to.x].sort((a, b) => a - b)).toEqual([0, 10]);
    expect(ridges[0].time).toBe(2);
    expect(sweptAreas(lines).map(round)).toEqual([20, 0, 20, 0]);
  });

  it("makes a skillion when one edge slopes and the rest are gables", () => {
    const lines = linesOf(rectangle, [0.5, 0, 0, 0]);
    expect(sweptAreas(lines).map(round)).toEqual([40, 0, 0, 0]);
    const ridges = ridgesOf(lines);
    expect(ridges).toHaveLength(1);
    // At the high edge, 4m in at 0.5m a unit of height
    expect(ridges[0].time).toBe(8);
  });

  it("gives a steeper edge less of the roof", () => {
    // Speed is the run for each unit of rise, so a steeper edge moves in more slowly
    const lines = linesOf(rectangle, [1, 1, 0.5, 1]);
    const areas = sweptAreas(lines);
    expect(areas[2]).toBeLessThan(areas[0]);
    expect(round(areas.reduce((sum, value) => sum + value, 0))).toBe(40);
  });

  it("makes an L-shaped hip roof with a valley from the inside corner", () => {
    const l = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const lines = linesOf(l, [1, 1, 1, 1, 1, 1]);
    const skeleton = straightSkeleton(lines, 0);
    expect(round(sweptAreas(lines).reduce((sum, value) => sum + value, 0))).toBe(area(l));
    const valleys = skeleton.paths.filter((path) => path.reflex);
    expect(valleys.length).toBeGreaterThan(0);
    // The valley runs from the inside corner towards the outside one
    expect(valleys[0].from).toEqual({ x: 4, y: 4 });
    expect(valleys[0].to.x).toBeLessThan(4);
    expect(valleys[0].to.y).toBeLessThan(4);
    // Every point of the roof is at most 2m up, half the width of a wing
    expect(Math.max(...skeleton.quads.flatMap((quad) => quad.times))).toBeCloseTo(2);
  });

  it("splits a polygon where a reflex corner meets the edge opposite", () => {
    // A T: the stem's inside corners run into the top's far edge
    const t = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 6 },
      { x: 8, y: 6 },
      { x: 8, y: 8 },
      { x: -6, y: 8 },
      { x: -6, y: 6 },
      { x: 0, y: 6 },
    ];
    const lines = linesOf(
      t,
      t.map(() => 1),
    );
    expect(round(sweptAreas(lines).reduce((sum, value) => sum + value, 0))).toBe(area(t));
    expect(Math.max(...straightSkeleton(lines, 0).quads.flatMap((quad) => quad.times))).toBeCloseTo(1);
  });

  it("starts from an earlier time, as from the eaves below the wall plates", () => {
    const lines = linesOf(rectangle, [1, 1, 1, 1]);
    const skeleton = straightSkeleton(lines, -0.5);
    // At -0.5 the polygon is the rectangle grown by 0.5 all round
    expect(round(skeleton.quads.reduce((sum, quad) => sum + area(quad.points), 0))).toBe(11 * 5);
    expect(round(skeleton.ridges[0].time)).toBe(2);
  });
});
