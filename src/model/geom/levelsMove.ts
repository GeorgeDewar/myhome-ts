import type { JsonPosition } from "../json/Document";
import type { Level } from "../Level";
import { Point2D } from "./Point2D";

const shifted = (position: JsonPosition, delta: JsonPosition): JsonPosition => [
  position[0] + delta[0],
  position[1] + delta[1],
];

/**
 * Moves every wall of some levels, as of a whole building, and the room labels placed at their own positions, by an
 * offset in millimetres, without notifying anything. Openings and rooms follow their walls. Returns a function that undoes it.
 */
export const applyLevelsMove = (levels: readonly Level[], delta: JsonPosition) => {
  const walls = levels.flatMap((level) => level.walls);
  const labels = levels.flatMap((level) => level.rooms.flatMap((room) => (room.label ? [room.label] : [])));
  const previous = {
    walls: walls.map((wall) => ({ wall, from: wall.from, to: wall.to })),
    labels: labels.map((label) => ({ label, position: label.position })),
  };
  for (const wall of walls) {
    wall.from = Point2D.fromJson(shifted(wall.from.toJson(), delta));
    wall.to = Point2D.fromJson(shifted(wall.to.toJson(), delta));
  }
  for (const label of labels) if (label.position) label.position = shifted(label.position, delta);
  return () => {
    for (const { wall, from, to } of previous.walls) {
      wall.from = from;
      wall.to = to;
    }
    for (const { label, position } of previous.labels) label.position = position;
  };
};
