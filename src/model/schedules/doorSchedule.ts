import { itemRectangle } from "../geom/openingArrangement";
import type { SlidingDoor, StandardDoor } from "../Opening";
import { faceName } from "../openingSettings";
import type { WallFace } from "../Wall";
import { marked, planGlazing, type PlacedItem } from "./glazing";
import { placeColumns, type Schedule } from "./schedule";

export type DoorRow = PlacedItem<StandardDoor | SlidingDoor> & {
  mark: string;
  /** The face the door is described from: the outside of an exterior door, or else face A. */
  from: WallFace;
};

const opposite = (face: WallFace): WallFace => (face === "A" ? "B" : "A");

const isExterior = ({ opening }: DoorRow) => opening.isFaceExterior("A") || opening.isFaceExterior("B");

export const MARK_NOTE =
  "Marks are numbered in the order of the plan, so they can change when doors or windows are added or removed.";

export const doorSchedule: Schedule<DoorRow> = {
  id: "doors",
  name: "Doors",
  one: "door",
  many: "doors",
  note: MARK_NOTE,
  columns: [
    { id: "mark", label: "Mark", value: ({ mark }) => mark },
    ...placeColumns,
    {
      id: "between",
      label: "Between",
      description: "An exterior door's outside comes first",
      value: ({ opening, from }) => `${faceName(opening, from)} / ${faceName(opening, opposite(from))}`,
    },
    {
      id: "opening",
      label: "Opening",
      optional: true,
      value: ({ opening, inFrame }) => (inFrame ? undefined : opening.name),
    },
    { id: "kind", label: "Kind", value: ({ item }) => (item.type === "SlidingDoor" ? "Sliding" : "Hinged") },
    {
      id: "width",
      label: "Width",
      unit: "mm",
      decimals: 0,
      value: ({ opening, item }) => itemRectangle(opening, item).width,
    },
    {
      id: "height",
      label: "Height",
      unit: "mm",
      decimals: 0,
      value: ({ opening, item }) => itemRectangle(opening, item).height,
    },
    {
      id: "hinges",
      label: "Hinges",
      description: "The side the hinges are on, seen from the first place under Between",
      value: ({ item, from }) =>
        item.type === "SlidingDoor" ? undefined : (item.hingeSide === "left") === (from === "A") ? "Left" : "Right",
    },
    {
      id: "opensInto",
      label: "Opens into",
      // A door that swings in comes towards face A
      value: ({ item, opening }) =>
        item.type === "SlidingDoor" ? undefined : faceName(opening, item.swingDirection === "in" ? "A" : "B"),
    },
    {
      id: "glazed",
      label: "Glazed",
      value: ({ item, opening }) => (opening.doorGlazed(item) ? "Yes" : "No"),
      inherited: ({ item }) => item.glazingType === undefined,
      total: (rows) => `${rows.filter(({ item, opening }) => opening.doorGlazed(item)).length} glazed`,
    },
    {
      id: "exterior",
      label: "Exterior",
      value: (row) => (isExterior(row) ? "Yes" : "No"),
      total: (rows) => `${rows.filter(isExterior).length} exterior`,
    },
  ],
  rows: (plan) =>
    marked(
      "D",
      planGlazing(plan).filter(
        (placed): placed is typeof placed & PlacedItem<StandardDoor | SlidingDoor> => placed.item.type !== "Window",
      ),
    ).map((row) => ({ ...row, from: row.opening.windowExteriorFace() })),
};
