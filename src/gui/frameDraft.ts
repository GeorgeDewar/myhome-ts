import type { JsonDoorGlazing, JsonFrameItem, JsonFramePart, JsonLites } from "../model/json/Document";
import type { WindowType } from "../model/windowTypes";

/*
 * The frame editor's changes to a glazed wall's frame (docs/glazed-walls.md), made to its JSON, which is applied to the
 * wall as a whole. A part is named by its path: the indexes of the rows or columns leading to it, such as "1.0", or ""
 * for the whole frame.
 */

/** What can fill a part that isn't split: plain glass, or a window or door. */
export type FillingKind = "glass" | "awning" | "fixed" | "SlidingDoor" | "StandardDoor";

export const fillingNames: Record<FillingKind, string> = {
  glass: "Glass",
  awning: "Awning window",
  fixed: "Fixed window",
  SlidingDoor: "Sliding door",
  StandardDoor: "Door",
};

const indexes = (path: string) => (path === "" ? [] : path.split(".").map(Number));

const childrenOf = (part: JsonFramePart) => part.rows ?? part.columns;

/** The part at a path, or undefined if there is none. */
export const partAt = (frame: JsonFramePart, path: string): JsonFramePart | undefined => {
  let part: JsonFramePart | undefined = frame;
  for (const index of indexes(path)) part = part && childrenOf(part)?.[index];
  return part;
};

/** The path of the part holding the one at `path`, or undefined for the whole frame. */
export const parentPath = (path: string) =>
  path === "" ? undefined : path.includes(".") ? path.slice(0, path.lastIndexOf(".")) : "";

/** The frame with the part at `path` replaced by what `change` makes of it. */
export const changePart = (
  frame: JsonFramePart,
  path: string,
  change: (part: JsonFramePart) => JsonFramePart,
): JsonFramePart => {
  const [first, ...rest] = indexes(path);
  if (first === undefined) return change(frame);
  const direction = frame.rows ? "rows" : "columns";
  const parts = childrenOf(frame)!;
  return {
    ...frame,
    [direction]: parts.map((part, index) => (index === first ? changePart(part, rest.join("."), change) : part)),
  };
};

/** Splits a part into `count` rows or columns sharing it, the first keeping what filled it. */
export const splitPart = (
  frame: JsonFramePart,
  path: string,
  direction: "rows" | "columns",
  count: number,
): JsonFramePart =>
  changePart(frame, path, ({ size, item }) => ({
    ...(size !== undefined ? { size } : {}),
    [direction]: Array.from({ length: count }, (_, index) => (index === 0 && item ? { item } : {})),
  }));

/** Joins a split part back into one, filled with glass. */
export const joinPart = (frame: JsonFramePart, path: string): JsonFramePart =>
  changePart(frame, path, ({ size }) => (size !== undefined ? { size } : {}));

/**
 * Removes the part at `path` from the rows or columns it is in; the others share its space. A part split in two
 * becomes the part that is left, keeping the split part's size.
 */
export const removePart = (frame: JsonFramePart, path: string): JsonFramePart => {
  const parent = parentPath(path);
  if (parent === undefined) return frame;
  const index = indexes(path).at(-1)!;
  return changePart(frame, parent, (part) => {
    const direction = part.rows ? "rows" : "columns";
    const left = childrenOf(part)!.filter((_, other) => other !== index);
    if (left.length > 1) return { ...part, [direction]: left };
    const { size: _size, ...only } = left[0];
    return { ...(part.size !== undefined ? { size: part.size } : {}), ...only };
  });
};

/** Adds a part next to the one at `path`, after it, sharing the space with the parts that have no size. */
export const addPartAfter = (frame: JsonFramePart, path: string): JsonFramePart => {
  const parent = parentPath(path);
  if (parent === undefined) return frame;
  const index = indexes(path).at(-1)!;
  return changePart(frame, parent, (part) => {
    const direction = part.rows ? "rows" : "columns";
    const parts = [...childrenOf(part)!];
    parts.splice(index + 1, 0, {});
    return { ...part, [direction]: parts };
  });
};

/** Sets a part's clear size in millimetres, or with undefined lets it share what the others leave. */
export const sizePart = (frame: JsonFramePart, path: string, size: number | undefined): JsonFramePart =>
  changePart(frame, path, ({ size: _size, ...rest }) => (size === undefined ? rest : { size, ...rest }));

/** What fills a part that isn't split. */
export const fillingOf = (part: JsonFramePart): FillingKind =>
  !part.item ? "glass" : part.item.type === "Window" ? (part.item.windowType as FillingKind) : part.item.type;

const newItem = (kind: Exclude<FillingKind, "glass">): JsonFrameItem =>
  kind === "SlidingDoor"
    ? { type: "SlidingDoor" }
    : kind === "StandardDoor"
      ? { type: "StandardDoor", hingeSide: "left", swingDirection: "in" }
      : { type: "Window", windowType: kind as WindowType };

/** Fills a part with glass or a new window or door; a window changing type keeps its other settings. */
export const fillPart = (frame: JsonFramePart, path: string, kind: FillingKind): JsonFramePart =>
  changePart(frame, path, ({ item, ...rest }) => {
    if (kind === "glass") return rest;
    if (item?.type === "Window" && (kind === "awning" || kind === "fixed")) {
      return { ...rest, item: { ...item, windowType: kind } };
    }
    return { ...rest, item: item && fillingOf({ item }) === kind ? item : newItem(kind) };
  });

/** Changes the item in a part, which must have one. */
export const changeItem = (
  frame: JsonFramePart,
  path: string,
  change: (item: JsonFrameItem) => JsonFrameItem,
): JsonFramePart => changePart(frame, path, (part) => (part.item ? { ...part, item: change(part.item) } : part));

/** A window's or door's lites with one direction's number changed, or undefined for a single pane. */
export const changeLites = (
  lites: JsonLites | undefined,
  direction: "columns" | "rows",
  count: number,
): JsonLites | undefined => {
  const { [direction]: _old, ...others } = lites ?? {};
  const changed = count === 1 ? others : { ...others, [direction]: count };
  return Object.keys(changed).length > 0 ? changed : undefined;
};

/** Changes a door's glazing, leaving out what is set to undefined, so that it takes the defaults. */
export const changeDoorGlazing = (item: JsonFrameItem, changes: Partial<JsonDoorGlazing>): JsonFrameItem => {
  if (item.type === "Window") return item;
  const { glazing: old, ...rest } = item;
  const glazing = Object.fromEntries(
    Object.entries({ ...old, ...changes }).filter(([, value]) => value !== undefined),
  ) as JsonDoorGlazing;
  return Object.keys(glazing).length > 0 ? { ...rest, glazing } : rest;
};

/** A short name for the part at a path, such as "Column 2, row 1", or "Whole frame". */
export const partName = (frame: JsonFramePart, path: string) => {
  if (path === "") return "Whole frame";
  const names: string[] = [];
  let part = frame;
  for (const index of indexes(path)) {
    names.push(`${part.rows ? "row" : "column"} ${index + 1}`);
    part = childrenOf(part)![index];
  }
  const text = names.join(", ");
  return text[0].toUpperCase() + text.slice(1);
};

/**
 * Problems with the frame's sizes for a frame of a clear width and height, in millimetres, inside its sill, head and
 * jambs: rows or columns whose sizes leave nothing for the others, or are more than there is room for.
 */
export const frameProblems = (frame: JsonFramePart, width: number, height: number, member: number): string[] => {
  const problems: string[] = [];
  const visit = (part: JsonFramePart, path: string, partWidth: number, partHeight: number) => {
    const parts = childrenOf(part);
    if (!parts) return;
    const rows = !!part.rows;
    const length = (rows ? partHeight : partWidth) - member * (parts.length - 1);
    const fixed = parts.reduce((sum, child) => sum + (child.size ?? 0), 0);
    const flexible = parts.filter((child) => child.size === undefined).length;
    const name = path === "" ? "The frame's" : `${partName(frame, path)}'s`;
    const kind = rows ? "rows" : "columns";
    if (fixed > length + 0.5) {
      problems.push(
        `${name} ${kind} add up to ${Math.round(fixed)} mm, more than the ${Math.round(length)} mm there is.`,
      );
    } else if (!rows && flexible === 0 && Math.abs(fixed - length) > 0.5) {
      // Rows are laid out up to the highest point of the head, so only columns need to fill their space exactly
      problems.push(
        `${name} ${kind} add up to ${Math.round(fixed)} mm, not the ${Math.round(length)} mm there is: leave one blank to fill the rest.`,
      );
    }
    const each = flexible > 0 ? Math.max(0, (length - fixed) / flexible) : 0;
    parts.forEach((child, index) => {
      const size = child.size ?? each;
      visit(child, path === "" ? `${index}` : `${path}.${index}`, rows ? partWidth : size, rows ? size : partHeight);
    });
  };
  visit(frame, "", width, height);
  return problems;
};
