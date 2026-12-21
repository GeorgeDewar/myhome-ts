import { Distance } from "../model/geom/Distance";
import { Point2D } from "../model/geom/Point2D";
import { pointInPolygon, roomPolygon } from "../model/geom/roomPolygon";
import type { Level } from "../model/Level";
import { CeilingLight, type FixedLight, WallLight } from "../model/Light";
import type { LightUpdate } from "../model/PlanEditor";
import type { Room } from "../model/Room";
import type { Wall, WallFace } from "../model/Wall";

/**
 * Lights in the 2D plan, as electrical plans draw them: a circle with a cross for a light on a ceiling, with a dot in
 * the middle for a pendant, and half of one against the wall for a wall light.
 */

type Point = { x: number; y: number };

/** The radius of a light's symbol, in metres, and the least it is drawn at on screen, in pixels. */
const RADIUS_METRES = 0.12;
const MIN_RADIUS_PIXELS = 6;
const COLOUR = "#b7791f";

export const lightRadius = (scale: number) => Math.max(RADIUS_METRES, MIN_RADIUS_PIXELS / scale);

/** The way out from a face of a wall, in plan, and its direction along the wall, or undefined for no length. */
const wallFrame = (wall: Wall, face: WallFace) => {
  const dx = wall.to.x.metres - wall.from.x.metres;
  const dy = wall.to.y.metres - wall.from.y.metres;
  const length = Math.hypot(dx, dy);
  if (length === 0) return undefined;
  // Face A is on the side of the wall's normal
  const sign = face === "A" ? 1 : -1;
  return { along: { x: dx / length, y: dy / length }, out: { x: (-sign * dy) / length, y: (sign * dx) / length } };
};

/** Where a light is in plan, in metres: a wall light at the finished face of its wall. */
export const lightPoint = (light: FixedLight): Point | undefined => {
  if (light instanceof CeilingLight) return { x: light.position.x.metres, y: light.position.y.metres };
  const wall = light.wall;
  const frame = wall && wallFrame(wall, light.face);
  if (!wall || !frame) return undefined;
  const along = light.distanceAlongWall.metres;
  const out = wall.finishedOffset(light.face, along);
  return {
    x: wall.from.x.metres + frame.along.x * along + frame.out.x * out,
    y: wall.from.y.metres + frame.along.y * along + frame.out.y * out,
  };
};

/** The lights on some levels: those on their ceilings and on their walls that are shown. */
export const lightsOn = (ceilingLights: readonly CeilingLight[], walls: readonly Wall[]): FixedLight[] => [
  ...ceilingLights,
  ...walls.flatMap((wall) => wall.lights),
];

/** The light whose symbol is at a point, the last drawn first. */
export const lightAtPoint = (lights: readonly FixedLight[], point: Point, scale: number, extra = 0) =>
  lights.findLast((light) => {
    const at = lightPoint(light);
    return at !== undefined && Math.hypot(point.x - at.x, point.y - at.y) <= lightRadius(scale) + extra / scale;
  });

const symbolPath = (context: CanvasRenderingContext2D, light: FixedLight, at: Point, radius: number) => {
  context.beginPath();
  if (light instanceof WallLight && light.wall) {
    const frame = wallFrame(light.wall, light.face);
    if (!frame) return;
    const angle = Math.atan2(frame.out.y, frame.out.x);
    context.arc(at.x, at.y, radius, angle - Math.PI / 2, angle + Math.PI / 2);
    context.closePath();
    return;
  }
  context.arc(at.x, at.y, radius, 0, Math.PI * 2);
};

/** Draws the lights' symbols, and a light being placed, faded, if given. */
export const drawLights = (
  context: CanvasRenderingContext2D,
  lights: readonly FixedLight[],
  scale: number,
  ghost?: { light: FixedLight; at: Point },
) => {
  const radius = lightRadius(scale);
  const draw = (light: FixedLight, at: Point) => {
    symbolPath(context, light, at, radius);
    context.fillStyle = "#fffaf0";
    context.fill();
    context.strokeStyle = COLOUR;
    context.lineWidth = 1.5 / scale;
    context.stroke();
    context.save();
    symbolPath(context, light, at, radius);
    context.clip();
    // A cross, turned 45 degrees
    const arm = radius * Math.SQRT1_2;
    context.beginPath();
    context.moveTo(at.x - arm, at.y - arm);
    context.lineTo(at.x + arm, at.y + arm);
    context.moveTo(at.x - arm, at.y + arm);
    context.lineTo(at.x + arm, at.y - arm);
    context.stroke();
    context.restore();
    if (light instanceof CeilingLight && light.mount === "pendant") {
      context.beginPath();
      context.arc(at.x, at.y, radius * 0.3, 0, Math.PI * 2);
      context.fillStyle = COLOUR;
      context.fill();
    }
  };
  for (const light of lights) {
    const at = lightPoint(light);
    if (at) draw(light, at);
  }
  if (ghost) {
    context.save();
    context.globalAlpha = 0.5;
    draw(ghost.light, ghost.at);
    context.restore();
  }
};

/** Outlines a selected light. */
export const drawLightSelection = (context: CanvasRenderingContext2D, light: FixedLight, scale: number) => {
  const at = lightPoint(light);
  if (!at) return;
  symbolPath(context, light, at, lightRadius(scale) + 3 / scale);
  context.stroke();
};

/** Where the light tool would put a light: on a face of a wall, or on the ceiling of a level. */
export type LightPlacement =
  | { kind: "wall"; wall: Wall; face: WallFace; distanceAlongWall: number }
  | { kind: "ceiling"; level: Level; position: [number, number] };

// How far from a wall's face a click still puts a light on it, in metres, besides the pointer's tolerance
const WALL_REACH_METRES = 0.15;

/**
 * Where the light tool would put a light for a point: on the face of the nearest wall on the side the point is, if it
 * is near one, or else on the ceiling of the room it is in. Positions are rounded to whole millimetres.
 */
export const lightPlacementAt = (
  walls: readonly Wall[],
  rooms: readonly Room[],
  point: Point,
  tolerance: number,
): LightPlacement | undefined => {
  let best: { wall: Wall; along: number; offset: number } | undefined;
  for (const wall of walls) {
    if (wall.virtual || wall.attic) continue;
    const frame = wallFrame(wall, "A");
    if (!frame) continue;
    const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
    const dx = point.x - wall.from.x.metres;
    const dy = point.y - wall.from.y.metres;
    const along = dx * frame.along.x + dy * frame.along.y;
    // Positive on face A's side
    const offset = dx * frame.out.x + dy * frame.out.y;
    const face: WallFace = offset >= 0 ? "A" : "B";
    if (along < 0 || along > length) continue;
    if (Math.abs(offset) > wall.finishedOffset(face, along) + WALL_REACH_METRES + tolerance) continue;
    if (!best || Math.abs(offset) < Math.abs(best.offset)) best = { wall, along, offset };
  }
  if (best) {
    return {
      kind: "wall",
      wall: best.wall,
      face: best.offset >= 0 ? "A" : "B",
      distanceAlongWall: Math.round(best.along * 1000),
    };
  }
  const room = rooms.findLast((candidate) => pointInPolygon(point, roomPolygon(candidate)));
  if (!room?.level) return undefined;
  return { kind: "ceiling", level: room.level, position: [Math.round(point.x * 1000), Math.round(point.y * 1000)] };
};

/** A stand-in for the light a placement would add, to draw where it would go. */
export const placedLight = (placement: LightPlacement): FixedLight => {
  if (placement.kind === "ceiling") return new CeilingLight("preview", Point2D.fromJson(placement.position));
  const light = new WallLight("preview", placement.face, Distance.fromJson(placement.distanceAlongWall));
  light.wall = placement.wall;
  return light;
};

/**
 * Where dragging a light to a point moves it: a ceiling light to the point, and a wall light along its wall, to where
 * the point is beside it, kept on the wall. Whole millimetres.
 */
export const lightDragUpdate = (light: FixedLight, point: Point): LightUpdate => {
  if (light instanceof CeilingLight) return { position: [Math.round(point.x * 1000), Math.round(point.y * 1000)] };
  const wall = light.wall;
  const frame = wall && wallFrame(wall, light.face);
  if (!wall || !frame) return {};
  const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
  const along = (point.x - wall.from.x.metres) * frame.along.x + (point.y - wall.from.y.metres) * frame.along.y;
  return { distanceAlongWall: Math.round(Math.min(Math.max(along, 0), length) * 1000) };
};

/**
 * How the arrow keys move a light, by `step` millimetres in a direction on screen: a ceiling light that way, and a
 * wall light along its wall, if the direction is more along it than across it.
 */
export const lightNudge = (light: FixedLight, direction: Point, step: number): LightUpdate => {
  if (light instanceof CeilingLight) {
    const [x, y] = light.position.toJson();
    return { position: [x + direction.x * step, y + direction.y * step] };
  }
  const frame = light.wall && wallFrame(light.wall, light.face);
  if (!frame) return {};
  const along = direction.x * frame.along.x + direction.y * frame.along.y;
  if (Math.abs(along) < Math.SQRT1_2) return {};
  return { distanceAlongWall: light.distanceAlongWall.toPositionJson() + Math.sign(along) * step };
};

/** Shows a light moved, for drawing it while it is dragged, returning a function that puts it back. */
export const applyLightMove = (light: FixedLight, update: LightUpdate) => {
  if (light instanceof CeilingLight) {
    const position = light.position;
    if (update.position) light.position = Point2D.fromJson(update.position);
    return () => (light.position = position);
  }
  const distance = light.distanceAlongWall;
  if (update.distanceAlongWall !== undefined) light.distanceAlongWall = Distance.fromJson(update.distanceAlongWall);
  return () => (light.distanceAlongWall = distance);
};
