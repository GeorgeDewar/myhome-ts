/**
 * Fitting a grid of tiles, or of any pattern that repeats, to a photo of a floor. Its four corners are placed on the
 * pattern itself, so what is between them is straightened by the pattern, and is only sized by what was marked.
 */
import {
  areaAround,
  arePointsInPhoto,
  overlaps,
  project,
  suggestedArea,
  throughSquare,
  unitSquareTo,
  type Size,
  type StraightenedPhoto,
  type XY,
} from "./photoTexture";

export type TileGrid = {
  /** The outer corners in millimetres on the straightened floor, clockwise from the top left. */
  corners: readonly XY[];
  across: number;
  down: number;
  /** How many of the tiles each way were added at the start, which is once there is no room at the end. */
  atStart: Readonly<Record<TileAxis, number>>;
};
export type TileAxis = "across" | "down";

const STARTING_TILE_MM = 125;
// Enough to have the corners well apart, and still be easy to count
const STARTING_TILES = 4;

/** Whether four corners make a shape with no dents, going clockwise. */
const isClockwise = (corners: readonly XY[]) =>
  corners.every(([x, y], index) => {
    const [x1, y1] = corners[(index + 1) % 4];
    const [x2, y2] = corners[(index + 2) % 4];
    return (x1 - x) * (y2 - y1) - (y1 - y) * (x2 - x1) > 1;
  });

/** Whether corners can be used: they are in the photo, and in order. */
export const canPlaceTiles = (floor: StraightenedPhoto, corners: readonly XY[]) =>
  isClockwise(corners) && arePointsInPhoto(floor, corners);

// The sides that run along each axis, as the corners each goes from and to
const SIDES = { across: [[0, 1], [3, 2]], down: [[0, 3], [1, 2]] } as const; // prettier-ignore

/**
 * The grid with a tile more, or fewer, along an axis, at the end or else at the start of it. That end is moved as it is
 * by the average tile, as following each side would soon spread out from a first tile that is a little uneven.
 */
const resized = (grid: TileGrid, axis: TileAxis, change: 1 | -1, atEnd: boolean): TileGrid => {
  const corners = [...grid.corners];
  const step = [0, 1].map(
    (at) => SIDES[axis].reduce((sum, [from, to]) => sum + corners[to][at] - corners[from][at], 0) / (2 * grid[axis]),
  );
  const share = atEnd ? change : -change;
  for (const [from, to] of SIDES[axis]) {
    const moved = atEnd ? to : from;
    const [x, y] = corners[moved];
    corners[moved] = [x + step[0] * share, y + step[1] * share];
  }
  const atStart = atEnd ? grid.atStart : { ...grid.atStart, [axis]: grid.atStart[axis] + change };
  return { ...grid, corners, [axis]: grid[axis] + change, atStart };
};

/** The grid with another row or column of tiles, wherever there is room for it, or undefined if there is none. */
export const withMoreTiles = (floor: StraightenedPhoto, grid: TileGrid, axis: TileAxis, isTileMarked: boolean) =>
  [true, false]
    .map((atEnd) => resized(grid, axis, 1, atEnd))
    .find(
      ({ corners }) =>
        // A sheet of paper is in the way, and a tile isn't
        canPlaceTiles(floor, corners) && (isTileMarked || !overlaps(areaAround(corners), floor.marked)),
    );

/**
 * A grid to start from, of four tiles each way or as many as there is room for. Its tiles are the size of what was
 * marked if that is one of them, or else a guess.
 */
export const startingGrid = (floor: StraightenedPhoto, isTileMarked: boolean): TileGrid => {
  const clear = suggestedArea(floor);
  const side = Math.min(STARTING_TILE_MM, clear.width, clear.height);
  const { x, y, width, height } = isTileMarked
    ? floor.marked
    : { x: clear.x + (clear.width - side) / 2, y: clear.y + (clear.height - side) / 2, width: side, height: side };
  let grid: TileGrid = {
    corners: [[x, y], [x + width, y], [x + width, y + height], [x, y + height]], // prettier-ignore
    across: 1,
    down: 1,
    atStart: { across: 0, down: 0 },
  };
  for (let count = 1; count < STARTING_TILES; count++) {
    grid = withMoreTiles(floor, grid, "across", isTileMarked) ?? grid;
    grid = withMoreTiles(floor, grid, "down", isTileMarked) ?? grid;
  }
  return grid;
};

/** The grid less the row or column of tiles that was last added, or undefined if there is only one. */
export const withFewerTiles = (grid: TileGrid, axis: TileAxis) =>
  grid[axis] === 1 ? undefined : resized(grid, axis, -1, grid.atStart[axis] === 0);

/** The size of a tile in millimetres, to a tenth of one, going by what was marked. */
export const measuredTile = ({ corners, across, down }: TileGrid): Size => {
  const size = (axis: TileAxis, count: number) => {
    const lengths = SIDES[axis].map(([from, to]) =>
      Math.hypot(corners[to][0] - corners[from][0], corners[to][1] - corners[from][1]),
    );
    return Math.round((lengths[0] + lengths[1]) * (5 / count)) / 10;
  };
  return { width: size("across", across), height: size("down", down) };
};

/** The lines between and around the tiles. */
export const tileLines = ({ corners, across, down }: TileGrid): (readonly [XY, XY])[] => {
  const square = unitSquareTo(corners);
  return [
    ...Array.from({ length: across + 1 }, (_, at) => [project(square, at / across, 0), project(square, at / across, 1)] as const), // prettier-ignore
    ...Array.from({ length: down + 1 }, (_, at) => [project(square, 0, at / down), project(square, 1, at / down)] as const), // prettier-ignore
  ];
};

/** The floor straightened by the grid, which then has its top left corner at 0, 0 and the given size. */
export const straightenByTiles = (floor: StraightenedPhoto, { corners }: TileGrid, size: Size) =>
  throughSquare(floor, corners, size);
