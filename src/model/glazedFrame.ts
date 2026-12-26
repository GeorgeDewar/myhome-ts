import { Distance } from "./geom/Distance";
import type { GlazedMaterial, JsonFrameItem, JsonFramePart } from "./json/Document";
import { Opening, SlidingDoor, StandardDoor, Window } from "./Opening";
import type { Wall } from "./Wall";

/*
 * A glazed wall's frame (docs/glazed-walls.md): members all round and between its parts, which are split into rows or
 * columns, again and again, and filled with glass or a window or door. Sizes are in metres unless they say otherwise.
 */

/** The width of a glazed wall's frame members on the face, for each material, when nothing sets it. */
export const BUILT_IN_MEMBER_WIDTH_MM: Record<GlazedMaterial, number> = { aluminium: 50, timber: 65 };

export type FrameItem = Window | SlidingDoor | StandardDoor;

export class FramePart {
  size?: Distance;
  rows?: FramePart[];
  columns?: FramePart[];
  item?: FrameItem;
  // The glass of a part with no item, kept so that it is the same item each time it is laid out
  private plainGlass?: Window;

  /** What fills the part when it isn't split: its item, or glass glazed straight into the frame. */
  get filling(): FrameItem {
    return this.item ?? (this.plainGlass ??= new Window("direct"));
  }

  /** The part's smaller parts, and which way they run, or undefined if it isn't split. */
  get split(): { direction: "rows" | "columns"; parts: FramePart[] } | undefined {
    if (this.rows) return { direction: "rows", parts: this.rows };
    if (this.columns) return { direction: "columns", parts: this.columns };
    return undefined;
  }

  static fromJson(json: JsonFramePart): FramePart {
    const part = new FramePart();
    if (json.size !== undefined) part.size = Distance.fromJson(json.size);
    if (json.rows) part.rows = json.rows.map(FramePart.fromJson);
    if (json.columns) part.columns = json.columns.map(FramePart.fromJson);
    if (json.item) part.item = frameItemFromJson(json.item);
    return part;
  }

  toJson(): JsonFramePart {
    return {
      ...(this.size ? { size: this.size.toJson() } : {}),
      ...(this.rows ? { rows: this.rows.map((part) => part.toJson()) } : {}),
      ...(this.columns ? { columns: this.columns.map((part) => part.toJson()) } : {}),
      ...(this.item ? { item: frameItemToJson(this.item) } : {}),
    };
  }
}

/** The windows and doors in a glazed wall's frame, if it has one. */
export const frameItems = (wall: Wall): FrameItem[] => {
  const items = (part: FramePart): FrameItem[] => [
    ...(part.item ? [part.item] : []),
    ...(part.split?.parts.flatMap(items) ?? []),
  ];
  return wall.frame ? items(wall.frame) : [];
};

const frameItemFromJson = (json: JsonFrameItem): FrameItem => {
  switch (json.type) {
    case "Window":
      return Window.fromJson(json);
    case "SlidingDoor":
      return SlidingDoor.fromJson(json);
    case "StandardDoor":
      return StandardDoor.fromJson(json);
    default:
      throw new Error(`Unknown frame item type: ${JSON.stringify(json)}`);
  }
};

// Items in a frame have no id, position or size in the file
const frameItemToJson = (item: FrameItem): JsonFrameItem => {
  const { id: _id, x: _x, y: _y, width: _width, height: _height, ...rest } = item.toJson();
  return rest as JsonFrameItem;
};

/** A rectangle in a wall's elevation: along it from its start, and up from its level's floor, in metres. */
export type FrameRectangle = { left: number; right: number; bottom: number; top: number };

/** A part of a frame that isn't split, where it is laid out, and a path naming it, such as "0.2" or "" for the frame. */
export type FrameCell = FrameRectangle & { part: FramePart; path: string };

// Shares a length among parts with sizes and those without, with members between them
const shares = (parts: readonly FramePart[], length: number, member: number) => {
  const available = length - member * (parts.length - 1);
  const fixed = parts.reduce((sum, part) => sum + (part.size?.metres ?? 0), 0);
  const flexible = parts.filter((part) => !part.size).length;
  const each = flexible > 0 ? Math.max(0, (available - fixed) / flexible) : 0;
  return parts.map((part) => part.size?.metres ?? each);
};

/**
 * The parts of a frame that aren't split, laid out inside a rectangle (inside the sill, head and jambs) with `member`
 * between them: rows from the bottom up, columns from the wall's start. Parts with no size share what is left.
 */
export const frameCells = (part: FramePart, inside: FrameRectangle, member: number, path = ""): FrameCell[] => {
  const split = part.split;
  if (!split) return [{ ...inside, part, path }];
  const rows = split.direction === "rows";
  const sizes = shares(split.parts, rows ? inside.top - inside.bottom : inside.right - inside.left, member);
  let at = rows ? inside.bottom : inside.left;
  return split.parts.flatMap((child, index) => {
    const from = at;
    const to = from + sizes[index];
    at = to + member;
    const rectangle = rows ? { ...inside, bottom: from, top: to } : { ...inside, left: from, right: to };
    return frameCells(child, rectangle, member, path === "" ? `${index}` : `${path}.${index}`);
  });
};

/**
 * An opening standing in for a cell of a glazed wall's frame, with its filling as its only item and no lining, so that
 * what is in the frame is drawn, lit and resolved as in an opening. It belongs to the wall without being one of its
 * openings.
 */
export const cellOpening = (wall: Wall, cell: FrameCell): Opening => {
  const width = Math.max(cell.right - cell.left, 1e-6);
  const height = Math.max(cell.top - cell.bottom, 1e-6);
  const opening = new Opening(
    `${wall.id}:frame${cell.path === "" ? "" : `:${cell.path}`}`,
    new Distance(width),
    new Distance((cell.left + cell.right) / 2),
    new Distance(height),
    new Distance(cell.bottom),
  );
  opening.wall = wall;
  opening.lining = { thickness: 0 };
  opening.frameColour = wall.colour;
  opening.contents = [cell.part.filling];
  return opening;
};
