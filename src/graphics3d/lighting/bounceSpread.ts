/**
 * Bounce light spread over each level as a field, rather than one value for each room, so that it changes smoothly
 * through openings between rooms and stops at walls.
 *
 * Each room's bounce light is put in evenly over its floor, and then spreads from cell to cell, and is absorbed as it
 * goes, as in diffusion: `spreadLength² ∇²E − E + S = 0`. A closed room keeps exactly its own bounce light everywhere,
 * as what it puts in is all absorbed within it. Rooms joined by an opening share some of their light through it, and
 * the light changes smoothly through the opening, falling off over about `spreadLength` either side of it.
 */

/** A grid of cells over each level, which rooms they are in, and which of them light can pass between. */
export type SpreadGrid = {
  width: number;
  height: number;
  levels: number;
  /** The size of a cell in metres */
  cell: number;
  /** The room each cell is in, by its index from 1, or 0 for none, by level, then row, then column */
  rooms: Uint8Array;
  /** The cells that are in rooms */
  active: Int32Array;
  /** Up to four cells that light passes to from each active cell, in the order of `active`, or -1 */
  neighbours: Int32Array;
};

/** A line across a wall that light passes through, in grid cells, on a level. */
export type SpreadOpening = {
  level: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** How far either side of the line light passes through it, in cells */
  across: number;
};

/**
 * The grid for rooms laid out cell by cell. Light passes between neighbouring cells in the same room, and between
 * cells in different rooms where the point between them is in an opening.
 */
export const spreadGrid = (
  rooms: Uint8Array,
  width: number,
  height: number,
  levels: number,
  cell: number,
  openings: SpreadOpening[],
): SpreadGrid => {
  const inOpening = (level: number, x: number, y: number) =>
    openings.some(({ level: openingLevel, from, to, across }) => {
      if (openingLevel !== level) return false;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length <= 0) return false;
      const u = ((x - from.x) * (to.x - from.x) + (y - from.y) * (to.y - from.y)) / length;
      const v = Math.abs((x - from.x) * (to.y - from.y) - (y - from.y) * (to.x - from.x)) / length;
      return u > 0 && u < length && v <= across;
    });
  const active: number[] = [];
  const neighbours: number[] = [];
  for (let level = 0; level < levels; level++)
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) {
        const index = (level * height + j) * width + i;
        const room = rooms[index];
        if (room === 0) continue;
        active.push(index);
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const ni = i + di;
          const nj = j + dj;
          const next = (level * height + nj) * width + ni;
          const passes =
            ni >= 0 &&
            ni < width &&
            nj >= 0 &&
            nj < height &&
            rooms[next] !== 0 &&
            (rooms[next] === room || inOpening(level, i + 0.5 + di / 2, j + 0.5 + dj / 2));
          neighbours.push(passes ? next : -1);
        }
      }
  return {
    width,
    height,
    levels,
    cell,
    rooms,
    active: Int32Array.from(active),
    neighbours: Int32Array.from(neighbours),
  };
};

/**
 * Spreads each room's bounce light, in lux by its index from 0, over the grid into `field`, which holds a cell's light
 * by its index. It starts from what is in `field`, so it settles quickly when the light changes a little.
 */
export const spreadLight = (grid: SpreadGrid, lux: number[], spreadLength: number, field: Float32Array) => {
  const { active, neighbours, rooms } = grid;
  const share = (spreadLength / grid.cell) ** 2;
  let largest = 0;
  for (const room of lux) largest = Math.max(largest, room);
  if (largest <= 0) {
    field.fill(0);
    return;
  }
  // Over-relaxed, which settles in far fewer passes
  const over = 1.9;
  for (let pass = 0; pass < 400; pass++) {
    let change = 0;
    for (let a = 0; a < active.length; a++) {
      const index = active[a];
      let sum = 0;
      let count = 0;
      for (let n = a * 4; n < a * 4 + 4; n++) {
        const next = neighbours[n];
        if (next < 0) continue;
        sum += field[next];
        count++;
      }
      const settled = (share * sum + (lux[rooms[index] - 1] ?? 0)) / (share * count + 1);
      const next = Math.max(0, field[index] + over * (settled - field[index]));
      change = Math.max(change, Math.abs(next - field[index]));
      field[index] = next;
    }
    if (change < largest * 1e-4) break;
  }
};
