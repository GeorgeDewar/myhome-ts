import { strToU8, zipSync } from "fflate";
import { cellText, columnHeading, isNumeric, type ScheduleTable } from "../model/schedules/schedule";

/*
 * Writes schedules as an Excel workbook: a zip of XML files (ECMA-376), with only what these tables need. Numbers are
 * kept in full, and formatted to their column's decimal places.
 */

export const XLSX_FILE_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const CONTENT = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const escaped = (text: string) =>
  text
    // XML can't hold control characters, even escaped
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** A column's letters, from 0: A to Z, then AA and so on. */
const letters = (index: number): string =>
  (index >= 26 ? letters(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));

// The styles in styles.xml, by their place in it: bold, then numbers to 0, 1, 2 and 3 decimal places
const BOLD = 1;
const numberStyle = (decimals: number) => 2 + Math.min(decimals, 3);

const STYLES = `${HEADER}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="0.000"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${[
  1, 164, 2, 165,
]
  .map((format) => `<xf numFmtId="${format}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`)
  .join(
    "",
  )}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

type Cell = { value: string | number | undefined; style?: number };

const sheetXml = (rows: readonly (readonly Cell[])[], widths: readonly number[], table?: { range: string }) => {
  const cell = ({ value, style }: Cell, column: number, row: number) => {
    if (value === undefined) return "";
    const at = `r="${letters(column)}${row + 1}"${style === undefined ? "" : ` s="${style}"`}`;
    return typeof value === "number"
      ? `<c ${at}><v>${value}</v></c>`
      : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escaped(value)}</t></is></c>`;
  };
  return [
    `${HEADER}<worksheet xmlns="${MAIN}">`,
    // The heading row stays in view
    table
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : "",
    `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>`,
    `<sheetData>${rows.map((cells, row) => `<row r="${row + 1}">${cells.map((each, column) => cell(each, column, row)).join("")}</row>`).join("")}</sheetData>`,
    table ? `<autoFilter ref="${table.range}"/>` : "",
    "</worksheet>",
  ].join("");
};

// About as wide as the text, with room for the filter's arrow in the heading
const widthFor = (heading: string, texts: readonly string[]) =>
  Math.min(60, Math.max(heading.length + 4, ...texts.map((text) => text.length + 2)));

/**
 * A workbook with a sheet for each schedule, and one at the end about the plan and what was exported, from `about`'s
 * labels and values.
 */
export const schedulesWorkbook = (
  tables: readonly ScheduleTable[],
  about: readonly (readonly [string, string])[],
): Uint8Array<ArrayBuffer> => {
  const sheets = tables.map(({ schedule, columns, rows }) => {
    const headings = columns.map(columnHeading);
    const range = `A1:${letters(columns.length - 1)}${rows.length + 1}`;
    const cells = rows.map((row) =>
      columns.map((column): Cell => {
        const value = column.value(row);
        return isNumeric(column) ? { value, style: numberStyle(column.decimals!) } : { value };
      }),
    );
    const widths = columns.map((column, index) =>
      widthFor(
        headings[index],
        rows.map((row) => cellText(column, column.value(row))),
      ),
    );
    const heading = headings.map((value): Cell => ({ value, style: BOLD }));
    return { name: schedule.name, range, xml: sheetXml([heading, ...cells], widths, { range }) };
  });
  const names = [...sheets.map(({ name }) => name), "About"];
  const xmls = [
    ...sheets.map(({ xml }) => xml),
    sheetXml(
      about.map(([label, value]) => [{ value: label, style: BOLD }, { value }]),
      [16, 60],
    ),
  ];
  // Excel keeps each filter's range as a hidden name too
  const filters = sheets.map(
    ({ name, range }, index) =>
      `<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1">'${name}'!${range.replace(/[A-Z]+|\d+/g, "$$$&")}</definedName>`,
  );
  const parts: Record<string, string> = {
    "[Content_Types].xml": `${HEADER}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CONTENT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT}.styles+xml"/>${names.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${CONTENT}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${HEADER}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEADER}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${names.map((name, index) => `<sheet name="${escaped(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets><definedNames>${filters.join("")}</definedNames></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEADER}<Relationships xmlns="${PACKAGE}/relationships">${names.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    ...Object.fromEntries(xmls.map((xml, index) => [`xl/worksheets/sheet${index + 1}.xml`, xml])),
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path, text]) => [path, strToU8(text)])));
};
