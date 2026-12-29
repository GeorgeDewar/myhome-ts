import type { Building } from "../Building";
import type { Level } from "../Level";
import type { Plan } from "../Plan";

/*
 * Schedules: tables of one kind of item in the plan, a row for each (docs/schedules.md). The window that shows them and
 * the exports both work from these.
 */

export type CellValue = string | number | undefined;

/** What every row has: the item it is about, and where that is. */
export type ScheduleRow = { item: { id: string }; building: Building; level: Level };

export type ScheduleColumn<Row extends ScheduleRow = ScheduleRow> = {
  id: string;
  label: string;
  unit?: string;
  /** More about the column, where its label needs it. */
  description?: string;
  /** For a column of numbers, how many decimal places are shown. Columns without it are text. */
  decimals?: number;
  /** Left out when no row in the plan has a value. */
  optional?: boolean;
  value(row: Row): CellValue;
  /** Whether the row's value comes from the defaults rather than the item itself. */
  inherited?(row: Row): boolean;
  /** What the foot of the table says for the rows shown. */
  total?(rows: readonly Row[]): string;
};

export type Schedule<Row extends ScheduleRow = ScheduleRow> = {
  id: "rooms" | "doors" | "windows" | "walls";
  /** As in the drop-down that chooses one: "Rooms". */
  name: string;
  /** What one and several rows are: "room", "rooms". */
  one: string;
  many: string;
  /** Something to know about the table as a whole. */
  note?: string;
  columns: readonly ScheduleColumn<Row>[];
  rows(plan: Plan): Row[];
};

export type ScheduleId = Schedule["id"];

/** A schedule worked out for a plan, as it is shown or exported. */
export type ScheduleTable = { schedule: Schedule; columns: readonly ScheduleColumn[]; rows: readonly ScheduleRow[] };

export type ScheduleSort = { column: string; descending: boolean };

/** A building's and level's columns, for the schedules to share. */
export const placeColumns: ScheduleColumn[] = [
  {
    id: "building",
    label: "Building",
    optional: true,
    value: ({ building }) => ((building.plan?.buildings.length ?? 0) > 1 ? building.name : undefined),
  },
  { id: "level", label: "Level", value: ({ level }) => level.name },
];

export const isNumeric = (column: ScheduleColumn) => column.decimals !== undefined;

export const columnHeading = ({ label, unit }: ScheduleColumn) => (unit === undefined ? label : `${label} (${unit})`);

/** A value as it is shown: numbers to the column's decimal places. */
export const cellText = (column: ScheduleColumn, value: CellValue) =>
  value === undefined ? "" : typeof value === "number" ? value.toFixed(column.decimals ?? 0) : value;

/** A schedule of the whole plan, in the plan's order. */
export const scheduleTable = (schedule: Schedule, plan: Plan): ScheduleTable => {
  const rows = schedule.rows(plan);
  const columns = schedule.columns.filter(
    (column) => !column.optional || rows.some((row) => column.value(row) !== undefined),
  );
  return { schedule, columns, rows };
};

const collator = new Intl.Collator(undefined, { numeric: true });

/** Rows in order of a column's values, with those that have none last either way. Equal ones keep the plan's order. */
export const sortedRows = (
  { columns, rows }: ScheduleTable,
  sort: ScheduleSort | undefined,
): readonly ScheduleRow[] => {
  const column = columns.find(({ id }) => id === sort?.column);
  if (!sort || !column) return rows;
  const sign = sort.descending ? -1 : 1;
  return rows
    .map((row) => ({ row, value: column.value(row) }))
    .sort(({ value: a }, { value: b }) => {
      if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);
      return sign * (typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b)));
    })
    .map(({ row }) => row);
};
