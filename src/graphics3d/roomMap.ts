import { pointInPolygon } from "../model/geom/roomPolygon";
import { spreadGrid, type SpreadGrid } from "./spread";

/** A room for lighting: its outline in plan, and its floor and ceiling heights, in metres. */
export type BounceRoom = { polygon: { x: number; y: number }[]; floor: number; ceiling: number; lumens: number };

/**
 * A doorway or other opening down to the floor between rooms, or between a room and outside: where its wall's centre
 * line crosses it, from one side to the other, its wall's thickness, and the heights of its floor and its top, in
 * metres.
 */
export type BounceOpening = {
  from: { x: number; y: number };
  to: { x: number; y: number };
  thickness: number;
  floor: number;
  top: number;
};

/** Rooms are numbered from 1 in a byte. */
export const MAX_ROOMS = 255;
/** The most floor heights there can be, over all the buildings. */
export const MAX_LEVELS = 8;
const CELL_METRES = 0.05;
const MAX_CELLS = 1024;
// Points this far under a floor still count as on it
const FLOOR_MARGIN_METRES = 0.05;
// Light is blended through an opening from points up to a cell of the sky's grid, or of the grid bounce light is spread
// over, past its wall, so openings are looked up this far around them, which is more
const OPEN_REACH_METRES = 0.3;
// Bounce light is spread over a grid of cells this size
const SPREAD_CELL_METRES = 0.2;

/** Maps of which room and which opening is where, for shaders to look up. */
export type RoomMap = {
  /** The least x and y of the maps in plan, in metres */
  min: { x: number; y: number };
  /** The size of a cell of the maps, in metres, and how many there are across x and y */
  cell: number;
  width: number;
  height: number;
  /** A layer of the maps for each height there is a floor at, which goes up to the next layer: where each starts */
  layerBottoms: number[];
  /** The layer that each room's floor is on, or -1 if there are too many */
  roomLayers: number[];
  /** The room in each cell, by its index from 1, or 0, by layer, then row, then column */
  rooms: Uint8Array<ArrayBuffer>;
  /** The nearest opening to each cell that is near one, by its index from 1, as two bytes, the lower first */
  nearestOpenings: Uint8Array<ArrayBuffer>;
  /** The grid to spread bounce light over, in which each room is only on the layer its floor is on */
  spread: SpreadGrid;
};

/**
 * Maps rooms and openings cell by cell.
 *
 * Buildings can have floors at different heights, so one building's room can be beside another's upper floor. A room is
 * therefore on every layer that its height overlaps, except where a room has its floor on that layer, so that looking
 * up the highest layer at or below a point finds the room. Openings are too.
 */
export const mapRooms = (rooms: BounceRoom[], openings: BounceOpening[]): RoomMap => {
  const floors = [...new Set(rooms.map(({ floor }) => floor))].sort((a, b) => a - b).slice(0, MAX_LEVELS);
  const layerBottoms = floors.map((floor) => floor - FLOOR_MARGIN_METRES);
  const layers = Math.max(1, floors.length);
  const roomLayers = rooms.map(({ floor }) => floors.indexOf(floor));
  /** The layers, after the one its floor is on, of something this high. */
  const layersAbove = (layer: number, top: number) =>
    layerBottoms.flatMap((bottom, index) => (layer >= 0 && index > layer && bottom < top ? [index] : []));

  const corners = rooms.flatMap(({ polygon }) => polygon);
  const bound = (least: (a: number, b: number) => number, values: number[], none: number) =>
    values.length === 0 ? none : values.reduce((a, b) => least(a, b));
  const xs = corners.map(({ x }) => x);
  const ys = corners.map(({ y }) => y);
  const min = { x: bound(Math.min, xs, 0) - 0.5, y: bound(Math.min, ys, 0) - 0.5 };
  const max = { x: bound(Math.max, xs, 1) + 0.5, y: bound(Math.max, ys, 1) + 0.5 };
  const cell = Math.max(CELL_METRES, (max.x - min.x) / MAX_CELLS, (max.y - min.y) / MAX_CELLS);
  const width = Math.ceil((max.x - min.x) / cell);
  const height = Math.ceil((max.y - min.y) / cell);
  const layerSize = width * height;

  /** Calls `visit` with each cell around some points, by its index in a layer, and where its middle is. */
  const cellsAround = (
    points: { x: number; y: number }[],
    margin: number,
    visit: (index: number, middle: { x: number; y: number }) => void,
  ) => {
    const across = points.map(({ x }) => x);
    const down = points.map(({ y }) => y);
    const fromI = Math.max(0, Math.floor((Math.min(...across) - margin - min.x) / cell));
    const toI = Math.min(width - 1, Math.ceil((Math.max(...across) + margin - min.x) / cell));
    const fromJ = Math.max(0, Math.floor((Math.min(...down) - margin - min.y) / cell));
    const toJ = Math.min(height - 1, Math.ceil((Math.max(...down) + margin - min.y) / cell));
    for (let j = fromJ; j <= toJ; j++)
      for (let i = fromI; i <= toI; i++)
        visit(j * width + i, { x: min.x + (i + 0.5) * cell, y: min.y + (j + 0.5) * cell });
  };

  const onOwnLayer = new Uint8Array(layerSize * layers);
  rooms.forEach(({ polygon }, index) => {
    const layer = roomLayers[index];
    if (layer < 0) return;
    cellsAround(polygon, 0, (at, middle) => {
      if (pointInPolygon(middle, polygon)) onOwnLayer[layer * layerSize + at] = index + 1;
    });
  });
  const roomCells = onOwnLayer.slice();
  // From the lowest up, so that the nearest floor below counts
  const byLayer = rooms.map((_, index) => index).sort((a, b) => roomLayers[a] - roomLayers[b]);
  for (const index of byLayer) {
    const above = layersAbove(roomLayers[index], rooms[index].ceiling);
    if (above.length === 0) continue;
    cellsAround(rooms[index].polygon, 0, (at) => {
      if (onOwnLayer[roomLayers[index] * layerSize + at] !== index + 1) return;
      for (const layer of above)
        if (onOwnLayer[layer * layerSize + at] === 0) roomCells[layer * layerSize + at] = index + 1;
    });
  }

  const nearestOpenings = new Uint8Array(layerSize * layers * 2);
  const nearest = new Float32Array(layerSize * layers).fill(Infinity);
  openings.forEach(({ from, to, floor, top }, openingIndex) => {
    const own = floors.indexOf(floor);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (own < 0 || length <= 0) return;
    const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const on = [own, ...layersAbove(own, top)];
    cellsAround([from, to], OPEN_REACH_METRES, (at, middle) => {
      const x = middle.x - from.x;
      const y = middle.y - from.y;
      const u = x * along.x + y * along.y;
      const distance = Math.hypot(Math.max(0, -u, u - length), x * along.y - y * along.x);
      if (distance > OPEN_REACH_METRES) return;
      for (const layer of on) {
        const index = layer * layerSize + at;
        if (distance >= nearest[index]) continue;
        nearest[index] = distance;
        nearestOpenings[index * 2] = (openingIndex + 1) & 255;
        nearestOpenings[index * 2 + 1] = (openingIndex + 1) >> 8;
      }
    });
  });

  const spreadWidth = Math.ceil((max.x - min.x) / SPREAD_CELL_METRES);
  const spreadHeight = Math.ceil((max.y - min.y) / SPREAD_CELL_METRES);
  const spreadRooms = new Uint8Array(spreadWidth * spreadHeight * layers);
  for (let layer = 0; layer < layers; layer++)
    for (let j = 0; j < spreadHeight; j++)
      for (let i = 0; i < spreadWidth; i++) {
        const fineI = Math.min(width - 1, Math.floor(((i + 0.5) * SPREAD_CELL_METRES) / cell));
        const fineJ = Math.min(height - 1, Math.floor(((j + 0.5) * SPREAD_CELL_METRES) / cell));
        spreadRooms[(layer * spreadHeight + j) * spreadWidth + i] =
          onOwnLayer[layer * layerSize + fineJ * width + fineI];
      }
  const toSpread = ({ x, y }: { x: number; y: number }) => ({
    x: (x - min.x) / SPREAD_CELL_METRES,
    y: (y - min.y) / SPREAD_CELL_METRES,
  });
  const spread = spreadGrid(
    spreadRooms,
    spreadWidth,
    spreadHeight,
    layers,
    SPREAD_CELL_METRES,
    openings
      .filter(({ floor }) => floors.includes(floor))
      .map(({ from, to, thickness, floor }) => ({
        level: floors.indexOf(floor),
        from: toSpread(from),
        to: toSpread(to),
        across: thickness / 2 / SPREAD_CELL_METRES + 1,
      })),
  );
  return { min, cell, width, height, layerBottoms, roomLayers, rooms: roomCells, nearestOpenings, spread };
};
