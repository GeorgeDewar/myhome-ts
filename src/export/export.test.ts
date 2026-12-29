import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import type { Schedule, ScheduleRow, ScheduleTable } from "../model/schedules/schedule";
import { scheduleCsv, scheduleText } from "./csv";
import { schedulesWorkbook } from "./xlsx";

type Row = ScheduleRow & { name: string; area?: number };

const schedule: Schedule<Row> = {
  id: "rooms",
  name: "Rooms",
  one: "room",
  many: "rooms",
  columns: [
    { id: "name", label: "Name", value: ({ name }) => name },
    { id: "area", label: "Floor area", unit: "m²", decimals: 2, value: ({ area }) => area },
  ],
  rows: () => [],
};
const table = (...rows: [string, number?][]): ScheduleTable => ({
  schedule,
  columns: schedule.columns,
  rows: rows.map(([name, area]) => ({ name, area }) as unknown as Row),
});

it("writes CSV that Excel reads as it is meant, without running names as formulas", () => {
  expect(scheduleCsv(table(["Whānau room", 12.345], ['The "den", upstairs', -1], ["=1+1"]))).toBe(
    '\uFEFFName,Floor area (m²)\r\nWhānau room,12.35\r\n"The ""den"", upstairs",-1.00\r\n\'=1+1,\r\n',
  );
});

it("copies as tab-separated text, with each row on one line", () => {
  expect(scheduleText(table(["Two\nlines", 1]))).toBe("Name\tFloor area (m²)\nTwo lines\t1.00");
});

it("writes a workbook with numbers in full, blanks left out and text escaped", () => {
  const files = unzipSync(schedulesWorkbook([table(["Bed & <bath>\u0001", 12.3456], ["Shed"])], [["Plan", "Home"]]));
  const read = (path: string) => strFromU8(files[path]);
  const sheet = read("xl/worksheets/sheet1.xml");
  expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">Bed &amp; &lt;bath&gt;</t></is></c>');
  expect(sheet).toContain('<c r="B2" s="4"><v>12.3456</v></c>');
  expect(sheet).not.toContain('r="B3"');
  expect(sheet).toContain('<autoFilter ref="A1:B3"/>');
  expect(read("xl/workbook.xml")).toContain("'Rooms'!$A$1:$B$3<");
  expect(read("xl/worksheets/sheet2.xml")).toContain("Home");
});
