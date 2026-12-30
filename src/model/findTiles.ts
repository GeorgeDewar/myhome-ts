/**
 * Finding the grid of a tiled floor, once the floor has been turned to suit it. How far apart the tiles are is how far the
 * floor has to be moved, across and down, to look like itself. Then each tile is matched to the average one, which gives
 * where it really is, and the grid is fitted to those.
 */
import { floorDetail, type FloorDetail } from "./floorDetail";
import { areaAround, overlaps, project, solve, type StraightenedPhoto, type XY } from "./photoTexture";
import { canPlaceTiles, measuredTile, type TileGrid } from "./tileFit";

// A small picture to find how far apart the tiles are in, and a larger one to find where they are
const SMALL_PX = 400;
const LARGE_PX = 800;
const LEAST_TILE_MM = 25;
const MOST_TILE_MM = 650;
// How much more alike than usual the floor has to be to itself, as a part of 1, when moved by one tile, two and so on: on
// average, and at most of them, where it also has to be a part of the most alike it gets. It isn't much, as tiles usually
// differ in shade
const LEAST_ALIKE = 0.03;
const LEAST_ALIKE_EACH = 0.02;
const LEAST_PART_OF_MOST = 0.1;
const LEAST_SHARE_ALIKE = 0.6;
// How far the tiles of the grid can be from the size the floor repeats at, as a part of it, before it is a poor fit
const MOST_SIZE_DIFFERENCE = 0.05;
/** Places across an average tile. */
const CELL = 48;
// How far a tile is looked for from where it should be, in those places
const SEARCH = 5;
const LEAST_MATCH = 0.25;
const LEAST_TILES = 6;
const MOST_TILES_EACH_WAY = 6;
// How alike tiles have to be, other than in what all have in common, to be the same one printed again
const LEAST_SAME = 0.25;

/** How alike the floor is to itself when moved across or down by each number of pixels, up to the most. */
const likeness = ({ width, height, values, isFloor }: FloorDetail, isAcross: boolean, most: number) => {
  let [squares, count] = [0, 0];
  for (let at = 0; at < values.length; at++) {
    squares += values[at] ** 2;
    count += isFloor[at];
  }
  const usual = squares / Math.max(1, count);
  const alike = Array.from({ length: most + 1 }, (_, moved) => {
    let best = 0;
    // A little sideways too, as what is left of any slant has it drift
    for (let aside = -1; aside <= 1; aside++) {
      const [dx, dy] = isAcross ? [moved, aside] : [aside, moved];
      let [sum, pairs] = [0, 0];
      for (let y = Math.max(0, -dy); y < height - Math.max(0, dy); y++) {
        // Every other place, in a chequered pattern
        for (let x = Math.max(0, -dx) + (y % 2); x < width - Math.max(0, dx); x += 2) {
          const [from, to] = [y * width + x, (y + dy) * width + x + dx];
          if (!isFloor[from] || !isFloor[to]) continue;
          sum += values[from] * values[to];
          pairs++;
        }
      }
      if (pairs > values.length / 40) best = Math.max(best, sum / pairs / usual);
    }
    return best;
  });
  // Joints that run the way it is moved lie on themselves however far that is, so only what is more than usual counts
  const always = alike.toSorted((a, b) => a - b)[alike.length >> 1];
  return alike.map((value) => value - always);
};

/** How far apart tiles are in pixels, given how alike the floor is when moved, or undefined if it doesn't repeat. */
const repeatOf = (alike: readonly number[], least: number) => {
  const peakNear = (at: number) => {
    let best = Math.round(at);
    for (let near = Math.max(0, best - 2), last = Math.min(alike.length - 1, best + 2); near <= last; near++) {
      if (alike[near] > alike[best]) best = near;
    }
    return best;
  };
  const each = Math.max(LEAST_ALIKE_EACH, LEAST_PART_OF_MOST * Math.max(...alike.slice(least)));
  const repeats: { exact: number; score: number }[] = [];
  for (let at = least; at < alike.length - 2; at++) {
    if (alike[at] < each || peakNear(at) !== at) continue;
    // Part of a tile can be like another part, but not at most multiples of how far apart they are
    let [sum, count, isAlike, exact] = [0, 0, 0, at];
    for (let times = 1; exact * times < alike.length - 1; times++) {
      const peak = peakNear(exact * times);
      sum += alike[peak];
      count++;
      if (alike[peak] < each) continue;
      isAlike++;
      // The furthest gives it most exactly, but a peak that isn't of the tiles would lead away from it
      if (Math.abs(peak / times - at) <= 1) exact = peak / times;
    }
    const score = sum / count;
    if (count > 1 && isAlike / count >= LEAST_SHARE_ALIKE && score >= LEAST_ALIKE) repeats.push({ exact, score });
  }
  const best = repeats.reduce((a, b) => (b.score > a.score ? b : a), { exact: 0, score: 0 }).exact;
  // Two tiles or more can repeat better than one does, so the smallest equal part of it that repeats as well
  return repeats.find(({ exact }) => {
    const parts = Math.round(best / exact);
    return Math.abs(best / parts - exact) <= 1.5;
  })?.exact;
};

type Homography = readonly number[];

/** The homography that comes nearest to taking each place to another. */
const fitHomography = (pairs: readonly (readonly [XY, XY])[]): Homography => {
  const equations = Array.from({ length: 8 }, () => Array<number>(9).fill(0));
  for (const [[x, y], [u, v]] of pairs) {
    for (const row of [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ]) {
      for (let line = 0; line < 8; line++) {
        for (let column = 0; column < 9; column++) equations[line][column] += row[line] * row[column];
      }
    }
  }
  return [...solve(equations), 1];
};

/**
 * The floor over a tile and `margin` places around it, sampled at `CELL` places each way, or undefined if any of it
 * isn't clear floor.
 */
const sampleTile = (detail: FloorDetail, toDetail: Homography, column: number, row: number, margin: number) => {
  const { width, height, values, isFloor } = detail;
  const size = CELL + margin * 2;
  const sampled = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = project(toDetail, column + (x - margin + 0.5) / CELL, row + (y - margin + 0.5) / CELL);
      const [left, top] = [Math.floor(u - 0.5), Math.floor(v - 0.5)];
      if (left < 0 || top < 0 || left + 1 >= width || top + 1 >= height) return undefined;
      const at = top * width + left;
      if (!isFloor[at] || !isFloor[at + 1] || !isFloor[at + width] || !isFloor[at + width + 1]) return undefined;
      const [fx, fy] = [u - 0.5 - left, v - 0.5 - top];
      sampled[y * size + x] =
        (values[at] * (1 - fx) + values[at + 1] * fx) * (1 - fy) +
        (values[at + width] * (1 - fx) + values[at + width + 1] * fx) * fy;
    }
  }
  return sampled;
};

type Tile = { column: number; row: number; sampled: Float32Array };

const averageTile = (tiles: readonly Tile[]) => {
  const size = CELL + SEARCH * 2;
  const average = new Float32Array(CELL * CELL);
  for (const { sampled } of tiles) {
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        average[y * CELL + x] += sampled[(y + SEARCH) * size + x + SEARCH] / tiles.length;
      }
    }
  }
  return average;
};

/** How far a tile is from where it should be, in places, and how well it matches there. */
const matchTile = ({ sampled }: Tile, average: Float32Array) => {
  const size = CELL + SEARCH * 2;
  const span = SEARCH * 2 + 1;
  const matches = Array.from({ length: span * span }, (_, index) => {
    const [dx, dy] = [index % span, Math.floor(index / span)];
    let [product, a, b] = [0, 0, 0];
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const [here, usual] = [sampled[(y + dy) * size + x + dx], average[y * CELL + x]];
        product += here * usual;
        a += here * here;
        b += usual * usual;
      }
    }
    return product / Math.sqrt(a * b + 1e-9);
  });
  const best = matches.indexOf(Math.max(...matches));
  const [dx, dy] = [best % span, Math.floor(best / span)];
  if (dx === 0 || dy === 0 || dx === span - 1 || dy === span - 1) return undefined;
  // Between places, from a parabola through the best and those either side
  const between = (before: number, after: number) => (before - after) / (2 * (before - 2 * matches[best] + after) || 1);
  return {
    x: dx - SEARCH + between(matches[best - 1], matches[best + 1]),
    y: dy - SEARCH + between(matches[best - span], matches[best + span]),
    match: matches[best],
  };
};

/** Where the joint is in the average tile each way, as a part of it: the line that stands out most. */
const jointIn = (average: Float32Array, isAcross: boolean) => {
  const lines = Array.from({ length: CELL }, (_, line) => {
    let sum = 0;
    for (let along = 0; along < CELL; along++) sum += average[isAcross ? along * CELL + line : line * CELL + along];
    return Math.abs(sum);
  });
  const best = lines.indexOf(Math.max(...lines));
  const [before, after] = [lines[(best + CELL - 1) % CELL], lines[(best + 1) % CELL]];
  return (best + 0.5 + (before - after) / (2 * (before - 2 * lines[best] + after) || 1)) / CELL;
};

/**
 * After how many tiles, one way, the same tiles come again, as they do in vinyl, whose pattern is printed over and over.
 * Undefined if they don't in the photo.
 */
const printedRepeat = (tiles: readonly Tile[], average: Float32Array, isAcross: boolean) => {
  const size = CELL + SEARCH * 2;
  // Each tile less what all have in common
  const own = new Map(
    tiles.map(({ column, row, sampled }) => {
      const rest = average.map((usual, at) => sampled[(Math.floor(at / CELL) + SEARCH) * size + (at % CELL) + SEARCH] - usual); // prettier-ignore
      const length = Math.sqrt(rest.reduce((sum, value) => sum + value * value, 0)) || 1;
      return [`${column} ${row}`, rest.map((value) => value / length)];
    }),
  );
  const same = Array.from({ length: MOST_TILES_EACH_WAY }, (_, index) => {
    const matches = tiles.flatMap(({ column, row }) => {
      const [here, there] = [
        own.get(`${column} ${row}`)!,
        own.get(isAcross ? `${column + index + 1} ${row}` : `${column} ${row + index + 1}`),
      ];
      return there ? [here.reduce((sum, value, at) => sum + value * there[at], 0)] : [];
    });
    return matches.length < 2 ? 0 : matches.reduce((sum, value) => sum + value, 0) / matches.length;
  });
  const most = Math.max(...same);
  return most < LEAST_SAME ? undefined : same.findIndex((value) => value > most * 0.8) + 1;
};

type Fitted = { toDetail: Homography; repeats: { across?: number; down?: number } };

/** Fits a grid of tiles of about the given size in pixels to the floor, as a homography from tiles to pixels. */
const fitTiles = (detail: FloorDetail, tileWidth: number, tileHeight: number): Fitted | undefined => {
  const { width, height } = detail;
  let toDetail: Homography = [tileWidth, 0, width / 2, 0, tileHeight, height / 2, 0, 0, 1];
  // It is only nearly right at first, so go out from where the most floor is clear around it
  const range = Math.ceil(Math.max(width / tileWidth, height / tileHeight));
  const all = Array.from({ length: (range * 2 + 1) ** 2 }, (_, index) => ({
    column: (index % (range * 2 + 1)) - range,
    row: Math.floor(index / (range * 2 + 1)) - range,
  }));
  const tilesFrom = (within: number, centre: { column: number; row: number }) =>
    all.flatMap(({ column, row }): Tile[] => {
      if (Math.max(Math.abs(column - centre.column), Math.abs(row - centre.row)) > within) return [];
      const sampled = sampleTile(detail, toDetail, column, row, SEARCH);
      return sampled ? [{ column, row, sampled }] : [];
    });
  const clear = tilesFrom(range, { column: 0, row: 0 });
  const neighbours = (tile: Tile) =>
    clear.filter(({ column, row }) => Math.max(Math.abs(column - tile.column), Math.abs(row - tile.row)) <= 1).length;
  const centre = clear.reduce<{ tile: Tile; score: number } | undefined>((best, tile) => {
    const score = neighbours(tile) - Math.hypot(tile.column + 0.5, tile.row + 0.5) / 100;
    return best && best.score >= score ? best : { tile, score };
  }, undefined)?.tile;
  if (!centre) return undefined;

  let matched = 0;
  for (const within of [1, 1, 2, 3, 4, 6, range, range]) {
    const tiles = tilesFrom(within, centre);
    // The average of those already in place
    const settled = tiles.filter(
      ({ column, row }) =>
        Math.max(Math.abs(column - centre.column), Math.abs(row - centre.row)) <= Math.max(1, within - 1),
    );
    if (settled.length < 2) return undefined;
    const average = averageTile(settled);
    const pairs = tiles.flatMap((tile): (readonly [XY, XY])[] => {
      const found = matchTile(tile, average);
      if (!found || found.match < LEAST_MATCH) return [];
      const [x, y] = [tile.column + 0.5, tile.row + 0.5];
      return [[[x, y], project(toDetail, x + found.x / CELL, y + found.y / CELL)]];
    });
    // Moved together until there are enough to tell a slant from a poor match
    const isEnough = pairs.length >= LEAST_TILES;
    if (!isEnough) continue;
    const distance = ([from, to]: readonly [XY, XY], by: Homography) => {
      const [u, v] = project(by, ...from);
      return Math.hypot(u - to[0], v - to[1]);
    };
    const first = fitHomography(pairs);
    const usual = pairs.map((pair) => distance(pair, first)).sort((a, b) => a - b)[pairs.length >> 1];
    const kept = pairs.filter((pair) => distance(pair, first) <= Math.max(1.5, usual * 2.5));
    if (kept.length < LEAST_TILES) return undefined;
    toDetail = fitHomography(kept);
    matched = kept.length / tiles.length;
  }
  if (matched < 0.5) return undefined;
  const tiles = tilesFrom(range, centre);
  const average = averageTile(tiles);
  const [x, y] = [jointIn(average, true), jointIn(average, false)];
  const [a, b, c, d, e, f, g, h] = toDetail;
  const depth = g * x + h * y + 1;
  return {
    toDetail: [a, b, a * x + b * y + c, d, e, d * x + e * y + f, g, h, depth].map((value) => value / depth),
    repeats: { across: printedRepeat(tiles, average, true), down: printedRepeat(tiles, average, false) },
  };
};

/**
 * The block of tiles to use, clear of the paper and as near to it as can be: as many as the pattern takes to repeat, if
 * that is known, or else as many as there is room for.
 */
const bestGrid = (
  floor: StraightenedPhoto,
  cornerAt: (column: number, row: number) => XY,
  range: number,
  repeats: Fitted["repeats"],
  isTileMarked: boolean,
): TileGrid | undefined => {
  let best: { grid: TileGrid; score: number } | undefined;
  for (let across = 1; across <= MOST_TILES_EACH_WAY; across++) {
    for (let down = 1; down <= MOST_TILES_EACH_WAY; down++) {
      for (let column = -range; column <= range - across; column++) {
        for (let row = -range; row <= range - down; row++) {
          const corners = [cornerAt(column, row), cornerAt(column + across, row), cornerAt(column + across, row + down), cornerAt(column, row + down)]; // prettier-ignore
          if (!canPlaceTiles(floor, corners)) continue;
          const area = areaAround(corners);
          if (!isTileMarked && overlaps(area, floor.marked, 5)) continue;
          const { marked } = floor;
          const far = Math.hypot(
            area.x + area.width / 2 - marked.x - marked.width / 2,
            area.y + area.height / 2 - marked.y - marked.height / 2,
          );
          const isWhole = Number(across === repeats.across) + Number(down === repeats.down);
          const score = isWhole * 1000 + Math.min(across, down) * 100 + across * down - far / 1e5;
          if (best && best.score >= score) continue;
          best = { grid: { corners, across, down, atStart: { across: 0, down: 0 } }, score };
        }
      }
    }
  }
  return best?.grid;
};

/** A grid around the tiles of a floor, or undefined if they aren't clear enough to be sure of. */
export const findTiles = (floor: StraightenedPhoto, isTileMarked: boolean): TileGrid | undefined => {
  const { view } = floor;
  const small = floorDetail(floor, SMALL_PX, isTileMarked);
  const [least, most] = [LEAST_TILE_MM, MOST_TILE_MM].map((length) => Math.max(3, Math.round(length / small.scale)));
  const across = repeatOf(likeness(small, true, Math.min(most, small.width >> 1)), least);
  const down = across && repeatOf(likeness(small, false, Math.min(most, small.height >> 1)), least);
  if (!across || !down) return undefined;
  const large = floorDetail(floor, LARGE_PX, isTileMarked);
  const larger = small.scale / large.scale;
  const fitted = fitTiles(large, across * larger, down * larger);
  if (!fitted) return undefined;
  const range = Math.ceil(Math.max(small.width / across, small.height / down));
  const cornerAt = (column: number, row: number): XY => {
    const [x, y] = project(fitted.toDetail, column, row);
    return [view.x + x * large.scale, view.y + y * large.scale];
  };
  const grid = bestGrid(floor, cornerAt, range, fitted.repeats, isTileMarked);
  if (!grid) return undefined;
  const tile = measuredTile(grid);
  const isNear = (length: number, repeat: number) =>
    Math.abs(length / (repeat * small.scale) - 1) <= MOST_SIZE_DIFFERENCE;
  return isNear(tile.width, across) && isNear(tile.height, down) ? grid : undefined;
};
