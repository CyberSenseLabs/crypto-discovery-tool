import { strToU8, zipSync } from "fflate";

/*
 * A minimal .xlsx writer: enough for tables with a styled, frozen header row,
 * filters, column widths and coloured priority cells. Every text cell is written as
 * an inline string, so a value such as "=cmd()" can never be read as a formula.
 */

export type Cell = string | number | null | undefined;

export const STYLE = {
  plain: 0,
  header: 1,
  wrap: 2,
  p1: 3,
  p2: 4,
  p3: 5,
  p4: 6,
  title: 7,
  label: 8,
  /** Left-aligned and wrapped, for columns that mix text and numbers. */
  left: 9,
} as const;
export type StyleId = (typeof STYLE)[keyof typeof STYLE];

export interface SheetSpec {
  name: string;
  columns: { header: string; width: number; wrap?: boolean }[];
  rows: Cell[][];
  /** Freeze the header row and add filters. Off for free-form sheets such as the cover. */
  table: boolean;
  /** Style for one cell, overriding the column default. */
  styleFor?: (row: number, column: number, value: Cell) => StyleId | undefined;
}

export interface WorkbookSpec {
  title: string;
  creator: string;
  created: Date;
  sheets: SheetSpec[];
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function escapeXml(value: string): string {
  return value
    // Characters XML 1.0 cannot carry at all.
    .replace(/[^\u0009\u000A\u000D -퟿-�\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function columnLetter(index: number): string {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

function cellXml(ref: string, value: Cell, style: StyleId): string {
  const s = style === 0 ? "" : ` s="${style}"`;
  if (value === null || value === undefined || value === "") return `<c r="${ref}"${s}/>`;
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${ref}"${s}><v>${value}</v></c>`;
  }
  // Excel limits a cell to 32,767 characters.
  const text = escapeXml(String(value).slice(0, 32767));
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

function sheetXml(sheet: SheetSpec): string {
  const lastColumn = columnLetter(Math.max(0, sheet.columns.length - 1));
  const headerRows = sheet.table ? 1 : 0;
  const lastRow = Math.max(1, sheet.rows.length + headerRows);

  const rows: string[] = [];
  if (sheet.table) {
    rows.push(
      `<row r="1">${sheet.columns
        .map((c, i) => cellXml(`${columnLetter(i)}1`, c.header, STYLE.header))
        .join("")}</row>`,
    );
  }
  sheet.rows.forEach((row, r) => {
    const number = r + 1 + headerRows;
    const cells = sheet.columns.map((column, c) => {
      const value = row[c];
      const style = sheet.styleFor?.(r, c, value) ?? (column.wrap ? STYLE.wrap : STYLE.plain);
      return cellXml(`${columnLetter(c)}${number}`, value, style);
    });
    rows.push(`<row r="${number}">${cells.join("")}</row>`);
  });

  return (
    XML +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="A1:${lastColumn}${lastRow}"/>` +
    "<sheetViews><sheetView workbookViewId=\"0\">" +
    (sheet.table
      ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
        '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
      : "") +
    "</sheetView></sheetViews>" +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${sheet.columns
      .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`)
      .join("")}</cols>` +
    `<sheetData>${rows.join("")}</sheetData>` +
    (sheet.table ? `<autoFilter ref="A1:${lastColumn}${lastRow}"/>` : "") +
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
    "</worksheet>"
  );
}

const fill = (rgb: string) =>
  `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;

const STYLES_XML =
  XML +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="4">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="16"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
  "</fonts>" +
  '<fills count="6">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  fill("0C1524") + // header
  fill("F4B6AC") + // priority 1
  fill("F9DE9C") + // priority 2
  fill("D9E3F1") + // priority 3
  "</fills>" +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="10">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  [3, 4, 5]
    .map(
      (fillId) =>
        `<xf numFmtId="0" fontId="3" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>`,
    )
    .join("") +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>' +
  "</cellXfs>" +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

/** Sheet names: at most 31 characters, none of \ / ? * [ ] : */
const sheetName = (name: string) => name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);

export function writeXlsx(workbook: WorkbookSpec): Uint8Array<ArrayBuffer> {
  const sheets = workbook.sheets.map((sheet) => ({ ...sheet, name: sheetName(sheet.name) }));
  const created = workbook.created.toISOString().replace(/\.\d{3}Z$/, "Z");

  const definedNames = sheets
    .map((sheet, i) =>
      sheet.table
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${escapeXml(
            sheet.name.replace(/'/g, "''"),
          )}'!$A$1:$${columnLetter(sheet.columns.length - 1)}$${sheet.rows.length + 1}</definedName>`
        : "",
    )
    .join("");

  const files: Record<string, string> = {
    "[Content_Types].xml":
      XML +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("") +
      "</Types>",
    "_rels/.rels":
      XML +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      "</Relationships>",
    "docProps/core.xml":
      XML +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${escapeXml(workbook.title)}</dc:title>` +
      `<dc:creator>${escapeXml(workbook.creator)}</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created>` +
      "</cp:coreProperties>",
    "xl/workbook.xml":
      XML +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets>${sheets
        .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets>` +
      (definedNames ? `<definedNames>${definedNames}</definedNames>` : "") +
      "</workbook>",
    "xl/_rels/workbook.xml.rels":
      XML +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      "</Relationships>",
    "xl/styles.xml": STYLES_XML,
  };
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sheet);
  });

  const zipped = zipSync(
    Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])),
    { level: 6, mtime: workbook.created },
  );
  // Copied into a plain ArrayBuffer so it can go straight into a Blob.
  return new Uint8Array(zipped);
}
