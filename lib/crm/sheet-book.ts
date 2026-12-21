import "server-only";

import { createHash } from "node:crypto";

import type { sheets_v4 } from "googleapis";

import { getPrisma } from "@/lib/db";
import { getSheets, isSheetsConfigured } from "@/lib/google-sheets";
import type { XCell, XSheet, XStyle } from "@/lib/xlsx";

import { ownSpreadsheet } from "./sheets";

/**
 * A FORMATTED BOOK IN GOOGLE SHEETS: the same XSheet grids the Excel exports
 * are made of (lib/xlsx), written to a "Genesis CRM · <name>" spreadsheet of
 * its own in the company Drive, with the styles, merges, widths and live
 * formulas. Rewritten whole, and only when something in it changed. Used for
 * the GST book (lib/crm/gst-sheet) and the salary slips (lib/crm/payroll-sheet).
 * Waits until the company account has connected Google with file access.
 */

const GREY = { red: 0.75, green: 0.75, blue: 0.75 };
const BORDER = { style: "SOLID", color: GREY };
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
/* Whole rupees, a zero as "-", as the CA's workbook. */
const MONEY = { type: "NUMBER", pattern: '#,##0;-#,##0;"-"' };

const BLUE = { red: 0.812, green: 0.886, blue: 0.953 };
const RUPEE = { type: "CURRENCY", pattern: '"₹"#,##0.00' };

const FORMAT: Record<XStyle, sheets_v4.Schema$CellFormat> = {
  banner: { textFormat: { bold: true }, backgroundColor: { red: 0.851, green: 0.918, blue: 0.827 }, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", borders: BORDERS },
  band: { textFormat: { bold: true }, backgroundColor: BLUE, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", borders: BORDERS },
  key: { textFormat: { bold: true }, verticalAlignment: "MIDDLE" },
  plain: { verticalAlignment: "MIDDLE" },
  cell: { horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", borders: BORDERS },
  rupee: { numberFormat: RUPEE, horizontalAlignment: "RIGHT", verticalAlignment: "MIDDLE", borders: BORDERS },
  rupeeBold: { numberFormat: RUPEE, textFormat: { bold: true }, backgroundColor: BLUE, horizontalAlignment: "RIGHT", verticalAlignment: "MIDDLE", borders: BORDERS },
  title: { textFormat: { bold: true, fontSize: 14 } },
  sub: { textFormat: { foregroundColor: { red: 0.35, green: 0.35, blue: 0.35 } } },
  head: { textFormat: { bold: true }, backgroundColor: { red: 0.867, green: 0.922, blue: 0.969 }, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", wrapStrategy: "WRAP", borders: BORDERS },
  text: { verticalAlignment: "MIDDLE", borders: BORDERS },
  label: { textFormat: { bold: true }, backgroundColor: { red: 0.949, green: 0.949, blue: 0.949 }, verticalAlignment: "MIDDLE", borders: BORDERS },
  money: { numberFormat: MONEY, verticalAlignment: "MIDDLE", borders: BORDERS },
  total: { numberFormat: MONEY, textFormat: { bold: true }, backgroundColor: { red: 0.949, green: 0.949, blue: 0.949 }, verticalAlignment: "MIDDLE", borders: BORDERS },
  note: { textFormat: { italic: true, fontSize: 10, foregroundColor: { red: 0.35, green: 0.35, blue: 0.35 } }, verticalAlignment: "TOP", wrapStrategy: "WRAP" },
};

function cellData(raw: XCell): sheets_v4.Schema$CellData {
  const cell = raw !== null && typeof raw === "object" ? raw : { v: raw ?? undefined };
  const value: sheets_v4.Schema$ExtendedValue | undefined = cell.f
    ? { formulaValue: `=${cell.f}` }
    : typeof cell.v === "number"
      ? { numberValue: cell.v }
      : cell.v
        ? { stringValue: String(cell.v) }
        : undefined;
  return { userEnteredValue: value, userEnteredFormat: cell.s ? FORMAT[cell.s] : undefined };
}

/** "A28:H28" → a GridRange on the sheet. */
function gridRange(sheetId: number, a1: string): sheets_v4.Schema$GridRange {
  const [a, b] = a1.split(":") as [string, string];
  const parse = (ref: string) => {
    const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(ref)!;
    const col = [...letters!].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    return { col, row: Number(digits) - 1 };
  };
  const s = parse(a);
  const e = parse(b);
  return { sheetId, startRowIndex: s.row, endRowIndex: e.row + 1, startColumnIndex: s.col, endColumnIndex: e.col + 1 };
}

function sheetRequests(sheetId: number, sheet: XSheet): sheets_v4.Schema$Request[] {
  const whole = { sheetId };
  return [
    /* Start clean: old merges, values and formats out (a month's tab can shrink as well as grow). */
    { unmergeCells: { range: whole } },
    { updateCells: { range: whole, fields: "userEnteredValue,userEnteredFormat" } },
    { updateSheetProperties: { properties: { sheetId, gridProperties: { hideGridlines: true, frozenRowCount: 0 } }, fields: "gridProperties.hideGridlines,gridProperties.frozenRowCount" } },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: sheet.rows.map((r) => ({ values: r.map(cellData) })), fields: "userEnteredValue,userEnteredFormat" } },
    ...(sheet.merges ?? []).map((m) => ({ mergeCells: { range: gridRange(sheetId, m), mergeType: "MERGE_ALL" } })),
    ...(sheet.widths ?? []).map((w, i) => ({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 }, properties: { pixelSize: Math.round(w * 7 + 5) }, fields: "pixelSize" } })),
    ...Object.entries(sheet.heights ?? {}).map(([r, pt]) => ({ updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: Number(r), endIndex: Number(r) + 1 }, properties: { pixelSize: Math.round(pt / 0.75) }, fields: "pixelSize" } })),
  ];
}


/** Writes `book` to the spreadsheet kept under `key` (made on first use), when it differs from the last write or with `force`. */
export async function writeBook(opts: { key: string; name: string; book: XSheet[]; force?: boolean }) {
  if (!isSheetsConfigured()) return { skipped: "Google Sheets not configured" };
  const prisma = getPrisma();
  const hashKey = `sheet-hash:${opts.key}`;
  const hash = createHash("sha256").update(JSON.stringify(opts.book)).digest("hex");
  const last = await prisma.appSetting.findUnique({ where: { key: hashKey } });
  if (!opts.force && last?.value === hash) return { unchanged: true };

  const own = await ownSpreadsheet(opts.key, opts.name, opts.book[0]?.name ?? "Summary").catch((error: Error) => {
    console.error(`[crm] ${opts.key} sheet`, error.message);
    return null;
  });
  if (!own) return { skipped: "Waiting for the company account to connect Google Drive" };
  const sheets = getSheets();
  const titled = opts.book.map((s) => ({ ...s, title: s.name.slice(0, 100) }));

  /* Add any tab that isn't there yet; learn every tab's id. */
  const meta = await sheets.spreadsheets.get({ spreadsheetId: own.id, fields: "sheets.properties(sheetId,title)" });
  const ids = new Map((meta.data.sheets ?? []).map((s) => [s.properties?.title ?? "", s.properties?.sheetId ?? 0]));
  const missing = titled.filter((s) => !ids.has(s.title));
  if (missing.length) {
    const added = await sheets.spreadsheets.batchUpdate({ spreadsheetId: own.id, requestBody: { requests: missing.map((s) => ({ addSheet: { properties: { title: s.title } } })) } });
    for (const reply of added.data.replies ?? []) {
      const p = reply.addSheet?.properties;
      if (p?.title) ids.set(p.title, p.sheetId ?? 0);
    }
  }

  const requests = titled.flatMap((s) => sheetRequests(ids.get(s.title)!, s));
  /* In the book's order. */
  titled.forEach((s, i) => requests.push({ updateSheetProperties: { properties: { sheetId: ids.get(s.title)!, index: i }, fields: "index" } }));
  await sheets.spreadsheets.batchUpdate({ spreadsheetId: own.id, requestBody: { requests } });

  await prisma.appSetting.upsert({ where: { key: hashKey }, create: { key: hashKey, value: hash }, update: { value: hash } });
  return { written: titled.length };
}
