import { cellText, columnHeading, type ScheduleTable } from "../model/schedules/schedule";

/**
 * Text that a spreadsheet would run as a formula, such as a room named "=1+1", with an apostrophe before it, so that it
 * is read as text.
 */
const withoutFormula = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const textRows = ({ columns, rows }: ScheduleTable) => [
  columns.map((column) => withoutFormula(columnHeading(column))),
  ...rows.map((row) =>
    columns.map((column) => {
      const value = column.value(row);
      const text = cellText(column, value);
      return typeof value === "string" ? withoutFormula(text) : text;
    }),
  ),
];

const quoted = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** A schedule as a CSV file (RFC 4180), with a byte-order mark so that Excel reads macrons correctly. */
export const scheduleCsv = (table: ScheduleTable) =>
  "\uFEFF" +
  textRows(table)
    .map((cells) => `${cells.map(quoted).join(",")}\r\n`)
    .join("");

/** A schedule as tab-separated text, which pastes into a spreadsheet as cells. */
export const scheduleText = (table: ScheduleTable) =>
  textRows(table)
    .map((cells) => cells.map((text) => text.replace(/\s+/g, " ")).join("\t"))
    .join("\n");
