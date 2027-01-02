import type { Opening } from "../Opening";
import { Distance } from "./Distance";
import { itemRectangle, openingSize } from "./openingArrangement";

/**
 * Something along a wall that openings are kept clear of: a wall meeting it, or its own end. `half` is half its
 * thickness, and it moves from `before` to `after`, in millimetres along the wall relative to its openings.
 */
export type Obstacle = { before: number; after: number; half: number };
/** Where an opening's middle goes, relative to where it was, and how wide it becomes, in millimetres. */
export type OpeningFit = { opening: Opening; shift: number; width: number };

// Closer than this, in millimetres, counts as touching
const TOUCHING_MM = 1;
// An opening made narrower than this much of its width is taken as a mistake in what was measured
const LEAST_WIDTH = 0.5;
// The narrowest that resizing an opening makes it, or a door or window in it, in millimetres
const LEAST_ITEM_WIDTH_MM = 50;
// The same for height
const LEAST_ITEM_HEIGHT_MM = 50;

type Placed = { opening: Opening; centre: number; width: number; least: number; high: number; low: number };

/** `fitOpenings` for obstacles that move towards the start of the wall. */
const fitDownwards = (openings: Placed[], obstacles: readonly Obstacle[]): OpeningFit[] | undefined => {
  const sorted = [...openings].sort((a, b) => b.centre - a.centre);
  // An opening already nearer to something than it would ideally be keeps the room it has
  const limits = new Map(
    sorted.map((item) => {
      const above = obstacles.filter(({ before }) => before >= item.high - TOUCHING_MM);
      const below = obstacles.filter(({ before }) => before <= item.low + TOUCHING_MM);
      return [
        item,
        {
          high: Math.min(...above.map(({ before, after, half }) => after - Math.min(half, before - item.high))),
          low: Math.max(...below.map(({ before, after, half }) => after + Math.min(half, item.low - before))),
          // Openings one above another don't push each other
          next: sorted.filter((other) => other !== item && other.low >= item.high - TOUCHING_MM),
        },
      ];
    }),
  );
  const widths = new Map(sorted.map((item) => [item, item.width]));
  // Each time round, the opening being pushed gives up what the others can't make room for
  for (let attempt = 0; attempt <= sorted.length * 4; attempt++) {
    const centres = new Map<Placed, number>();
    const pushedBy = new Map<Placed, Placed>();
    const lowOf = (item: Placed) => centres.get(item)! - widths.get(item)! / 2;
    let short: { item: Placed; by: number } | undefined;
    for (const item of sorted) {
      const { high, low, next } = limits.get(item)!;
      let [top, pusher] = [high, item];
      for (const other of next) if (lowOf(other) < top) [top, pusher] = [lowOf(other), other];
      if (top >= item.high - 1e-6) {
        centres.set(item, item.centre);
        continue;
      }
      centres.set(item, Math.floor(top - widths.get(item)! / 2 + 1e-6));
      pushedBy.set(item, pusher);
      const by = low - lowOf(item);
      if (by > 0.01) {
        let first = item;
        while (pushedBy.get(first) !== first) first = pushedBy.get(first)!;
        short = { item: first, by: Math.ceil(by - 1e-6) };
        break;
      }
    }
    if (!short) {
      return sorted.flatMap((item) => {
        const [shift, width] = [centres.get(item)! - item.centre, widths.get(item)!];
        return shift === 0 && width === item.width ? [] : [{ opening: item.opening, shift, width }];
      });
    }
    const width = widths.get(short.item)! - short.by;
    if (width < short.item.least) return undefined;
    widths.set(short.item, width);
  }
  return undefined;
};

/**
 * Moves a wall's openings just enough to stay clear of obstacles that move along it, pushing others along where they would
 * overlap, and narrowing them only where there isn't room. Gives the openings that change, or undefined when one would
 * have to be less than half as wide.
 */
export const fitOpenings = (openings: readonly Opening[], obstacles: readonly Obstacle[]): OpeningFit[] | undefined => {
  const placed = new Map(
    openings.map((opening) => [opening, { centre: opening.distanceAlongWall.toJson(), width: opening.width.toJson() }]),
  );
  // Those moving towards the start of the wall first. Those moving towards its end are the same thing back to front.
  for (const side of [1, -1]) {
    const isMoving = ({ before, after }: Obstacle) => (before - after) * side > 1e-3;
    if (!obstacles.some(isMoving)) continue;
    const fits = fitDownwards(
      [...placed].map(([opening, { centre: at, width }]) => {
        const centre = at * side;
        const least = opening.width.toJson() * LEAST_WIDTH;
        return { opening, centre, width, least, high: centre + width / 2, low: centre - width / 2 };
      }),
      obstacles.map((obstacle) => {
        const { before, after, half } = obstacle;
        // Those that move the other way have moved already in the second pass, and haven't yet in the first
        const still = side === 1 ? before : after;
        return isMoving(obstacle)
          ? { before: before * side, after: after * side, half }
          : { before: still * side, after: still * side, half };
      }),
    );
    if (!fits) return undefined;
    for (const { opening, shift, width } of fits) {
      placed.set(opening, { centre: placed.get(opening)!.centre + shift * side, width });
    }
  }
  return [...placed].flatMap(([opening, { centre, width }]) => {
    const shift = centre - opening.distanceAlongWall.toJson();
    return shift === 0 && width === opening.width.toJson() ? [] : [{ opening, shift, width }];
  });
};

/** An opening's items, and it split at each of their edges into strips that are wholly post or wholly not. */
const openingStrips = (opening: Opening) => {
  const old = opening.width.toJson();
  const items = opening.contents.map((item) => ({ item, ...itemRectangle(opening, item) }));
  const edges = [...new Set([0, old, ...items.flatMap((item) => [item.x, item.x + item.width])])]
    .filter((edge) => edge >= 0 && edge <= old)
    .sort((a, b) => a - b);
  const isPost = (from: number, to: number) =>
    items.some(({ item, x, width: size }) => item.type === "Post" && x <= from && x + size >= to);
  const strips = edges.slice(1).map((to, index) => ({ to, size: to - edges[index], post: isPost(edges[index], to) }));
  const posts = strips.reduce((sum, { size, post }) => sum + (post ? size : 0), 0);
  return { old, items, strips, posts };
};

/** How narrow an opening can be made, in millimetres, for its posts to keep their widths and its doors and windows some. */
export const leastOpeningWidth = (opening: Opening) => {
  const { old, items, posts } = openingStrips(opening);
  const shared = items.filter(({ item }) => item.type !== "Post").map(({ width }) => width);
  const narrowest = Math.min(old - posts, ...shared);
  return narrowest <= 0 ? old : posts + (old - posts) * Math.min(1, LEAST_ITEM_WIDTH_MM / narrowest);
};

/**
 * Changes an opening's width and fits its items to it, returning a function that undoes it. Posts keep their widths, and
 * the doors and windows between them share the difference in proportion to theirs.
 */
export const resizeOpening = (opening: Opening, width: number) => {
  const before = opening.contents.map((item) => ({ item, x: item.x, width: item.width }));
  const previous = opening.width;
  const { old, items, strips, posts } = openingStrips(opening);
  const scale = posts < old ? Math.max(0, width - posts) / (old - posts) : 1;
  const moved = new Map([[0, 0]]);
  let at = 0;
  for (const { to, size, post } of strips) {
    at += post ? size : size * scale;
    // Items are placed in whole millimetres
    moved.set(to, to === old ? width : Math.round(at));
  }
  opening.width = Distance.fromJson(width);
  for (const { item, x, width: size } of items) {
    const [left, right] = [moved.get(x) ?? x, moved.get(x + size) ?? width];
    if (item.x !== undefined) item.x = Distance.fromJson(left);
    if (item.width !== undefined) item.width = Distance.fromJson(right - left);
  }
  return () => {
    opening.width = previous;
    for (const { item, x, width: size } of before) {
      item.x = x;
      item.width = size;
    }
  };
};

/** How low an opening can be made, in millimetres, for everything in it to keep some height. */
export const leastOpeningHeight = (opening: Opening) => {
  const { height } = openingSize(opening);
  const lowest = Math.min(height, ...opening.contents.map((item) => itemRectangle(opening, item).height));
  return lowest <= 0 ? height : height * Math.min(1, LEAST_ITEM_HEIGHT_MM / lowest);
};

/** Changes an opening's height, sharing the difference between its items, and returns a function that undoes it. */
export const resizeOpeningHeight = (opening: Opening, height: number) => {
  const before = opening.contents.map((item) => ({ item, y: item.y, height: item.height }));
  const previous = opening.height;
  const scale = height / openingSize(opening).height;
  const items = opening.contents.map((item) => ({ item, ...itemRectangle(opening, item) }));
  opening.height = Distance.fromJson(height);
  for (const { item, y, height: size } of items) {
    // Items are placed in whole millimetres
    const [bottom, top] = [Math.round(y * scale), Math.round((y + size) * scale)];
    if (item.y !== undefined) item.y = Distance.fromJson(bottom);
    if (item.height !== undefined) item.height = Distance.fromJson(top - bottom);
  }
  return () => {
    opening.height = previous;
    for (const { item, y, height: size } of before) {
      item.y = y;
      item.height = size;
    }
  };
};
