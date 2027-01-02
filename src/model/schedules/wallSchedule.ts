import { wallCladdingTypeOptions, wallLiningTypeOptions } from "../defaultsFields";
import { compassPoint, faceBearing } from "../geom/compass";
import { polygonsArea } from "../geom/polygonArea";
import { gableWalls } from "../geom/gableWalls";
import { roofGeometry } from "../geom/roofGeometry";
import { wallElevation, withoutOpenings } from "../geom/wallElevation";
import { frame } from "../geom/wallLinings";
import { levelItemNames } from "../itemNames";
import type { Wall, WallFace } from "../Wall";
import { placeColumns, type Schedule, type ScheduleRow } from "./schedule";

export type WallRow = ScheduleRow & {
  item: Wall;
  name: string;
  /** In metres. */
  length: number;
  /** From its lowest point to its highest, in metres. */
  height: number;
  /** Of one side, in square metres. */
  area: number;
  /** The area less openings. */
  netArea: number;
};

const FACES: readonly WallFace[] = ["A", "B"];
// Where along a wall to look at what is beside it, as a long one can pass several rooms
const SAMPLES = [0.1, 0.3, 0.5, 0.7, 0.9];

const sampled = <T>(wall: Wall, value: (along: number) => T): T[] => {
  const { length } = frame(wall);
  return SAMPLES.map((sample) => value(sample * length));
};

const exterior = ({ item: wall }: WallRow): "Yes" | "Part" | "No" => {
  const at = sampled(wall, (along) => FACES.some((face) => wall.isFaceExterior(face, along)));
  return at.every(Boolean) ? "Yes" : at.some(Boolean) ? "Part" : "No";
};

const facing = ({ item: wall, building }: WallRow) => {
  const bearing = building.plan?.georeference?.bearing;
  const outside = FACES.filter((face) => sampled(wall, (along) => wall.isFaceExterior(face, along)).some(Boolean));
  // One between two rooms, or with outside on both sides, doesn't face one way
  return bearing === undefined || outside.length !== 1
    ? undefined
    : compassPoint(faceBearing(wall, outside[0], bearing));
};

/** What finishes a wall's faces, and on how many of them: "Plasterboard, both sides". */
const finish = (
  wall: Wall,
  options: readonly (readonly [string, string])[],
  typeAt: (face: WallFace, along: number) => string | undefined,
) => {
  const sides = new Map<string, number>();
  for (const face of FACES) {
    const types = new Set(sampled(wall, (along) => typeAt(face, along)));
    for (const type of types) if (type !== undefined) sides.set(type, (sides.get(type) ?? 0) + 1);
  }
  if (sides.size === 0) return undefined;
  return [...sides]
    .map(
      ([type, count]) =>
        `${options.find(([id]) => id === type)?.[1] ?? type}, ${count === 2 ? "both sides" : "one side"}`,
    )
    .join("; ");
};

const sum = (rows: readonly WallRow[], value: (row: WallRow) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

export const wallSchedule: Schedule<WallRow> = {
  id: "walls",
  name: "Walls",
  one: "wall",
  many: "walls",
  note: "Areas are of one side of each wall. Virtual walls and the outlines of attic spaces aren't listed, other than a gable's own wall.",
  columns: [
    { id: "name", label: "Name", value: ({ name }) => name },
    ...placeColumns,
    { id: "kind", label: "Kind", value: ({ item }) => (item.glazed ? "Glazed" : "Timber-framed") },
    {
      id: "exterior",
      label: "Exterior",
      description: "Whether either side is outside, or against an outdoor room or attic space",
      value: exterior,
      total: (rows) => `${rows.filter((row) => exterior(row) !== "No").length} exterior`,
    },
    { id: "facing", label: "Facing", optional: true, description: "The way its outside looks", value: facing },
    {
      id: "length",
      label: "Length",
      unit: "mm",
      decimals: 0,
      description: "Along its middle, to the middles of the walls it meets",
      value: ({ length }) => length * 1000,
      total: (rows) => `${sum(rows, ({ length }) => length).toFixed(2)} m`,
    },
    {
      id: "height",
      label: "Height",
      unit: "mm",
      decimals: 0,
      description: "Of its framing or frame, from its lowest point to its highest, as at the peak of a gable",
      value: ({ height }) => height * 1000,
    },
    {
      id: "width",
      label: "Framing",
      unit: "mm",
      decimals: 0,
      description: "How thick its framing or frame is",
      value: ({ item }) => item.width.metres * 1000,
      inherited: ({ item }) => item.explicitWidth === undefined,
    },
    {
      id: "thickness",
      label: "Thickness",
      unit: "mm",
      decimals: 0,
      description: "With its lining and cladding, at the middle of its length",
      value: ({ item }) => (item.finishedOffset("A") + item.finishedOffset("B")) * 1000,
    },
    {
      id: "lining",
      label: "Lining",
      optional: true,
      value: ({ item }) => finish(item, wallLiningTypeOptions, (face, along) => item.liningAt(face, along)?.type),
    },
    {
      id: "cladding",
      label: "Cladding",
      optional: true,
      description: "Against an attic space, only what is above the roof is clad",
      value: ({ item }) => finish(item, wallCladdingTypeOptions, (face, along) => item.claddingAt(face, along)?.type),
    },
    {
      id: "openings",
      label: "Openings",
      decimals: 0,
      value: ({ item }) => item.openings.length,
      total: (rows) => String(sum(rows, ({ item }) => item.openings.length)),
    },
    {
      id: "area",
      label: "Area",
      unit: "m²",
      decimals: 2,
      description: "Of one side, with its openings",
      value: ({ area }) => area,
      total: (rows) => sum(rows, ({ area }) => area).toFixed(2),
    },
    {
      id: "netArea",
      label: "Less openings",
      unit: "m²",
      decimals: 2,
      description: "The area of one side without its openings",
      value: ({ netArea }) => netArea,
      total: (rows) => sum(rows, ({ netArea }) => netArea).toFixed(2),
    },
  ],
  rows: (plan) =>
    plan.buildings.flatMap((building) => {
      const roofs = building.roofs.flatMap((roof) => roofGeometry(roof) ?? []);
      const gables = new Set(gableWalls(roofs).map(({ wall }) => wall));
      return [...building.levels]
        .sort((a, b) => a.number - b.number)
        .flatMap((level) => {
          const names = levelItemNames(level);
          return level.walls
            .filter((wall) => !wall.virtual && (!wall.attic || gables.has(wall)))
            .map((wall): WallRow => {
              const elevation = wallElevation(wall, roofs);
              const heights = elevation.flat(2).map(([, height]) => height);
              return {
                item: wall,
                building,
                level,
                name: names.get(wall) ?? "",
                length: frame(wall).length,
                height: heights.length === 0 ? 0 : Math.max(...heights) - Math.min(...heights),
                area: polygonsArea(elevation),
                netArea: polygonsArea(withoutOpenings(wall, elevation)),
              };
            });
        });
    }),
};
