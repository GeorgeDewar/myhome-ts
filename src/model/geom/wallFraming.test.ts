import { describe, expect, it } from "vitest";
import {
  FRAMING_MEMBER_METRES as M,
  framingEnds,
  loadBearingLintelDepth,
  junctionStuds,
  wallFraming,
  type FramingPiece,
} from "./wallFraming";

const of = (pieces: FramingPiece[], kind: FramingPiece["kind"]) => pieces.filter((piece) => piece.kind === kind);
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const SETTINGS = { studCentreSpacing: 0.6, blockingRows: 3 };

describe("wallFraming", () => {
  it("frames a plain wall with plates, studs at 600 centres and three rows of blocking", () => {
    const pieces = wallFraming([{ left: 0, right: 2.4, bottom: 0 }], 2.4, [], SETTINGS);
    expect(of(pieces, "bottomPlate")).toEqual([{ kind: "bottomPlate", xMin: 0, xMax: 2.4, yMin: 0, yMax: M }]);
    expect(of(pieces, "topPlate")).toEqual([{ kind: "topPlate", xMin: 0, xMax: 2.4, yMin: 2.4 - M, yMax: 2.4 }]);
    const studs = of(pieces, "stud").map((stud) => (stud.xMin + stud.xMax) / 2);
    expect(studs.map((x) => Math.round(x * 1000))).toEqual([23, 600, 1200, 1800, 2378]);
    for (const stud of of(pieces, "stud")) expect([stud.yMin, stud.yMax]).toEqual([M, 2.4 - M]);
    const blocking = of(pieces, "blocking");
    expect(blocking).toHaveLength(3 * 4);
    const rows = [...new Set(blocking.map((piece) => Math.round(((piece.yMin + piece.yMax) / 2) * 1e6)))];
    const spacing = (2.4 - 2 * M) / 4;
    expect(rows).toEqual([1, 2, 3].map((row) => Math.round((M + spacing * row) * 1e6)));
  });

  it("spaces studs and rows of blocking as set", () => {
    const pieces = wallFraming([{ left: 0, right: 1.2, bottom: 0 }], 2.4, [], {
      studCentreSpacing: 0.4,
      blockingRows: 1,
    });
    const studs = of(pieces, "stud").map((stud) => (stud.xMin + stud.xMax) / 2);
    expect(studs.map((x) => Math.round(x * 1000))).toEqual([23, 400, 800, 1178]);
    const blocking = of(pieces, "blocking");
    expect(blocking).toHaveLength(3);
    for (const piece of blocking) expect((piece.yMin + piece.yMax) / 2).toBeCloseTo(1.2);
  });

  it("leaves out blocking with no rows", () => {
    const pieces = wallFraming([{ left: 0, right: 2.4, bottom: 0 }], 2.4, [], {
      studCentreSpacing: 0.6,
      blockingRows: 0,
    });
    expect(of(pieces, "blocking")).toEqual([]);
    expect(of(pieces, "stud")).toHaveLength(5);
  });

  it("frames a window with full-height and trimming studs, a lintel and a sill trimmer, and cuts what's inside it", () => {
    const hole = { left: 1, right: 2, bottom: 0.9, top: 2 };
    const pieces = wallFraming([{ left: 0, right: 3, bottom: 0 }], 2.4, [hole], SETTINGS);
    const studs = of(pieces, "stud");
    for (const x of [1 - 2 * M, 2 + M]) {
      expect(studs.some((stud) => close(stud.xMin, x) && close(stud.yMin, M) && close(stud.yMax, 2.4 - M))).toBe(true);
    }
    expect(of(pieces, "trimmingStud").map(({ xMin, yMin, yMax }) => [xMin, yMin, yMax])).toEqual([
      [1 - M, M, 2],
      [2, M, 2],
    ]);
    // The lintel sits on the trimming studs, and the sill trimmer between them
    expect(of(pieces, "lintel").map(({ xMin, xMax, yMin, yMax }) => [xMin, xMax, yMin, yMax])).toEqual([
      [1 - M, 2 + M, 2, 2 + M],
    ]);
    expect(of(pieces, "sillTrimmer").map(({ xMin, xMax, yMin, yMax }) => [xMin, xMax, yMin, yMax])).toEqual([
      [1, 2, 0.9 - M, 0.9],
    ]);
    // The stud at 1.2 m is cut short over and under the window
    const short = studs.filter((stud) => close(stud.xMin, 1.2 - M / 2));
    expect(short.map(({ yMin, yMax }) => [yMin, yMax])).toEqual([
      [M, 0.9 - M],
      [2 + M, 2.4 - M],
    ]);
    for (const piece of [...studs, ...of(pieces, "blocking")]) {
      const overlaps = piece.xMin < hole.right && piece.xMax > hole.left;
      if (overlaps) expect(piece.yMax <= hole.bottom - M + 1e-9 || piece.yMin >= hole.top + M - 1e-9).toBe(true);
    }
  });

  it("gives a lintel the depth asked for", () => {
    const hole = { left: 1, right: 2, bottom: 0.9, top: 2, lintelDepth: 0.19 };
    const pieces = wallFraming([{ left: 0, right: 3, bottom: 0 }], 2.4, [hole], SETTINGS);
    expect(of(pieces, "lintel").map(({ yMin, yMax }) => [yMin, yMax])).toEqual([[2, 2.19]]);
    const over = of(pieces, "stud").filter((stud) => close(stud.xMin, 1.2 - M / 2) && stud.yMin > 1);
    expect(over.map(({ yMin }) => yMin)).toEqual([2.19]);
  });

  it("deepens load-bearing lintels for wider openings", () => {
    expect([0.9, 1.2, 1.8, 2.4, 3].map(loadBearingLintelDepth)).toEqual([0.14, 0.14, 0.19, 0.19, 0.24]);
  });

  it("stops the bottom plate at a doorway", () => {
    const pieces = wallFraming(
      [{ left: 0, right: 3, bottom: 0 }],
      2.4,
      [{ left: 1, right: 1.8, bottom: 0, top: 2 }],
      SETTINGS,
    );
    expect(of(pieces, "bottomPlate").map(({ xMin, xMax }) => [xMin, xMax])).toEqual([
      [0, 1],
      [1.8, 3],
    ]);
    expect(of(pieces, "lintel")).toHaveLength(1);
    expect(of(pieces, "sillTrimmer")).toEqual([]);
    expect(of(pieces, "trimmingStud").map(({ yMin, yMax }) => [yMin, yMax])).toEqual([
      [M, 2],
      [M, 2],
    ]);
  });

  it("stands each stretch on its own floor", () => {
    const pieces = wallFraming(
      [
        { left: 0, right: 1, bottom: 0 },
        { left: 1, right: 2, bottom: -0.3 },
      ],
      2.4,
      [],
      SETTINGS,
    );
    expect(of(pieces, "bottomPlate").map(({ yMin }) => yMin)).toEqual([0, -0.3]);
  });
});

type FramingWallLike = ReturnType<typeof wall>;

const wall = (from: [number, number], to: [number, number], width = 0.09) => ({
  from: { x: { metres: from[0] }, y: { metres: from[1] } },
  to: { x: { metres: to[0] }, y: { metres: to[1] } },
  width: { metres: width },
});

describe("framingEnds", () => {
  it("stops a wall against the side of the wall it meets", () => {
    const through = wall([0, 0], [4, 0], 0.1);
    const partition = wall([2, 0], [2, 3]);
    const walls = [through, partition];
    expect(framingEnds(partition, walls).start).toBeCloseTo(-0.05);
    // Free ends reach past by half the wall's width, as in plan
    expect(framingEnds(partition, walls).end).toBeCloseTo(0.045);
    expect(framingEnds(through, walls)).toEqual({ start: 0.05, end: 0.05 });
  });

  it("runs the first wall through a corner and stops the other against it", () => {
    const first = wall([0, 0], [4, 0]);
    const second = wall([4, 0], [4, 3], 0.1);
    const walls = [first, second];
    expect(framingEnds(first, walls).end).toBeCloseTo(0.05);
    expect(framingEnds(second, walls).start).toBeCloseTo(-0.045);
  });

  it("stops a wall against two walls that continue in line into each other", () => {
    const left = wall([0, 0], [2, 0]);
    const right = wall([2, 0], [4, 0]);
    const partition = wall([2, 3], [2, 0]);
    const walls = [partition, left, right];
    expect(framingEnds(partition, walls).end).toBeCloseTo(-0.045);
    expect(framingEnds(left, walls).end).toBe(0);
    expect(framingEnds(right, walls).start).toBe(0);
  });
  it("overlaps walls by half their width where one meets at an angle, as in plan", () => {
    const first = wall([0, 0], [4, 0]);
    const square = wall([4, 0], [4, 3]);
    const angled = wall([4, 0], [3, -2]);
    const walls = [first, square, angled];
    expect(framingEnds(first, walls).end).toBeCloseTo(0.045);
    expect(framingEnds(square, walls).start).toBeCloseTo(0.045);
    expect(framingEnds(angled, walls).start).toBeCloseTo(0.045);
  });
});

describe("junctionStuds", () => {
  it("puts a stud just past each face of a partition that ends against the wall", () => {
    const through = wall([0, 0], [4, 0], 0.1);
    const partition = wall([2.1, 0], [2.1, 3]);
    const [a, b] = junctionStuds(through, [through, partition]);
    expect(a).toBeCloseTo(2.1 - 0.045 - M);
    expect(b).toBeCloseTo(2.1 + 0.045);
    // The partition itself has none, as nothing ends against its side
    expect(junctionStuds(partition, [through, partition])).toEqual([]);
  });

  it("widens the gap for a partition at an angle", () => {
    const through = wall([4, 0], [0, 0]);
    const angled = wall([2, 0], [3, 1]);
    const [a, b] = junctionStuds(through, [through, angled]);
    const half = 0.045 / Math.sin(Math.PI / 4);
    expect(a).toBeCloseTo(2 - half - M);
    expect(b).toBeCloseTo(2 + half);
  });

  it("puts studs either side of a wall meeting at the wall's end, which wallFraming then keeps or leaves out", () => {
    const first = wall([0, 0], [4, 0]);
    const corner = wall([4, 0], [4, 3]);
    const [a, b] = junctionStuds(first, [first, corner]);
    expect(a).toBeCloseTo(4 - 0.045 - M);
    expect(b).toBeCloseTo(4 + 0.045);
    // Walls continuing in line have none
    expect(junctionStuds(first, [first, wall([0, 0], [-2, 0])])).toEqual([]);
  });
});

describe("wallFraming at corners", () => {
  const studLefts = (wallItem: FramingWallLike, walls: FramingWallLike[]) => {
    const ends = framingEnds(wallItem, walls);
    const length = Math.hypot(
      wallItem.to.x.metres - wallItem.from.x.metres,
      wallItem.to.y.metres - wallItem.from.y.metres,
    );
    const pieces = wallFraming(
      [{ left: -ends.start, right: length + ends.end, bottom: 0 }],
      2.4,
      [],
      SETTINGS,
      junctionStuds(wallItem, walls),
    );
    return of(pieces, "stud").map((stud) => Math.round(stud.xMin * 1000));
  };

  it("gives the wall that runs through a corner a stud inside the other's face, and the other nothing more", () => {
    const first = wall([0, 0], [3, 0]);
    const second = wall([3, 0], [3, 2]);
    const walls = [first, second];
    // The first runs through to 3.045, with its end stud there and another just inside the second's inner face
    const through = studLefts(first, walls);
    expect(through.slice(-2)).toEqual([Math.round((3 - 0.045 - M) * 1000), Math.round((3 + 0.045 - M) * 1000)]);
    expect(
      of(
        wallFraming([{ left: -0.045, right: 3.045, bottom: 0 }], 2.4, [], SETTINGS, junctionStuds(first, walls)),
        "blocking",
      ).some((piece) => close(piece.xMin, 3 - 0.045) && close(piece.xMax, 3 + 0.045 - M)),
    ).toBe(true);
    // The second stops at 0.045 from the corner and has just its end stud there
    expect(studLefts(second, walls)[0]).toBe(45);
    expect(studLefts(second, walls)[1]).toBeGreaterThan(90);
  });

  it("gives each of two walls continuing in line a stud beside a partition ending where they meet", () => {
    const left = wall([0, 0], [2, 0]);
    const right = wall([2, 0], [4, 0]);
    const partition = wall([2, 0], [2, 3]);
    const walls = [left, right, partition];
    expect(studLefts(left, walls).slice(-2)).toEqual([Math.round((2 - 0.045 - M) * 1000), Math.round((2 - M) * 1000)]);
    expect(studLefts(right, walls).slice(0, 2)).toEqual([0, 45]);
  });
});

describe("wallFraming with partitions", () => {
  it("adds the studs either side of a partition, with blocking between them, and keeps the regular ones clear", () => {
    const pieces = wallFraming([{ left: 0, right: 2.4, bottom: 0 }], 2.4, [], SETTINGS, [1.1 - M, 1.19]);
    const studs = of(pieces, "stud").map((stud) => Math.round(stud.xMin * 1000));
    // The regular stud at 1.2 m would overlap the one just past the partition, so is left out
    expect(studs).toEqual([0, 578, 1055, 1190, 1778, 2355]);
    // Each row of blocking now has a short piece across the gap between them
    expect(of(pieces, "blocking").filter((piece) => close(piece.xMin, 1.1) && close(piece.xMax, 1.19))).toHaveLength(3);
  });

  it("leaves out an extra stud that would run into an opening", () => {
    const hole = { left: 1, right: 2, bottom: 0, top: 2.1 };
    const pieces = wallFraming([{ left: 0, right: 3, bottom: 0 }], 2.4, [hole], SETTINGS, [1.5]);
    expect(of(pieces, "stud").some((stud) => close(stud.xMin, 1.5))).toBe(false);
  });
});
