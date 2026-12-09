import { intersection, type Polygon, type Ring } from "polygon-clipping";
import type { JsonColourRef } from "../json/Document";
import type { Level } from "../Level";
import type { FloorStructure } from "../levelStructure";
import type { Room } from "../Room";
import { roomPolygon } from "./roomPolygon";

/**
 * A room's floor structure, laid out in plan metres. Heights are in metres relative to the level's structural floor
 * surface, so they are negative: the decking reaches down from 0, and the joists hang below it.
 */
export type FloorStructurePiece = {
  room: Room;
  /** The room's outline, which the decking covers and the joists are cut to. */
  outline: Polygon[];
  decking?: { bottom: number; colour: JsonColourRef };
  joists: { polygons: Polygon[]; top: number; bottom: number; colour: JsonColourRef };
};

const toPolygon = (corners: readonly { x: number; y: number }[]): Polygon => [
  [...corners.map(({ x, y }): [number, number] => [x, y]), [corners[0].x, corners[0].y]],
];

/**
 * Joists under an outline, as rectangles cut to it. They run in the structure's direction, measured anticlockwise on
 * screen from the plan's x axis, with their centres on lines spaced from the plan's origin, so that rooms with the same
 * settings line up.
 */
export const joistPolygons = (outline: Polygon, structure: FloorStructure): Polygon[] => {
  const angle = (structure.direction * Math.PI) / 180;
  // Plan y increases downwards on screen, so anticlockwise turns towards negative y
  const along = { x: Math.cos(angle), y: -Math.sin(angle) };
  const across = { x: Math.sin(angle), y: Math.cos(angle) };
  const points = outline[0];
  const project = (axis: { x: number; y: number }) => points.map(([x, y]) => x * axis.x + y * axis.y);
  const alongValues = project(along);
  const acrossValues = project(across);
  const start = Math.min(...alongValues) - 1;
  const end = Math.max(...alongValues) + 1;
  const spacing = structure.centreSpacing.metres;
  const half = structure.width.metres / 2;
  const first = Math.ceil((Math.min(...acrossValues) - half) / spacing);
  const last = Math.floor((Math.max(...acrossValues) + half) / spacing);
  const corner = (a: number, c: number): [number, number] => [a * along.x + c * across.x, a * along.y + c * across.y];
  const joists: Polygon[] = [];
  for (let index = first; index <= last; index++) {
    const centre = index * spacing;
    const rectangle: Ring = [
      corner(start, centre - half),
      corner(end, centre - half),
      corner(end, centre + half),
      corner(start, centre + half),
      corner(start, centre - half),
    ];
    joists.push(...intersection([rectangle], outline));
  }
  return joists;
};

/** The floor structures of a level's rooms: decking from 0 down, and joists below it. */
export const floorStructurePieces = (level: Level): FloorStructurePiece[] => {
  const pieces: FloorStructurePiece[] = [];
  for (const room of level.rooms) {
    const structure = room.floorStructure;
    if (!structure) continue;
    const corners = roomPolygon(room);
    if (corners.length < 3 || corners.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
    const outline = toPolygon(corners);
    const deckingThickness = structure.decking?.thickness.metres ?? 0;
    const top = -deckingThickness;
    pieces.push({
      room,
      outline: [outline],
      ...(structure.decking ? { decking: { bottom: top, colour: structure.decking.colour } } : {}),
      joists: {
        polygons: joistPolygons(outline, structure),
        top,
        bottom: top - structure.depth.metres,
        colour: structure.colour,
      },
    });
  }
  return pieces;
};
