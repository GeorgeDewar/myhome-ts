/**
 * Laying a new floor from the boards found in a photo, as a texture that can be repeated. It looks like the floor in the
 * photo without being a copy of it, so it needs neither a clear view of much of the floor nor a pattern that repeats.
 */
import type { Arrangement, BoardPiece, FoundBoards, Picture } from "./findBoards";
import type { Pixels, Size } from "./photoTexture";

/** The largest texture of boards, in pixels along its longer side: more than others, as it covers more of the floor. */
export const MAXIMUM_BOARDS_PX = 2048;
export type BoardLayout = {
  /** In millimetres. */
  boardWidth: number;
  /** In millimetres. */
  boardLength: number;
  arrangement: Arrangement;
  /** Which of the many ways to lay them. */
  shuffle: number;
};

// About how much floor to cover before it repeats
const LAID_LENGTH_MM = 2800;
const LAID_WIDTH_MM = 2000;
const MOST_ROWS = 48;
// Over which one piece fades into the next, where a board has to be made from more than one
const FADE_MM = 90;
const JOINT_MM = 1.6;
// How close the ends of boards in nearby rows can be, as a part of a board
const LEAST_APART = 0.15;

/** Numbers from 0 to 1 that look random but are the same each time for the same seed. */
const randomFrom = (seed: number) => {
  let state = (seed * 0x9e3779b1 + 0x6d2b79f5) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
};

/** A picture at another size, each pixel being the average of what it covers. */
const resized = ({ width, height, values }: Picture, to: Size): Picture => {
  const result = new Float32Array(to.width * to.height * 3);
  const [across, down] = [width / to.width, height / to.height];
  const [columns, rows] = [Math.max(1, Math.round(across)), Math.max(1, Math.round(down))];
  const at = (index: number, part: number, parts: number, step: number, length: number) =>
    Math.min(length - 1, Math.floor((index + (part + 0.5) / parts) * step));
  for (let y = 0; y < to.height; y++) {
    for (let x = 0; x < to.width; x++) {
      const target = (y * to.width + x) * 3;
      for (let row = 0; row < rows; row++) {
        const line = at(y, row, rows, down, height) * width;
        for (let column = 0; column < columns; column++) {
          const from = (line + at(x, column, columns, across, width)) * 3;
          for (let channel = 0; channel < 3; channel++) result[target + channel] += values[from + channel];
        }
      }
      for (let channel = 0; channel < 3; channel++) result[target + channel] /= rows * columns;
    }
  }
  return { ...to, values: result };
};

const averageOf = ({ width, height, values }: Picture, from = 0, to = width) => {
  const sums = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = from; x < to; x++) {
      for (let channel = 0; channel < 3; channel++) sums[channel] += values[(y * width + x) * 3 + channel];
    }
  }
  return sums.map((sum) => sum / Math.max(1, height * (to - from)));
};

/** How many rows there are before it repeats, and boards in each. */
const countOf = ({ boardWidth, boardLength, arrangement }: BoardLayout) => {
  const multiple = arrangement === "half" ? 2 : arrangement === "third" ? 3 : 1;
  const rows = Math.min(MOST_ROWS, Math.max(4, LAID_WIDTH_MM / boardWidth));
  return {
    rows: Math.max(1, Math.round(rows / multiple)) * multiple,
    boards: Math.max(1, Math.round(LAID_LENGTH_MM / boardLength)),
  };
};

/** The size in millimetres of the floor that is laid, which repeats. */
export const laidSize = (found: FoundBoards, layout: BoardLayout): Size => {
  const { rows, boards } = countOf(layout);
  const [along, across] = [boards * layout.boardLength, Math.round(rows * layout.boardWidth * 10) / 10];
  return found.isDown ? { width: across, height: along } : { width: along, height: across };
};

/** How far along the first board of each row starts, as a part of a board. */
const startsOf = (rows: number, arrangement: Arrangement, random: () => number): number[] => {
  if (arrangement !== "random") {
    const step = { half: 1 / 2, third: 1 / 3, aligned: 0 }[arrangement];
    return Array.from({ length: rows }, (_, row) => (row * step) % 1);
  }
  const starts: number[] = [];
  for (let row = 0; row < rows; row++) {
    // Clear of the two rows before, and of the first ones once it comes round to them
    const near = [row - 1, row - 2, row + 1 - rows, row + 2 - rows].flatMap((other) => starts[other] ?? []);
    let best = { start: 0, apart: -1 };
    for (let attempt = 0; attempt < 30 && best.apart < LEAST_APART; attempt++) {
      const start = random();
      const apart = Math.min(1, ...near.map((other) => Math.min((start - other + 1) % 1, (other - start + 1) % 1)));
      if (apart > best.apart) best = { start, apart };
    }
    starts.push(best.start);
  }
  return starts;
};

/** Lays a floor from boards that were found, with at most `maximum` pixels along its longer side. */
export const layBoards = (found: FoundBoards, layout: BoardLayout, maximum = MAXIMUM_BOARDS_PX): Pixels => {
  const { boardWidth, boardLength, arrangement, shuffle } = layout;
  const { rows, boards } = countOf(layout);
  // No finer than the photo
  const pixelsPerMm = Math.min(maximum / Math.max(rows * boardWidth, boards * boardLength), 1 / found.scale);
  const rowHeight = Math.max(2, Math.floor(boardWidth * pixelsPerMm));
  const length = Math.max(8, Math.floor(boardLength * pixelsPerMm));
  const [width, height] = [length * boards, rowHeight * rows];
  const random = randomFrom(shuffle);

  // Its width may have been typed in, which the length of a piece goes with
  const sizing = (boardWidth / found.boardWidth) * found.scale * pixelsPerMm;
  const pieces = found.pieces.map(({ picture }: BoardPiece) => {
    const small = resized(picture, { width: Math.max(2, Math.round(picture.width * sizing)), height: rowHeight });
    return { ...small, average: averageOf(small), used: 0 };
  });
  type Piece = (typeof pieces)[number];
  const fade = Math.max(1, Math.round(FADE_MM * pixelsPerMm));
  const recent: Piece[] = [];
  const pick = (score: (piece: Piece) => number) =>
    pieces.reduce<{ piece: Piece; score: number }>(
      (best, piece) => {
        const here = score(piece);
        return here < best.score ? { piece, score: here } : best;
      },
      { piece: pieces[0], score: Infinity },
    ).piece;

  /** A board, made from one piece if it is long enough, or else from pieces that run into each other. */
  const makeBoard = () => {
    const board = new Float32Array(length * rowHeight * 3);
    let filled = 0;
    const add = (piece: Piece) => {
      const isTurned = random() < 0.5;
      const spare = Math.max(0, piece.width - length);
      const from = filled === 0 ? Math.floor(random() * (spare + 1)) : 0;
      const overlap = filled === 0 ? 0 : Math.min(fade, filled, piece.width >> 1);
      const start = filled - overlap;
      const count = Math.min(piece.width - from, length - start);
      const at = (x: number, y: number) =>
        isTurned ? ((rowHeight - y) * piece.width - 1 - x) * 3 : (y * piece.width + x) * 3;
      // Brought to the tone of the board, so that the join doesn't show
      const change = [0, 0, 0];
      if (overlap > 0) {
        const tone = averageOf({ width: length, height: rowHeight, values: board }, 0, filled);
        for (let channel = 0; channel < 3; channel++) change[channel] = tone[channel] - piece.average[channel];
      }
      for (let y = 0; y < rowHeight; y++) {
        for (let x = 0; x < count; x++) {
          const part = x < overlap ? (x + 0.5) / overlap : 1;
          const share = part * part * (3 - 2 * part);
          const [target, source] = [(y * length + start + x) * 3, at(from + x, y)];
          for (let channel = 0; channel < 3; channel++) {
            const value = piece.values[source + channel] + change[channel];
            board[target + channel] = board[target + channel] * (1 - share) + value * share;
          }
        }
      }
      filled = start + count;
      piece.used += count / length;
      recent.unshift(piece);
      recent.length = Math.min(recent.length, boards + 2);
    };
    // Those used least, but longer ones for choice, and not one that is just beside it
    add(
      pick(
        (piece) => piece.used - Math.min(1, piece.width / length) + random() * 0.6 + (recent.includes(piece) ? 0.7 : 0),
      ),
    );
    const first = recent[0];
    while (filled < length) {
      const unlike = ({ average }: Piece) =>
        average.reduce((sum, value, channel) => sum + Math.abs(value - first.average[channel]), 0);
      add(
        pick(
          (piece) =>
            unlike(piece) / 40 +
            piece.used * 0.5 +
            (piece === recent[0] ? 2 : 0) -
            Math.min(1, piece.width / length) * 0.5,
        ),
      );
    }
    return board;
  };

  const laid = new Uint8ClampedArray(width * height * 4).fill(255);
  const starts = startsOf(rows, arrangement, random);
  // Thinner than a pixel, it is only partly the colour of the joint
  const thickness = JOINT_MM * pixelsPerMm;
  const jointShare = (place: number) => Math.min(1, Math.max(0, thickness - place));
  starts.forEach((start, row) => {
    for (let index = 0; index < boards; index++) {
      const board = makeBoard();
      const left = Math.round(start * length) + index * length;
      for (let y = 0; y < rowHeight; y++) {
        for (let x = 0; x < length; x++) {
          const share = Math.max(jointShare(x), jointShare(y));
          const to = ((row * rowHeight + y) * width + ((left + x) % width)) * 4;
          for (let channel = 0; channel < 3; channel++) {
            laid[to + channel] = board[(y * length + x) * 3 + channel] * (1 - share) + found.joint[channel] * share;
          }
        }
      }
    }
  });
  if (!found.isDown) return { width, height, data: laid };
  const turned = new Uint8ClampedArray(laid.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      turned.set(laid.subarray(from, from + 4), (x * height + y) * 4);
    }
  }
  return { width: height, height: width, data: turned };
};
