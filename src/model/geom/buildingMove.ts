import type { Building } from "../Building";
import type { JsonPosition } from "../json/Document";
import { Point2D } from "./Point2D";

const shifted = (position: JsonPosition, delta: JsonPosition): JsonPosition => [
  position[0] + delta[0],
  position[1] + delta[1],
];

/**
 * Moves every wall of a building, on all its levels, and the room labels placed at their own positions, by an offset
 * in millimetres, without notifying anything. Openings and rooms follow their walls. Returns a function that undoes it.
 */
export const applyBuildingMove = (building: Building, delta: JsonPosition) => {
  const walls = building.levels.flatMap((level) => level.walls);
  const labels = building.levels.flatMap((level) => level.rooms.flatMap((room) => (room.label ? [room.label] : [])));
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
