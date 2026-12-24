import { difference, intersection, union, type Polygon, type Ring } from "polygon-clipping";
import { claddingDepth, resolveWallCladding, type WallCladding } from "../cladding";
import type { Room } from "../Room";
import type { Wall, WallFace } from "../Wall";
import { openingRectangle } from "./openingLining";
import { roomPolygon } from "./roomPolygon";
import { isFreeEnd, isInLineAtEnd } from "./wallFraming";
import { boundsOf, frame, framingOutline, MIN_AREA, overlaps, roomInterior, strip } from "./wallLinings";

/**
 * A stretch of wall cladding: where one face of a wall is exterior and clad. `room` is the outdoor room against it,
 * whose cladding it is, or undefined outside every room or against an attic space, where the level's scopes give it. Its
 * outline is in plan metres. `from` and `to` are how far along the wall it reaches, in metres from the wall's start,
 * and `near` and `far` how far its faces are from the wall's line (positive towards face A): `near` is the framing's
 * face and `far` the cladding's outermost face.
 */
export type WallCladdingPiece = {
  wall: Wall;
  face: WallFace;
  room?: Room;
  cladding: WallCladding;
  polygon: Polygon;
  from: number;
  to: number;
  near: number;
  far: number;
};

// Where faces are exterior, each with its cladding
type Region = { room?: Room; cladding: WallCladding; area: Polygon[] };

// A face's band before it is cut at corners: `core` beside its framing, and `corner` past joined ends, where no
// face's core reaches
type Band = {
  wall: Wall;
  face: WallFace;
  sign: number;
  region: Region;
  near: number;
  far: number;
  core: Polygon[];
  corner: Polygon[];
};

/**
 * The half of the plane, around `around`, where `m · p + c` is more than 0, as a polygon large enough to cover it.
 */
const halfPlane = (m: { x: number; y: number }, c: number, around: Polygon[]): Polygon => {
  const { minX, minY, maxX, maxY } = boundsOf(around);
  const size = Math.hypot(maxX - minX, maxY - minY) * 2 + 1;
  const length = Math.hypot(m.x, m.y);
  const unit = { x: m.x / length, y: m.y / length };
  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  // The point on the line nearest the centre
  const distance = (m.x * centre.x + m.y * centre.y + c) / length;
  const on = { x: centre.x - unit.x * distance, y: centre.y - unit.y * distance };
  const along = { x: -unit.y * size, y: unit.x * size };
  const out = { x: unit.x * 2 * size, y: unit.y * 2 * size };
  const ring: Ring = [
    [on.x + along.x, on.y + along.y],
    [on.x - along.x, on.y - along.y],
    [on.x - along.x + out.x, on.y - along.y + out.y],
    [on.x + along.x + out.x, on.y + along.y + out.y],
    [on.x + along.x, on.y + along.y],
  ];
  return [ring];
};

// Clipping fails on edges that nearly but don't quite meet, as where walls are worked out from different corners, so
// results are snapped to the nearest micrometre, as for floors
const snap = (polygon: Polygon): Polygon =>
  polygon.map((ring) => ring.map(([x, y]): [number, number] => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));
const meet = (...polygons: Parameters<typeof intersection>) => intersection(...polygons).map(snap);
const cut = (...polygons: Parameters<typeof difference>) => difference(...polygons).map(snap);
const join = (...polygons: Parameters<typeof union>) => union(...polygons).map(snap);

// How far a mitre is moved towards the band that gives up the part beyond it
const MITRE_SLACK_METRES = 2e-6;

/** The area of a ring, in square metres. */
export const ringArea = (ring: Ring) =>
  Math.abs(
    ring.reduce((sum, [x, y], index) => {
      const [nextX, nextY] = ring[(index + 1) % ring.length];
      return sum + x * nextY - nextX * y;
    }, 0),
  ) / 2;

/** `polygons` less `cuts`, if they meet. */
const minus = (polygons: Polygon[], cuts: Polygon[]) =>
  polygons.length === 0 || cuts.length === 0 || !overlaps(boundsOf(polygons), boundsOf(cuts))
    ? polygons
    : cut(polygons, cuts);

/**
 * How far a point is out from the framing's face on a band's side, as `m · p + c`: linear, as the point is on that
 * side.
 */
const outFromFraming = (band: Band) => {
  const { direction, fromX, fromY } = frame(band.wall);
  const normal = { x: -direction.y, y: direction.x };
  const m = { x: band.sign * normal.x, y: band.sign * normal.y };
  return { m, c: -(m.x * fromX + m.y * fromY) - band.wall.width.metres / 2 };
};

/**
 * The cladding of a level's walls. Each non-virtual wall face is clad where it is exterior: outside every room, by the
 * level's cladding, against an outdoor room, by that room's, or against an attic space, by the level's, as it shows
 * only above the roof. The band is as deep as the cladding
 * (its cavity and thickness) beside the framing, clipped to where the face is exterior, less the framing of every wall.
 * Each face's band runs beside its framing; past an end joined to another wall, it fills in only where no face's band
 * beside its framing reaches, as at an outside corner. Where two bands meet, at outside and inside corners, they are
 * cut where they are equally far from each wall's framing, which mitres them; walls in line meet square, the first in
 * `walls` running through. A free end of a wall ends its cladding square with its framing. Outlines are snapped to the
 * micrometre for clipping; if clipping a face's band at its corners fails all the same, it keeps its band beside its
 * framing alone. With `cutOpenings`, the openings are cut out of the outlines. Walls and rooms of different levels, as
 * of several buildings, are worked out level by level.
 */
export const wallCladdingPieces = (
  level: { walls: readonly Wall[]; rooms: readonly Room[] },
  { cutOpenings = false } = {},
): WallCladdingPiece[] => {
  const levels = [...new Set(level.walls.map((wall) => wall.level))];
  return levels.flatMap((owner) =>
    levelCladdingPieces(
      level.walls.filter((wall) => wall.level === owner),
      level.rooms.filter((room) => room.level === owner),
      cutOpenings,
    ),
  );
};

/**
 * The framing that cladding is cut round: every wall's, but with a glazed wall's frame taken as deep as the framing of a
 * clad wall that carries on in line with it, as far from their join as that wall's cladding, `depth` deep, reaches.
 * Otherwise a frame deeper than the framing would notch the ends of the boards, which then wouldn't meet those over it.
 */
const claddingFraming = (walls: readonly Wall[], depth: number) => {
  const framed = walls.filter((wall) => !wall.virtual && !wall.glazed);
  const outlines: Polygon[] = framingOutline(framed) ?? [];
  for (const wall of walls) {
    if (wall.virtual || !wall.glazed) continue;
    const half = wall.width.metres / 2;
    const { length } = frame(wall);
    const joined = [false, true].map((atEnd) => framed.find((other) => isInLineAtEnd(wall, atEnd, other)));
    // How far in from each end the frame has its own depth
    const [start, end] = joined.map((other) => (other ? Math.min(length, other.width.metres / 2 + depth) : -half));
    if (length - end > start) outlines.push([strip(wall, -half, half, 0, start, length - end)]);
    const [atStart, atEnd] = joined.map((other) => (other ? other.width.metres / 2 : 0));
    if (atStart) outlines.push([strip(wall, -atStart, atStart, 0, 0, start)]);
    if (atEnd) outlines.push([strip(wall, -atEnd, atEnd, 0, length - end, length)]);
  }
  return outlines.length > 0 ? union(outlines[0], ...outlines.slice(1)) : undefined;
};

const levelCladdingPieces = (walls: readonly Wall[], rooms: readonly Room[], cutOpenings: boolean) => {
  // Glazed walls aren't clad
  const framed = walls.filter((wall) => !wall.virtual && !wall.glazed);
  const levelScopes = framed[0]?.level?.defaultsScopes() ?? [];
  const levelCladding = resolveWallCladding(levelScopes);
  const depths = [levelCladding, ...rooms.map((room) => resolveWallCladding(room.defaultsScopes()))].map((cladding) =>
    cladding ? claddingDepth(cladding).metres : 0,
  );
  const framing = claddingFraming(walls, Math.max(...depths))?.map(snap);
  if (!framing) return [];
  const regions: Region[] = [];
  const outlines: Polygon[] = [];
  for (const room of rooms) {
    const corners = roomPolygon(room);
    if (corners.length < 3) continue;
    outlines.push([[...corners.map(({ x, y }): [number, number] => [x, y]), [corners[0].x, corners[0].y]]]);
    if (!room.makesFacesExterior) continue;
    // A face against an attic space is clad above the roof, which is outside it, so by the level's cladding; below the
    // roof it is bare, which is worked out where the roofs are
    const cladding = resolveWallCladding(room.attic ? levelScopes : room.defaultsScopes());
    if (cladding) {
      regions.push({ ...(room.attic ? {} : { room }), cladding, area: roomInterior(room, framing).map(snap) });
    }
  }
  const deepest = Math.max(0, ...regions.map(({ cladding }) => claddingDepth(cladding).metres));
  const widest = Math.max(...framed.map((wall) => wall.width.metres / 2));
  if (levelCladding) {
    const depth = Math.max(deepest, claddingDepth(levelCladding).metres);
    const { minX, minY, maxX, maxY } = boundsOf(framing);
    const margin = widest + depth + 1;
    const box: Polygon = [
      [
        [minX - margin, minY - margin],
        [maxX + margin, minY - margin],
        [maxX + margin, maxY + margin],
        [minX - margin, maxY + margin],
        [minX - margin, minY - margin],
      ],
    ];
    regions.push({ cladding: levelCladding, area: cut(box, ...outlines, framing) });
  }
  if (regions.length === 0) return [];
  // Far enough past a joined end to reach the outer face of the cladding of the wall it meets
  const reach = widest + Math.max(...regions.map(({ cladding }) => claddingDepth(cladding).metres));

  const bands: Band[] = [];
  for (const region of regions) {
    if (region.area.length === 0) continue;
    const bounds = boundsOf(region.area);
    const depth = claddingDepth(region.cladding).metres;
    for (const wall of framed) {
      if (!overlaps(boundsOf([[strip(wall, -1, 1, 1)]]), bounds)) continue;
      const half = wall.width.metres / 2;
      const { length } = frame(wall);
      const start = isFreeEnd(wall, false, framed) ? half : reach;
      const end = isFreeEnd(wall, true, framed) ? half : reach;
      for (const face of ["A", "B"] as const) {
        const sign = face === "A" ? 1 : -1;
        const near = sign * half;
        const far = sign * (half + depth);
        const core = meet(snap([strip(wall, near, far, 0, -half, length + half)]), region.area);
        const extended = meet(snap([strip(wall, near, far, 0, -start, length + end)]), region.area);
        if (extended.some((polygon) => ringArea(polygon[0]) >= MIN_AREA)) {
          bands.push({ wall, face, sign, region, near, far, core, corner: extended });
        }
      }
    }
  }

  const cores = bands.flatMap((band) => band.core);
  const covered = cores.length > 0 ? join(cores[0], ...cores.slice(1)) : [];
  for (const band of bands) {
    try {
      band.corner = minus(band.corner, covered);
    } catch {
      band.corner = [];
    }
  }
  // Where another band shares part of a band's own, the part is split where it is equally far from both walls'
  // framing. Beside the framing, as at an inside corner, each keeps the side nearer its own wall; past the walls' ends,
  // at an outside corner, each keeps the side further from its own wall, which is the side its own band comes from.
  const mitred = (band: Band, index: number, part: "core" | "corner") => {
    const polygons = band[part];
    if (polygons.length === 0) return polygons;
    const own = outFromFraming(band);
    const bounds = boundsOf(polygons);
    // What it gives up to each other band, cut away at once, as cutting one after another fails on the edges they share
    const givenUp: Polygon[] = [];
    for (const [otherIndex, other] of bands.entries()) {
      if (other.wall === band.wall || other[part].length === 0) continue;
      if (!overlaps(bounds, boundsOf(other[part]))) continue;
      const theirs = outFromFraming(other);
      // The part to give up is where this is more than 0
      const flip = part === "core" ? 1 : -1;
      const m = { x: flip * (own.m.x - theirs.m.x), y: flip * (own.m.y - theirs.m.y) };
      if (Math.hypot(m.x, m.y) < 1e-9) {
        if (otherIndex < index) givenUp.push(...other[part]);
      } else {
        // Moved a little towards the part given up, as clipping fails where the line runs exactly through corners,
        // leaving the bands overlapping by a few micrometres
        const c = flip * (own.c - theirs.c) - MITRE_SLACK_METRES * Math.hypot(m.x, m.y);
        givenUp.push(...meet(other[part], snap(halfPlane(m, c, polygons))));
      }
    }
    return givenUp.length === 0 ? polygons : cut(polygons, ...givenUp);
  };

  const pieces: WallCladdingPiece[] = [];
  for (const [index, band] of bands.entries()) {
    let polygons: Polygon[];
    try {
      const parts = [...mitred(band, index, "core"), ...mitred(band, index, "corner")];
      if (parts.length === 0) continue;
      polygons = join(parts[0], ...parts.slice(1));
    } catch {
      polygons = band.core;
    }
    if (cutOpenings && band.wall.openings.length > 0) {
      const holes = band.wall.openings.map((opening): Polygon => {
        const { left, right } = openingRectangle(opening);
        return [strip(band.wall, band.near - band.sign * 0.001, band.far + band.sign * 0.001, 0, left, right)];
      });
      try {
        polygons = cut(polygons, ...holes.map(snap));
      } catch {
        // Left whole rather than not drawn
      }
    }
    const { direction, fromX, fromY } = frame(band.wall);
    for (const polygon of polygons) {
      if (ringArea(polygon[0]) < MIN_AREA) continue;
      const along = polygon[0].map(([x, y]) => (x - fromX) * direction.x + (y - fromY) * direction.y);
      pieces.push({
        wall: band.wall,
        face: band.face,
        ...(band.region.room ? { room: band.region.room } : {}),
        cladding: band.region.cladding,
        polygon,
        from: Math.min(...along),
        to: Math.max(...along),
        near: band.near,
        far: band.far,
      });
    }
  }
  return pieces;
};
