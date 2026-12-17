/**
 * A weighted straight skeleton, from which a roof's planes are worked out. Each edge of a polygon moves inwards at its
 * own speed as time passes, and time is height: a sloped edge's line moves in by the run of its slope for each unit
 * of rise (1 / tan(pitch)), and a gable's, at speed 0, stays where it is, its plane vertical. The polygon shrinks,
 * its edges shortening until they vanish (an edge event) and its reflex corners running into edges opposite and
 * splitting it (a split event), until nothing is left. What each edge sweeps is its plane's face, and the corners'
 * paths are the hips and valleys. Events are found by trying every pair, as a roof has few edges.
 */

export type Vec = { x: number; y: number };

/**
 * A moving line: the points x with `n·x = c + speed·t` at time t, with `n` the unit normal pointing into the polygon.
 */
/**
 * A line of a polygon, `n·x = c + speed·t` at time t, with `n` its inward unit normal. `joint` is where it meets the
 * line before it at the start, needed where they are parallel and so don't cross.
 */
export type SkeletonLine = { n: Vec; c: number; speed: number; joint?: Vec };

/** What an edge swept between two times: from `from` (at `fromTime`) to `to` (at `toTime`), each [start, end]. */
export type SweptQuad = { edge: number; points: [Vec, Vec, Vec, Vec]; times: [number, number, number, number] };

/** The path of a corner between two times. A valley's corner is reflex; a verge's runs along a gable's line. */
export type CornerPath = { from: Vec; to: Vec; fromTime: number; toTime: number; reflex: boolean; verge: boolean };

/** Where part of the polygon closed up along a line, as a ridge does. */
export type Ridge = { from: Vec; to: Vec; time: number };

export type Skeleton = { quads: SweptQuad[]; paths: CornerPath[]; ridges: Ridge[] };

// Points closer than this, in metres, are the same point
const EPSILON = 1e-6;
const MAX_STEPS = 10000;

type Vertex = { p: Vec; v: Vec; in: number; out: number };

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
const add = (a: Vec, b: Vec, scale = 1): Vec => ({ x: a.x + b.x * scale, y: a.y + b.y * scale });
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
/** The direction along a line, with the inside on its left. */
const along = (line: SkeletonLine): Vec => ({ x: line.n.y, y: -line.n.x });

/** Where two lines meet at time t, and how fast that point moves; for parallel lines, undefined. */
const meeting = (a: SkeletonLine, b: SkeletonLine, time: number): { p: Vec; v: Vec } | undefined => {
  const determinant = cross(a.n, b.n);
  if (Math.abs(determinant) < 1e-12) return undefined;
  const ca = a.c + a.speed * time;
  const cb = b.c + b.speed * time;
  return {
    p: { x: (ca * b.n.y - a.n.y * cb) / determinant, y: (a.n.x * cb - ca * b.n.x) / determinant },
    v: { x: (a.speed * b.n.y - a.n.y * b.speed) / determinant, y: (a.n.x * b.speed - a.speed * b.n.x) / determinant },
  };
};

/** A corner's position and velocity at time t; corners between parallel lines move straight in at the first's speed. */
/**
 * The corners where one line meets the next at time t, near `at` if given. Parallel lines, as an eaves in line with a
 * gable, don't meet: a step across them joins them, a static line added to `lines`, with a corner at each end.
 */
const corners = (lines: SkeletonLine[], incoming: number, outgoing: number, time: number, at?: Vec): Vertex[] => {
  const a = lines[incoming];
  const b = lines[outgoing];
  const met = meeting(a, b, time);
  if (met) return [{ p: met.p, v: met.v, in: incoming, out: outgoing }];
  const joint = at ?? b.joint ?? { x: 0, y: 0 };
  if (dot(a.n, b.n) <= 0) return [{ p: joint, v: { x: 0, y: 0 }, in: incoming, out: outgoing }];
  // Where each line's front is, across from the joint
  const onto = (line: SkeletonLine): Vertex => {
    const offset = line.c + line.speed * time - dot(line.n, joint);
    return {
      p: { x: joint.x + line.n.x * offset, y: joint.y + line.n.y * offset },
      v: { x: line.n.x * line.speed, y: line.n.y * line.speed },
      in: incoming,
      out: outgoing,
    };
  };
  const first = onto(a);
  const second = onto(b);
  // The step runs from the first line's front to the second's, or while they are together, the way they will part
  const apart = dot(a.n, { x: second.p.x - first.p.x, y: second.p.y - first.p.y });
  const sense = Math.abs(apart) >= EPSILON ? Math.sign(apart) : Math.sign(b.speed - a.speed);
  if (sense === 0) return [{ ...first, out: outgoing }];
  const direction = { x: a.n.x * sense, y: a.n.y * sense };
  // Inside on its left
  const n = { x: -direction.y, y: direction.x };
  const step = lines.push({ n, c: dot(n, joint), speed: 0 }) - 1;
  return [
    { ...first, out: step },
    { ...second, in: step },
  ];
};

const isReflex = (lines: readonly SkeletonLine[], vertex: Vertex) =>
  cross(along(lines[vertex.in]), along(lines[vertex.out])) < -1e-12;

const signedArea = (points: readonly Vec[]) =>
  points.reduce((sum, point, index) => sum + cross(point, points[(index + 1) % points.length]), 0) / 2;

const distanceToSegment = (point: Vec, a: Vec, b: Vec) => {
  const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (length2 === 0) return distance(point, a);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length2));
  return distance(point, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
};

/** The time until the next event in a polygon, or Infinity if nothing more happens. */
const nextEvent = (lines: readonly SkeletonLine[], vertices: readonly Vertex[], time: number) => {
  let soonest = Infinity;
  const count = vertices.length;
  for (let index = 0; index < count; index++) {
    // An edge shortening to nothing
    const a = vertices[index];
    const b = vertices[(index + 1) % count];
    const direction = along(lines[a.out]);
    const length = dot(direction, { x: b.p.x - a.p.x, y: b.p.y - a.p.y });
    const rate = dot(direction, { x: b.v.x - a.v.x, y: b.v.y - a.v.y });
    if (rate < -1e-12) soonest = Math.min(soonest, Math.max(0, -length / rate));
  }
  for (let index = 0; index < count; index++) {
    // A reflex corner running into an edge that isn't its own
    const reflex = vertices[index];
    if (!isReflex(lines, reflex)) continue;
    for (let start = 0; start < count; start++) {
      const end = (start + 1) % count;
      if (start === index || end === index) continue;
      const line = lines[vertices[start].out];
      const gap = dot(line.n, reflex.p) - (line.c + line.speed * time);
      const rate = dot(line.n, reflex.v) - line.speed;
      if (rate >= -1e-12 || gap < -EPSILON) continue;
      const wait = Math.max(0, -gap / rate);
      if (wait >= soonest) continue;
      // Only if it meets the edge between its ends then
      const hit = add(reflex.p, reflex.v, wait);
      const from = add(vertices[start].p, vertices[start].v, wait);
      const to = add(vertices[end].p, vertices[end].v, wait);
      const direction = along(line);
      const span = dot(direction, { x: to.x - from.x, y: to.y - from.y });
      const offset = dot(direction, { x: hit.x - from.x, y: hit.y - from.y });
      if (offset > -EPSILON && offset < span + EPSILON) soonest = wait;
    }
  }
  return soonest;
};

/**
 * Tidies a polygon at an event: corners that met become one, and a corner lying on an edge that isn't its own splits
 * the polygon in two there. Each corner's velocity is worked out afresh. Polygons that have closed up are recorded as
 * ridges and dropped.
 */
const settle = (lines: SkeletonLine[], start: Vertex[], time: number, ridges: Ridge[]): Vertex[][] => {
  let vertices = start;
  for (let guard = 0; guard < MAX_STEPS; guard++) {
    let changed = false;
    for (let index = 0; index < vertices.length && vertices.length > 1; index++) {
      const next = (index + 1) % vertices.length;
      if (distance(vertices[index].p, vertices[next].p) >= EPSILON) continue;
      const a = vertices[index];
      const b = vertices[next];
      const merged: Vertex = {
        p: { x: (a.p.x + b.p.x) / 2, y: (a.p.y + b.p.y) / 2 },
        v: { x: 0, y: 0 },
        in: a.in,
        out: b.out,
      };
      vertices =
        next === 0
          ? [merged, ...vertices.slice(1, index)]
          : [...vertices.slice(0, index), merged, ...vertices.slice(next + 1)];
      changed = true;
      break;
    }
    if (changed) continue;
    if (vertices.length < 3) break;
    for (let index = 0; index < vertices.length && !changed; index++) {
      for (let edge = 0; edge < vertices.length; edge++) {
        const end = (edge + 1) % vertices.length;
        if (edge === index || end === index) continue;
        if (distanceToSegment(vertices[index].p, vertices[edge].p, vertices[end].p) >= EPSILON) continue;
        // Split: one part runs from after the corner to the edge's start, the other from the edge's end to before it
        const reflex = vertices[index];
        const count = vertices.length;
        const first: Vertex[] = [{ ...reflex, in: vertices[edge].out }];
        for (let step = (index + 1) % count; step !== end; step = (step + 1) % count) first.push(vertices[step]);
        const second: Vertex[] = [{ ...reflex, out: vertices[edge].out }];
        for (let step = end; step !== index; step = (step + 1) % count) second.push(vertices[step]);
        return [...settle(lines, first, time, ridges), ...settle(lines, second, time, ridges)];
      }
    }
    break;
  }
  const closed = (points: readonly Vec[]) => points.length < 3 || Math.abs(signedArea(points)) < EPSILON * EPSILON;
  if (closed(vertices.map(({ p }) => p))) {
    vertices.forEach((vertex, index) => {
      const next = vertices[(index + 1) % vertices.length];
      // A closed-up polygon goes along its ridge and back, so each part of the ridge is recorded once
      if (vertices.length === 2 && index === 1) return;
      if (distance(vertex.p, next.p) >= EPSILON) ridges.push({ from: vertex.p, to: next.p, time });
    });
    return [];
  }
  return [vertices.flatMap((vertex) => corners(lines, vertex.in, vertex.out, time, vertex.p))];
};

/**
 * The skeleton of the polygon whose edges lie on `lines`, in order with the inside on their left, from `startTime`,
 * when its corners are where neighbouring lines meet. Corners between parallel neighbouring lines must be avoided, by
 * joining such lines first.
 */
export const straightSkeleton = (given: readonly SkeletonLine[], startTime: number): Skeleton => {
  const quads: SweptQuad[] = [];
  const paths: CornerPath[] = [];
  const ridges: Ridge[] = [];
  // With steps added after the given lines
  const lines = [...given];
  const first = given.flatMap((_, index) =>
    corners(lines, (index - 1 + given.length) % given.length, index, startTime),
  );
  const pending: { vertices: Vertex[]; time: number }[] = settle(lines, first, startTime, ridges).map((vertices) => ({
    vertices,
    time: startTime,
  }));
  for (let step = 0; step < MAX_STEPS && pending.length > 0; step++) {
    const { vertices, time } = pending.pop()!;
    const wait = nextEvent(lines, vertices, time);
    if (!Number.isFinite(wait)) continue;
    const later = time + wait;
    const moved = vertices.map((vertex) => ({ ...vertex, p: add(vertex.p, vertex.v, wait) }));
    vertices.forEach((vertex, index) => {
      const next = (index + 1) % vertices.length;
      quads.push({
        edge: vertex.out,
        points: [vertex.p, vertices[next].p, moved[next].p, moved[index].p],
        times: [time, time, later, later],
      });
      paths.push({
        from: vertex.p,
        to: moved[index].p,
        fromTime: time,
        toTime: later,
        reflex: isReflex(lines, vertex),
        verge: lines[vertex.in].speed === 0 || lines[vertex.out].speed === 0,
      });
    });
    for (const polygon of settle(lines, moved, later, ridges)) pending.push({ vertices: polygon, time: later });
  }
  return { quads, paths, ridges };
};
