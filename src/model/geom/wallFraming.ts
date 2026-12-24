/**
 * The pieces of a timber-framed wall's framing, laid out simply as a proof of concept: a bottom plate, a top plate,
 * studs at regular centres, a stud each side of each wall that ends against it (at a corner, inside the other wall's
 * face), and rows of blocking (dwangs or
 * noggings) evenly spaced between the plates. Each opening has a full-height stud each side (a "king stud"), a trimming
 * stud inside it (a "jack" or "trimmer") holding up a lintel (a "header") over the opening, a sill trimmer under a
 * window, and short studs above the lintel and under the sill (in New Zealand "jack studs", elsewhere "cripples").
 *
 * Everything is in metres in the wall's plane: `x` along the wall from its start and `y` up from the level's floor.
 * Each piece spans the wall's whole width.
 */

/** The thickness of every piece across its face, except a lintel's depth: plates, studs, blocking and trimmers. */
export const FRAMING_MEMBER_METRES = 0.045;

/** How a wall is framed: how far apart its studs' centres are, in metres, and how many rows of blocking it has. */
export type FramingSettings = { studCentreSpacing: number; blockingRows: number };

export type FramingPieceKind =
  "bottomPlate" | "topPlate" | "stud" | "trimmingStud" | "blocking" | "lintel" | "sillTrimmer";

export type FramingPiece = { kind: FramingPieceKind; xMin: number; xMax: number; yMin: number; yMax: number };

/** A stretch of wall from `left` to `right` that stands on a floor at `bottom`. */
export type FramingStretch = { left: number; right: number; bottom: number };

/** An opening's hole through the framing, and how deep its lintel is (by default one member's thickness). */
export type FramingHole = { left: number; right: number; bottom: number; top: number; lintelDepth?: number };

/**
 * How deep a lintel is over an opening `width` metres wide, in a wall that carries load: deeper for wider openings, as a
 * simple rule rather than from span tables. Elsewhere a lintel is a single flat member.
 */
export const loadBearingLintelDepth = (width: number) => (width <= 1.2 ? 0.14 : width <= 2.4 ? 0.19 : 0.24);

type Interval = [number, number];

const EPSILON = 1e-6;

/** The parts of `[from, to]` left after taking away `cuts`. */
const subtract = (from: number, to: number, cuts: Interval[]): Interval[] => {
  let parts: Interval[] = [[from, to]];
  for (const [cutFrom, cutTo] of cuts) {
    parts = parts.flatMap(([a, b]): Interval[] => {
      if (cutTo <= a || cutFrom >= b) return [[a, b]];
      return [...(cutFrom > a ? [[a, cutFrom] as Interval] : []), ...(cutTo < b ? [[cutTo, b] as Interval] : [])];
    });
  }
  return parts.filter(([a, b]) => b - a > EPSILON);
};

/**
 * The framing of a wall up to `height`, along each of its stretches, around the holes for its openings, with studs
 * whose left sides are at `extraStuds` as well as those at regular centres (see `junctionStuds`), where they lie within
 * a stretch and clear of its end studs and its holes and their studs.
 */
export const wallFraming = (
  stretches: readonly FramingStretch[],
  height: number,
  holes: readonly FramingHole[],
  settings: FramingSettings,
  extraStuds: readonly number[] = [],
): FramingPiece[] => stretches.flatMap((stretch) => stretchFraming(stretch, height, holes, settings, extraStuds));

const stretchFraming = (
  { left, right, bottom }: FramingStretch,
  height: number,
  allHoles: readonly FramingHole[],
  { studCentreSpacing: spacing, blockingRows }: FramingSettings,
  extraStuds: readonly number[],
) => {
  const m = FRAMING_MEMBER_METRES;
  const pieces: FramingPiece[] = [];
  const add = (kind: FramingPieceKind, xMin: number, xMax: number, yMin: number, yMax: number) => {
    if (xMax - xMin > EPSILON && yMax - yMin > EPSILON) pieces.push({ kind, xMin, xMax, yMin, yMax });
  };
  // Too short or too narrow a stretch is one solid piece
  if (right - left < 2 * m || height - bottom < 3 * m) {
    add("stud", left, right, bottom, height);
    return pieces;
  }
  const holes = allHoles
    .filter((hole) => hole.left < right && hole.right > left && hole.bottom < height && hole.top > bottom)
    .map((hole) => ({ ...hole, left: Math.max(left, hole.left), right: Math.min(right, hole.right) }));

  // The plates stop at holes that reach them, such as doorways
  const plateBottom = bottom + m;
  const plateTop = height - m;
  for (const [a, b] of subtract(
    left,
    right,
    holes.filter((hole) => hole.bottom < plateBottom).map((hole): Interval => [hole.left, hole.right]),
  )) {
    add("bottomPlate", a, b, bottom, plateBottom);
  }
  for (const [a, b] of subtract(
    left,
    right,
    holes.filter((hole) => hole.top > plateTop).map((hole): Interval => [hole.left, hole.right]),
  )) {
    add("topPlate", a, b, plateTop, height);
  }

  // Each hole's lintel sits on the trimming studs either side, between the full-height studs, and its sill trimmer
  // under it between the trimming studs
  const clampX = (x: number) => Math.min(right, Math.max(left, x));
  const lintelTop = (hole: FramingHole) => Math.min(plateTop, hole.top + (hole.lintelDepth ?? m));
  for (const hole of holes) {
    if (hole.top < plateTop) add("lintel", clampX(hole.left - m), clampX(hole.right + m), hole.top, lintelTop(hole));
    if (hole.bottom > plateBottom)
      add("sillTrimmer", hole.left, hole.right, Math.max(plateBottom, hole.bottom - m), hole.bottom);
  }
  // Where studs and blocking are kept out: each lintel, and each hole with its sill trimmer
  const blocked = holes.flatMap((hole) => [
    ...(hole.top < plateTop
      ? [{ left: hole.left - m, right: hole.right + m, bottom: hole.top, top: lintelTop(hole) }]
      : []),
    {
      left: hole.left,
      right: hole.right,
      bottom: hole.bottom <= plateBottom ? -Infinity : Math.max(plateBottom, hole.bottom - m),
      top: hole.top >= plateTop ? Infinity : hole.top,
    },
  ]);

  // Studs, by where their left sides are: one at each end, a full-height stud each side of each hole, the extra ones
  // where they don't run into a hole or its studs, and the rest at regular centres, except where they'd crowd those
  const clampStud = (x: number) => Math.min(right - m, Math.max(left, x));
  const extra = extraStuds.filter(
    (x) =>
      // Clear of the end studs
      x >= left + m - EPSILON &&
      x + m <= right - m + EPSILON &&
      holes.every((hole) => x + m <= hole.left - 2 * m + EPSILON || x >= hole.right + 2 * m - EPSILON),
  );
  // Trimming studs beside each hole, except where the stretch ends at the hole and there's no room for one
  const trimming = holes.flatMap((hole) =>
    [hole.left - m, hole.right]
      .filter((x) => x >= left - EPSILON && x + m <= right + EPSILON)
      .map((x) => ({ x, top: Math.min(plateTop, hole.top) })),
  );
  const fixed = [
    left,
    right - m,
    ...holes.flatMap((hole) => [hole.left - 2 * m, hole.right + m]).map(clampStud),
    ...extra,
  ];
  const regular: number[] = [];
  for (let k = Math.ceil((left + m / 2) / spacing); k * spacing - m / 2 < right; k++) {
    const x = k * spacing - m / 2;
    const clear = [...fixed, ...trimming.map((stud) => stud.x)].every((other) => Math.abs(other - x) >= m - EPSILON);
    // Inside a hole, a stud is cut short over and under it
    const insideHole = holes.some((hole) => x >= hole.left - EPSILON && x + m <= hole.right + EPSILON);
    const besideHole = holes.some((hole) => x < hole.right + 2 * m && x + m > hole.left - 2 * m);
    if (x >= left && x + m <= right && clear && (insideHole || !besideHole)) regular.push(x);
  }
  const studs = [...new Set([...fixed, ...regular].map((x) => Math.round(x * 1e6) / 1e6))].sort((a, b) => a - b);
  const cutsAt = (xMin: number, xMax: number, yMin: number, yMax: number) =>
    blocked.some(
      (hole) => hole.left < xMax - EPSILON && hole.right > xMin + EPSILON && hole.bottom < yMax && hole.top > yMin,
    );
  for (const x of studs) {
    const cuts = blocked
      .filter((hole) => hole.left < x + m - EPSILON && hole.right > x + EPSILON)
      .map((hole): Interval => [hole.bottom, hole.top]);
    for (const [a, b] of subtract(plateBottom, plateTop, cuts)) add("stud", x, x + m, a, b);
  }
  // From the bottom plate up to the lintel, or to the top plate for a hole that reaches it
  for (const stud of trimming) add("trimmingStud", stud.x, stud.x + m, plateBottom, stud.top);

  // Blocking between each pair of neighbouring studs at its height, where neither a hole nor its lintel or sill
  // trimmer is in the way
  const vertical = pieces.filter((piece) => piece.kind === "stud" || piece.kind === "trimmingStud");
  for (let row = 1; row <= blockingRows; row++) {
    const centre = plateBottom + ((plateTop - plateBottom) * row) / (blockingRows + 1);
    const yMin = centre - m / 2;
    const yMax = centre + m / 2;
    const across = vertical
      .filter((piece) => piece.yMin <= yMin + EPSILON && piece.yMax >= yMax - EPSILON)
      .sort((a, b) => a.xMin - b.xMin);
    for (let i = 0; i < across.length - 1; i++) {
      const xMin = across[i].xMax;
      const xMax = across[i + 1].xMin;
      if (xMax - xMin > EPSILON && !cutsAt(xMin, xMax, yMin, yMax)) add("blocking", xMin, xMax, yMin, yMax);
    }
  }
  return pieces;
};

/** The parts of a wall that framing at its ends depends on. */
export type FramingWall = {
  from: { x: { metres: number }; y: { metres: number } };
  to: { x: { metres: number }; y: { metres: number } };
  width: { metres: number };
};

// How close, in metres, a wall's end must be to another wall's line or end to meet it
const MEETS_METRES = 0.0005;
// Walls closer than this to parallel, by the sine of the angle between them, don't stop against each other
const PARALLEL_SINE = 0.01;
// Walls further than this from parallel meet square
const SQUARE_SINE = 0.9999;

/** Whether no other wall in `walls` meets one end of a wall, at its end or along its side. */
export const isFreeEnd = (wall: FramingWall, atEnd: boolean, walls: readonly FramingWall[]) => {
  const point = atEnd ? wall.to : wall.from;
  return walls.every((other) => {
    if (other === wall) return true;
    const x = other.from.x.metres;
    const y = other.from.y.metres;
    const length = Math.hypot(other.to.x.metres - x, other.to.y.metres - y);
    const dx = (other.to.x.metres - x) / length;
    const dy = (other.to.y.metres - y) / length;
    const along = (point.x.metres - x) * dx + (point.y.metres - y) * dy;
    const across = Math.abs((point.x.metres - x) * dy - (point.y.metres - y) * dx);
    return across > MEETS_METRES || along < -MEETS_METRES || along > length + MEETS_METRES;
  });
};

/** Whether `other` starts or ends at one end of a wall and carries on from there in line with it. */
export const isInLineAtEnd = (wall: FramingWall, atEnd: boolean, other: FramingWall) => {
  const [joint, back] = atEnd ? [wall.to, wall.from] : [wall.from, wall.to];
  const apart = (p: FramingWall["from"], q: FramingWall["from"]) =>
    Math.hypot(p.x.metres - q.x.metres, p.y.metres - q.y.metres);
  const far = apart(other.from, joint) < MEETS_METRES ? other.to : other.from;
  if (apart(far === other.to ? other.from : other.to, joint) >= MEETS_METRES) return false;
  const out = { x: joint.x.metres - back.x.metres, y: joint.y.metres - back.y.metres };
  const on = { x: far.x.metres - joint.x.metres, y: far.y.metres - joint.y.metres };
  const lengths = Math.hypot(out.x, out.y) * Math.hypot(on.x, on.y);
  return out.x * on.x + out.y * on.y > 0 && Math.abs(out.x * on.y - out.y * on.x) < PARALLEL_SINE * lengths;
};

/**
 * Where to put the extra studs in a wall that other walls end against, by their left sides along the wall from its
 * start, in metres: one just past each face of each wall that ends on its line, so that that wall and the linings in
 * the corners either side of it have something to be fixed to. The blocking between them, in its rows, completes the
 * "T" of a partition. A wall at an angle crosses more of the wall, by its width over the sine of the angle.
 *
 * At a corner, or where a partition meets two walls continuing in line, one of the two studs lies past the end of the
 * wall's framing, or on its end stud, and `wallFraming` leaves it out: the wall that runs through a corner gets a stud
 * just inside the other's inner face, with blocking between it and its end stud (a "three-stud corner", with the other
 * wall's end stud), and the wall that stops against it gets nothing more.
 */
export const junctionStuds = (wall: FramingWall, walls: readonly FramingWall[]): number[] => {
  const m = FRAMING_MEMBER_METRES;
  const x = wall.from.x.metres;
  const y = wall.from.y.metres;
  const length = Math.hypot(wall.to.x.metres - x, wall.to.y.metres - y);
  const dx = (wall.to.x.metres - x) / length;
  const dy = (wall.to.y.metres - y) / length;
  return walls.flatMap((other) => {
    if (other === wall) return [];
    const otherLength = Math.hypot(other.to.x.metres - other.from.x.metres, other.to.y.metres - other.from.y.metres);
    const sine = Math.abs(
      ((other.to.x.metres - other.from.x.metres) * dy - (other.to.y.metres - other.from.y.metres) * dx) / otherLength,
    );
    if (sine <= PARALLEL_SINE) return [];
    return [other.from, other.to].flatMap((point) => {
      const along = (point.x.metres - x) * dx + (point.y.metres - y) * dy;
      const across = Math.abs((point.x.metres - x) * dy - (point.y.metres - y) * dx);
      if (across > MEETS_METRES || along < -MEETS_METRES || along > length + MEETS_METRES) return [];
      const half = other.width.metres / 2 / sine;
      return [along - half - m, along + half];
    });
  });
};

/**
 * Whether each end of a wall can show its end face, which its linings then cover: a free end, or one where a wall
 * meets at an angle other than square, where the boxes of framing overlap and poke out past each other's faces.
 */
export const exposedEnds = (wall: FramingWall, walls: readonly FramingWall[]) => {
  const exposed = (atEnd: boolean) => {
    if (isFreeEnd(wall, atEnd, walls)) return true;
    const point = atEnd ? wall.to : wall.from;
    const ownDx = wall.to.x.metres - wall.from.x.metres;
    const ownDy = wall.to.y.metres - wall.from.y.metres;
    const ownLength = Math.hypot(ownDx, ownDy);
    return walls.some((other) => {
      if (other === wall) return false;
      const x = other.from.x.metres;
      const y = other.from.y.metres;
      const length = Math.hypot(other.to.x.metres - x, other.to.y.metres - y);
      const dx = (other.to.x.metres - x) / length;
      const dy = (other.to.y.metres - y) / length;
      const along = (point.x.metres - x) * dx + (point.y.metres - y) * dy;
      const across = Math.abs((point.x.metres - x) * dy - (point.y.metres - y) * dx);
      if (across > MEETS_METRES || along < -MEETS_METRES || along > length + MEETS_METRES) return false;
      const sine = Math.abs((ownDx * dy - ownDy * dx) / ownLength);
      return sine > PARALLEL_SINE && sine < SQUARE_SINE;
    });
  };
  return { start: exposed(false), end: exposed(true) };
};

/**
 * How far a wall's framing reaches past each of its ends, in metres, negative where it stops short. A wall ending
 * against the side of another stops at that wall's face, as a partition's end stud is against the wall it meets. At a
 * corner, the wall that comes first in `walls` runs through to the far faces of the others, which stop against it.
 * Where the wall continues in line into another wall, it reaches just to its end, and walls ending there from the side
 * stop against both. A free end, where no wall meets it, reaches past by half the wall's width, as its outline does in
 * plan, where its linings end. Where any wall meets at an angle other than square, the walls there all reach past the point
 * where their lines meet by half their width, overlapping, as a box can't be mitred; this matches their outline in
 * plan, which their linings follow. `walls` are those whose framing is drawn, including
 * `wall`.
 */
export const framingEnds = (wall: FramingWall, walls: readonly FramingWall[]): { start: number; end: number } => {
  const line = (other: FramingWall) => {
    const x = other.from.x.metres;
    const y = other.from.y.metres;
    const length = Math.hypot(other.to.x.metres - x, other.to.y.metres - y);
    return { x, y, length, dx: (other.to.x.metres - x) / length, dy: (other.to.y.metres - y) / length };
  };
  const own = line(wall);
  const reach = (atEnd: boolean) => {
    if (isFreeEnd(wall, atEnd, walls)) return wall.width.metres / 2;
    const point = atEnd ? { x: wall.to.x.metres, y: wall.to.y.metres } : { x: own.x, y: own.y };
    // The direction out of the wall at this end
    const out = atEnd ? { x: own.dx, y: own.dy } : { x: -own.dx, y: -own.dy };
    const sine = (other: ReturnType<typeof line>) => Math.abs(out.x * other.dy - out.y * other.dx);
    let through = 0;
    let angled = false;
    // Walls ending at this point, each with the direction out of it there
    const ending: { other: FramingWall; out: { x: number; y: number } }[] = [];
    for (const other of walls) {
      if (other === wall) continue;
      const o = line(other);
      const along = (point.x - o.x) * o.dx + (point.y - o.y) * o.dy;
      const across = Math.abs((point.x - o.x) * o.dy - (point.y - o.y) * o.dx);
      if (across > MEETS_METRES || along < -MEETS_METRES || along > o.length + MEETS_METRES) continue;
      if (sine(o) > PARALLEL_SINE && sine(o) < SQUARE_SINE) angled = true;
      if (along > MEETS_METRES && along < o.length - MEETS_METRES) {
        // Against the other's side
        if (sine(o) > PARALLEL_SINE) through = Math.max(through, other.width.metres / 2 / sine(o));
      } else {
        const atOtherEnd = along >= o.length - MEETS_METRES;
        ending.push({ other, out: atOtherEnd ? { x: o.dx, y: o.dy } : { x: -o.dx, y: -o.dy } });
      }
    }
    if (angled) return wall.width.metres / 2;
    if (through > 0) return -through;
    const inLine = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.abs(a.x * b.y - a.y * b.x) <= PARALLEL_SINE && a.x * b.x + a.y * b.y < 0;
    // Continuing in line into another wall
    if (ending.some(({ out: other }) => inLine(out, other))) return 0;
    // Against two walls that continue in line into each other
    const lined = ending.filter(({ out: a }) => ending.some(({ out: b }) => inLine(a, b)));
    if (lined.length > 0) {
      return -Math.max(
        ...lined.map(({ other }) => other.width.metres / 2 / Math.max(sine(line(other)), PARALLEL_SINE)),
      );
    }
    const corner = ending.filter(({ other }) => sine(line(other)) > PARALLEL_SINE);
    if (corner.length === 0) return 0;
    const first = [wall, ...corner.map(({ other }) => other)].reduce((a, b) =>
      walls.indexOf(b) < walls.indexOf(a) ? b : a,
    );
    if (first === wall) {
      return Math.max(...corner.map(({ other }) => other.width.metres / 2 / sine(line(other))));
    }
    return -first.width.metres / 2 / sine(line(first));
  };
  return { start: reach(false), end: reach(true) };
};
