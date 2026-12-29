import type { Building } from "../Building";
import { glassArea } from "../geom/glassArea";
import { glazedWallCells, glazedWallLayout } from "../geom/glazedWalls";
import { cellOpening } from "../glazedFrame";
import type { Level } from "../Level";
import { Window, type Opening, type SlidingDoor, type StandardDoor } from "../Opening";
import type { Plan } from "../Plan";
import type { Wall } from "../Wall";

/** A window or door in the plan, in an opening or in a glazed wall's frame. */
export type PlacedItem<T extends Window | StandardDoor | SlidingDoor = Window | StandardDoor | SlidingDoor> = {
  item: T;
  /** The opening it is in, or for one in a frame, an opening standing in for its part of the frame (`cellOpening`). */
  opening: Opening;
  building: Building;
  level: Level;
  wall: Wall;
  /** Whether it is in a glazed wall's frame, where it is selected and edited with the wall. */
  inFrame: boolean;
  /** The area of its glass that shows, in square metres. */
  glass: number;
};

/** A window or door, or a pane of plain glass in a frame, which isn't an item but lets in light. */
export type Glazing = PlacedItem & { plain: boolean };

const wallGlazing = (building: Building, level: Level, wall: Wall): Glazing[] => {
  const place = { building, level, wall };
  if (!wall.glazed) {
    return [...wall.openings]
      .sort((a, b) => a.distanceAlongWall.metres - b.distanceAlongWall.metres)
      .flatMap((opening) =>
        [...opening.contents]
          .sort((a, b) => (a.x?.metres ?? 0) - (b.x?.metres ?? 0) || (a.y?.metres ?? 0) - (b.y?.metres ?? 0))
          .flatMap((item) =>
            item.type === "Post"
              ? []
              : [{ ...place, item, opening, inFrame: false, plain: false, glass: glassArea(opening, item) }],
          ),
      );
  }
  const { from, to, top } = glazedWallLayout(wall);
  const member = wall.memberWidth.metres;
  // What is in the frame is cut a member's width below its top, under the head
  const head = top.points.map(([along, height]): [number, number] => [along, height - member]);
  const isLevel = head.every(([, height]) => Math.abs(height - head[0][1]) < 1e-6);
  return glazedWallCells(wall, from, to, top.highest).flatMap((cell) => {
    if (cell.right <= cell.left || cell.top <= cell.bottom) return [];
    const opening = cellOpening(wall, cell);
    // A part wholly above a sloping head isn't built
    if (!isLevel && glassArea(opening, new Window("direct"), head) === 0) return [];
    const item = cell.part.filling;
    const glass = glassArea(opening, item, isLevel ? undefined : head);
    return [{ ...place, item, opening, inFrame: true, plain: !cell.part.item, glass }];
  });
};

/**
 * Every window, door and plain pane of the plan's walls, in the order schedules number them: by building, then level
 * from the lowest, then the walls in the plan's order, and along each.
 */
export const planGlazing = (plan: Plan): Glazing[] =>
  plan.buildings.flatMap((building) =>
    [...building.levels]
      .sort((a, b) => a.number - b.number)
      .flatMap((level) => level.walls.flatMap((wall) => wallGlazing(building, level, wall))),
  );

/** Each item with its mark, such as W01, numbered through the whole plan. */
export const marked = <T extends PlacedItem>(prefix: string, items: readonly T[]): (T & { mark: string })[] =>
  items.map((item, index) => ({ ...item, mark: `${prefix}${String(index + 1).padStart(2, "0")}` }));
