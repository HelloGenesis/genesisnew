import "server-only";

/**
 * A SMALL .XLSX WRITER (Genesis, 12 Oct 2026: "export as Excel"). One sheet,
 * a bold, frozen header row, numbers as numbers and text as text. An .xlsx is
 * a zip of a few XML files; this writes that zip directly (stored, not
 * compressed), so no library is needed.
 */

type Cell = string | number | null | undefined;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

function colName(n: number) {
  let s = "";
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function sheetXml(rows: Cell[][]) {
  const cols = Math.max(0, ...rows.slice(0, 200).map((r) => r.length));
  const widths = Array.from({ length: cols }, (_, c) => Math.min(60, Math.max(8, ...rows.slice(0, 200).map((r) => String(r[c] ?? "").length + 2))));
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          const ref = `${colName(c)}${r + 1}`;
          const style = r === 0 ? ' s="1"' : "";
          if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
          if (v === null || v === undefined || v === "") return "";
          return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData></worksheet>`;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files: { name: string; data: string | Buffer }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const data = typeof f.data === "string" ? Buffer.from(f.data, "utf8") : f.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** A one-sheet workbook from rows (the first is the header). */
export function xlsx(sheetName: string, rows: Cell[][]): Buffer {
  return xlsxBook([{ name: sheetName, rows }]);
}

/** A workbook of several sheets, in order (an influencer plan's Summary + Influencer Plan, or INT + EXT). */
export function xlsxBook(sheets: { name: string; rows: Cell[][] }[]): Buffer {
  const names = sheets.map((s, i) => esc(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Sheet${i + 1}`));
  const n = sheets.map((_, i) => i + 1);
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${n.map((i) => `<sheet name="${names[i - 1]}" sheetId="${i}" r:id="rId${i}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
  ]);
}

/**
 * EMPTY TABS WITH A PICTURE ON THE FIRST (Genesis, 29 Oct 2026: the logo on
 * influencer plans showed #REF! once Google started asking before IMAGE()
 * loads anything). Uploaded to Drive as a Google Sheet, the picture stays a
 * picture over the cells, which needs no "Allow access" (lib/crm/plan-sheets).
 * Placed in pixels from the top-left of a cell (0-based column and row); the
 * first tab's column widths and row heights (px) are set so it lands where meant.
 */
export function xlsxWithPicture(tabs: string[], pic: { png: Buffer; col: number; row: number; x: number; y: number; width: number; height: number }, layout: { colsPx?: number[]; rowsPx?: [number, number][] } = {}): Buffer {
  const EMU = 9525;
  const names = tabs.map((t, i) => esc(t.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Sheet${i + 1}`));
  const n = tabs.map((_, i) => i + 1);
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  /* Excel widths are in characters (px ≈ 7 × chars + 5) and heights in points (px × 0.75). */
  const cols = layout.colsPx?.length ? `<cols>${layout.colsPx.map((px, c) => `<col min="${c + 1}" max="${c + 1}" width="${((px - 5) / 7).toFixed(2)}" customWidth="1"/>`).join("")}</cols>` : "";
  const rows = (layout.rowsPx ?? []).map(([r, px]) => `<row r="${r + 1}" ht="${px * 0.75}" customHeight="1"/>`).join("");
  const first = `${cols}<sheetData>${rows}</sheetData><drawing r:id="rId1"/>`;
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS}><sheets>${n.map((i) => `<sheet name="${names[i - 1]}" sheetId="${i}" r:id="rId${i}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}</Relationships>` },
    ...n.map((i) => ({ name: `xl/worksheets/sheet${i}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}>${i === 1 ? first : "<sheetData/>"}</worksheet>` })),
    { name: "xl/worksheets/_rels/sheet1.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/></Relationships>` },
    { name: "xl/drawings/drawing1.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"><xdr:oneCellAnchor><xdr:from><xdr:col>${pic.col}</xdr:col><xdr:colOff>${pic.x * EMU}</xdr:colOff><xdr:row>${pic.row}</xdr:row><xdr:rowOff>${pic.y * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${pic.width * EMU}" cy="${pic.height * EMU}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${pic.width * EMU}" cy="${pic.height * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>` },
    { name: "xl/drawings/_rels/drawing1.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/image" Target="../media/logo.png"/></Relationships>` },
    { name: "xl/media/logo.png", data: pic.png },
  ]);
}

/* --- Formatted sheets ------------------------------------------------------ */

/**
 * A SHEET LAID OUT LIKE AN ACCOUNTANT'S (Genesis, 21 Dec 2026: the GST
 * summary "like this" CA workbook). Cells carry a style and, for totals, a
 * live formula with its value cached, so the file opens right and stays
 * right when someone edits a figure in Excel. The same grid is written to
 * Google Sheets (lib/crm/gst-sheet), so the two never drift apart.
 */
export type XStyle =
  | "title" | "sub" | "head" | "text" | "label" | "money" | "total" | "note"
  /* The salary slip's: green banner, blue bands, bold keys, plain text, centred cells, rupees to the paisa. */
  | "banner" | "band" | "key" | "plain" | "cell" | "rupee" | "rupeeBold";
export type XCell = string | number | null | undefined | { v?: string | number; f?: string; s?: XStyle };
export type XSheet = {
  name: string;
  rows: XCell[][];
  /** Column widths, in characters. */
  widths?: number[];
  /** "A28:F28". */
  merges?: string[];
  /** Row heights in points, by 0-based row. */
  heights?: Record<number, number>;
};

/* Fonts, fills and number formats, then each style as an xf on them; XF is each style's index. */
const FONTS = ['<sz val="11"/><name val="Calibri"/>', '<b/><sz val="14"/><name val="Calibri"/>', '<sz val="11"/><color rgb="FF595959"/><name val="Calibri"/>', '<b/><sz val="11"/><name val="Calibri"/>', '<i/><sz val="10"/><color rgb="FF595959"/><name val="Calibri"/>'];
const FILLS = ["FFDDEBF7", "FFF2F2F2", "FFD9EAD3", "FFCFE2F3"];
const BORDER_THIN = 1;
type Xf = { font?: number; fill?: number; border?: boolean; fmt?: number; align?: string };
const XFS: Record<XStyle, Xf> = {
  title: { font: 1 },
  sub: { font: 2 },
  head: { font: 3, fill: 2, border: true, align: '<alignment horizontal="center" vertical="center" wrapText="1"/>' },
  text: { border: true, align: '<alignment vertical="center"/>' },
  label: { font: 3, fill: 3, border: true, align: '<alignment vertical="center"/>' },
  money: { fmt: 164, border: true, align: '<alignment vertical="center"/>' },
  total: { font: 3, fill: 3, fmt: 164, border: true, align: '<alignment vertical="center"/>' },
  note: { font: 4, align: '<alignment vertical="top" wrapText="1"/>' },
  banner: { font: 3, fill: 4, border: true, align: '<alignment horizontal="center" vertical="center"/>' },
  band: { font: 3, fill: 5, border: true, align: '<alignment horizontal="center" vertical="center"/>' },
  key: { font: 3, align: '<alignment vertical="center"/>' },
  plain: { align: '<alignment vertical="center"/>' },
  cell: { border: true, align: '<alignment horizontal="center" vertical="center"/>' },
  rupee: { fmt: 165, border: true, align: '<alignment horizontal="right" vertical="center"/>' },
  rupeeBold: { font: 3, fill: 5, fmt: 165, border: true, align: '<alignment horizontal="right" vertical="center"/>' },
};
const STYLE_ORDER = Object.keys(XFS) as XStyle[];
const XF = Object.fromEntries(STYLE_ORDER.map((k, i) => [k, i + 1])) as Record<XStyle, number>;

const FORMATTED_STYLES = (() => {
  const xf = (x: Xf) =>
    `<xf numFmtId="${x.fmt ?? 0}" fontId="${x.font ?? 0}" fillId="${x.fill ?? 0}" borderId="${x.border ? BORDER_THIN : 0}" xfId="0"${x.fmt ? ' applyNumberFormat="1"' : ""}${x.font ? ' applyFont="1"' : ""}${x.fill ? ' applyFill="1"' : ""}${x.border ? ' applyBorder="1"' : ""}${x.align ? ` applyAlignment="1">${x.align}</xf>` : "/>"}`;
  const fills = FILLS.map((rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="_ * #,##0_ ;_ * \\-#,##0_ ;_ * &quot;-&quot;??_ ;_ @_ "/><numFmt numFmtId="165" formatCode="&quot;₹&quot;#,##0.00"/></numFmts><fonts count="${FONTS.length}">${FONTS.map((f) => `<font>${f}</font>`).join("")}</fonts><fills count="${FILLS.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills}</fills><borders count="2"><border/><border><left style="thin"><color rgb="FF808080"/></left><right style="thin"><color rgb="FF808080"/></right><top style="thin"><color rgb="FF808080"/></top><bottom style="thin"><color rgb="FF808080"/></bottom></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${STYLE_ORDER.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${STYLE_ORDER.map((k) => xf(XFS[k])).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
})();

function formattedSheetXml(sheet: XSheet) {
  const body = sheet.rows
    .map((row, r) => {
      const cells = row
        .map((raw, c) => {
          const ref = `${colName(c)}${r + 1}`;
          const cell = raw !== null && typeof raw === "object" ? raw : { v: raw ?? undefined };
          const s = cell.s ? ` s="${XF[cell.s]}"` : "";
          if (cell.f) {
            const cached = typeof cell.v === "number" && Number.isFinite(cell.v) ? `<v>${cell.v}</v>` : "";
            return `<c r="${ref}"${s}><f>${esc(cell.f)}</f>${cached}</c>`;
          }
          if (typeof cell.v === "number" && Number.isFinite(cell.v)) return `<c r="${ref}"${s}><v>${cell.v}</v></c>`;
          if (cell.v === undefined || cell.v === "") return s ? `<c r="${ref}"${s}/>` : "";
          return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${esc(String(cell.v))}</t></is></c>`;
        })
        .join("");
      const ht = sheet.heights?.[r];
      return `<row r="${r + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cells}</row>`;
    })
    .join("");
  const cols = sheet.widths?.length ? `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}</sheetData>${merges}<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

/** A workbook of formatted sheets (styles, merges, formulas with cached values). */
export function xlsxFormatted(sheets: XSheet[]): Buffer {
  const names = sheets.map((s, i) => esc(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Sheet${i + 1}`));
  const n = sheets.map((_, i) => i + 1);
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    /* fullCalcOnLoad: Excel recalculates the formulas on open, whatever was cached. */
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${n.map((i) => `<sheet name="${names[i - 1]}" sheetId="${i}" r:id="rId${i}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: FORMATTED_STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: formattedSheetXml(s) })),
  ]);
}
