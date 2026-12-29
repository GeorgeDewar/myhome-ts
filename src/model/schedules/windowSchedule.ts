import { compassPoint, faceBearing } from "../geom/compass";
import { itemRectangle } from "../geom/openingArrangement";
import { openingRectangle } from "../geom/openingLining";
import type { Window } from "../Opening";
import { faceName } from "../openingSettings";
import type { WindowType } from "../windowTypes";
import { MARK_NOTE } from "./doorSchedule";
import { marked, planGlazing, type PlacedItem } from "./glazing";
import { placeColumns, type Schedule } from "./schedule";

export type WindowRow = PlacedItem<Window> & { mark: string };

const typeNames: Record<WindowType, string> = { awning: "Awning", fixed: "Fixed", direct: "Direct glazed" };

const insideFace = ({ opening }: WindowRow) => (opening.windowExteriorFace() === "A" ? "B" : "A");

/** How high the bottom and top of a window are above the floor of the room it is in, in millimetres. */
const heights = (row: WindowRow) => {
  const { opening, item, wall } = row;
  const { y, height } = itemRectangle(opening, item);
  const room = wall.roomAgainst(insideFace(row), opening.distanceAlongWall.metres);
  const floor = -(room?.floorOffset.metres ?? 0);
  const head = (openingRectangle(opening).top - floor) * 1000 - y;
  return { sill: head - height, head };
};

const facing = ({ opening, wall, building }: WindowRow) => {
  const bearing = building.plan?.georeference?.bearing;
  const outside = opening.windowExteriorFace();
  // One between two rooms doesn't face outside
  if (bearing === undefined || !opening.isFaceExterior(outside)) return undefined;
  return compassPoint(faceBearing(wall, outside, bearing));
};

export const windowSchedule: Schedule<WindowRow> = {
  id: "windows",
  name: "Windows",
  one: "window",
  many: "windows",
  note: MARK_NOTE,
  columns: [
    { id: "mark", label: "Mark", value: ({ mark }) => mark },
    ...placeColumns,
    { id: "room", label: "Room", value: (row) => faceName(row.opening, insideFace(row)) },
    {
      id: "opening",
      label: "Opening",
      optional: true,
      value: ({ opening, inFrame }) => (inFrame ? undefined : opening.name),
    },
    { id: "facing", label: "Facing", optional: true, description: "The way it looks out", value: facing },
    { id: "type", label: "Type", value: ({ item }) => typeNames[item.windowType] },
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
      id: "sill",
      label: "Sill height",
      unit: "mm",
      decimals: 0,
      description: "From the room's floor to the bottom of the window",
      value: (row) => heights(row).sill,
    },
    {
      id: "head",
      label: "Head height",
      unit: "mm",
      decimals: 0,
      description: "From the room's floor to the top of the window",
      value: (row) => heights(row).head,
    },
    {
      id: "lites",
      label: "Lites",
      decimals: 0,
      description: "The panes its glazing bars divide it into",
      value: ({ item }) => item.liteColumns * item.liteRows,
    },
    {
      id: "glass",
      label: "Glass",
      unit: "m²",
      decimals: 2,
      description: "Inside the sash, less glazing bars",
      value: ({ glass }) => glass,
      total: (rows) => rows.reduce((sum, { glass }) => sum + glass, 0).toFixed(2),
    },
  ],
  rows: (plan) =>
    marked(
      "W",
      planGlazing(plan).filter(
        (placed): placed is typeof placed & PlacedItem<Window> => placed.item.type === "Window" && !placed.plain,
      ),
    ),
};
