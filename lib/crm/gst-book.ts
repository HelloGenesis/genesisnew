import type { XCell, XSheet } from "@/lib/xlsx";

/**
 * GENESIS'S GST BOOK (Genesis, 21 Dec 2026: "add this to the GST data …
 * with current data as well"). One row per month, laid out the way the CA
 * sends it ("Summary of GST payable from March to June 26"):
 *
 *   Output (A)  the GST on what Genesis invoiced
 *   Input (B)   the GST credit on what Genesis paid for
 *   Net (A−B)   what is payable, head by head
 *   and, per month, the return: RCM, interest, late fees, cash ledger used,
 *   and the balance actually paid.
 *
 * Where the CA's figures exist they are used as they are (GST_HISTORY in
 * code, or a month entered on the GST page). Every other month is worked out
 * live from the CRM: issued Genesis invoices for output, expenses' GST for
 * input. Nothing here touches the database; lib/crm/gst-summary loads it.
 * All money is in paise.
 */

export const HEADS = ["igst", "cgst", "sgst"] as const;
export type Head = (typeof HEADS)[number];
export type Heads = Record<Head, number>;
export const HEAD_LABEL: Record<Head, string> = { igst: "IGST", cgst: "CGST", sgst: "SGST" };

export type ReturnLine = { otherThanRcm: number; rcm: number; interest: number; lateFee: number; cashUsed: number };
export type ReturnRow = ReturnLine & { total: number; balance: number };

/** A month's figures from the CA (or entered on the GST page). Any part left out is worked out from the CRM. */
export type GstEntry = {
  taxable?: number;
  output?: Heads;
  input?: Heads;
  ret?: Record<Head, ReturnLine>;
  note?: string;
  by?: string;
  at?: string;
};

/** ca: the CA's figures. crm: worked out from the CRM. net: no return entered, so the net payable as it stands. */
export type Source = "ca" | "crm" | "net";
export type CrmMonth = { taxable: number; output: Heads; input: Heads; invoices: number };

export type GstMonthRow = {
  period: string;
  taxable: number;
  output: Heads;
  input: Heads;
  net: Heads;
  ret: Record<Head, ReturnRow>;
  source: { output: Exclude<Source, "net">; input: Exclude<Source, "net">; ret: Exclude<Source, "crm"> };
  invoices: number;
  /** The current month: still filling up. */
  partial: boolean;
  note?: string;
};

export const zeroHeads = (): Heads => ({ igst: 0, cgst: 0, sgst: 0 });
export const sumHeads = (h: Heads) => h.igst + h.cgst + h.sgst;
const rs = (rupees: number) => Math.round(rupees * 100);
const line = (otherThanRcm: number, rcm = 0, interest = 0, lateFee = 0, cashUsed = 0): ReturnLine => ({ otherThanRcm: rs(otherThanRcm), rcm: rs(rcm), interest: rs(interest), lateFee: rs(lateFee), cashUsed: rs(cashUsed) });

const CA_FILE = "From the CA's \"Summary of GST payable from March to June 26\".";

/**
 * THE CA'S FIGURES, MARCH TO JUNE 2026, as sent. Output is CGST + SGST at 9%
 * each, no input credit was claimed, and March's return carries ₹190 RCM per
 * head, interest, late fees and cash ledger used (CGST 780, SGST 786).
 */
export const GST_HISTORY: Record<string, GstEntry> = {
  "2026-03": {
    taxable: rs(160000),
    output: { igst: 0, cgst: rs(14400), sgst: rs(14400) },
    input: zeroHeads(),
    ret: { cgst: line(14210, 190, 115, 475, 780), sgst: line(14210, 190, 121, 475, 786), igst: line(0) },
    note: CA_FILE,
  },
  "2026-04": { taxable: rs(290000), output: { igst: 0, cgst: rs(26100), sgst: rs(26100) }, input: zeroHeads(), note: CA_FILE },
  "2026-05": { taxable: rs(300000), output: { igst: 0, cgst: rs(27000), sgst: rs(27000) }, input: zeroHeads(), note: CA_FILE },
  "2026-06": { taxable: rs(309000), output: { igst: 0, cgst: rs(27810), sgst: rs(27810) }, input: zeroHeads(), note: CA_FILE },
};

export const isPeriod = (v: unknown): v is string => typeof v === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(v);

/** Every month from `from` to `to`, both included ("2026-03" … "2026-06"). */
export function monthsBetween(from: string, to: string): string[] {
  if (!isPeriod(from) || !isPeriod(to) || from > to) return [];
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  for (let i = 0; i < 600; i++) {
    const p = `${y}-${String(m).padStart(2, "0")}`;
    if (p > to) break;
    out.push(p);
    m += 1;
    if (m > 12) [y, m] = [y + 1, 1];
  }
  return out;
}

const fmt = (period: string, month: "short" | "long", year: "numeric" | "2-digit") =>
  new Intl.DateTimeFormat("en-GB", { month, year, timeZone: "UTC" }).format(new Date(`${period}-01T00:00:00Z`));
/** "Mar 2026". */
export const monthLabel = (period: string) => fmt(period, "short", "numeric");
/** "March 2026". */
export const monthLong = (period: string) => fmt(period, "long", "numeric");
/** "March 26", as the CA names the tabs. */
export const monthTab = (period: string) => `${fmt(period, "long", "numeric").split(" ")[0]} ${period.slice(2, 4)}`;

/** The CA's figures win, part by part; the CRM fills in the rest. */
export function combineMonth(period: string, crm: CrmMonth, stored: GstEntry | undefined, today: string): GstMonthRow {
  const entry: GstEntry = { ...GST_HISTORY[period], ...stored };
  const output = entry.output ?? crm.output;
  const taxable = entry.output ? (entry.taxable ?? 0) : crm.taxable;
  const input = entry.input ?? crm.input;
  const net = { igst: output.igst - input.igst, cgst: output.cgst - input.cgst, sgst: output.sgst - input.sgst };
  const ret = Object.fromEntries(
    HEADS.map((h) => {
      const l = entry.ret?.[h] ?? { otherThanRcm: Math.max(0, net[h]), rcm: 0, interest: 0, lateFee: 0, cashUsed: 0 };
      const total = l.otherThanRcm + l.rcm + l.interest + l.lateFee;
      return [h, { ...l, total, balance: total - l.cashUsed }];
    }),
  ) as Record<Head, ReturnRow>;
  return {
    period,
    taxable,
    output,
    input,
    net,
    ret,
    source: { output: entry.output ? "ca" : "crm", input: entry.input ? "ca" : "crm", ret: entry.ret ? "ca" : "net" },
    invoices: crm.invoices,
    partial: period === today.slice(0, 7),
    note: entry.note,
  };
}

/** Totals across months, for the "Grand Total" lines and the page's figures. */
export function totals(rows: GstMonthRow[]) {
  const add = (pick: (r: GstMonthRow) => Heads) => rows.reduce((t, r) => ({ igst: t.igst + pick(r).igst, cgst: t.cgst + pick(r).cgst, sgst: t.sgst + pick(r).sgst }), zeroHeads());
  const ret = (k: keyof ReturnRow) => rows.reduce((n, r) => n + HEADS.reduce((m, h) => m + r.ret[h][k], 0), 0);
  return {
    taxable: rows.reduce((n, r) => n + r.taxable, 0),
    output: add((r) => r.output),
    input: add((r) => r.input),
    net: add((r) => r.net),
    interest: ret("interest"),
    lateFee: ret("lateFee"),
    rcm: ret("rcm"),
    cashUsed: ret("cashUsed"),
    balance: ret("balance"),
  };
}

export const SOURCE_LABEL: Record<Source, string> = { ca: "CA", crm: "CRM", net: "From net" };
const sourceOf = (r: GstMonthRow, part: "output" | "input" | "ret") => `${SOURCE_LABEL[r.source[part]]}${r.partial ? " (so far)" : ""}`;

/** "GST working from March 26 to June 26", or "for March 26". */
export function rangeTitle(rows: GstMonthRow[]) {
  if (!rows.length) return "GST working";
  const a = monthTab(rows[0]!.period);
  const b = monthTab(rows.at(-1)!.period);
  return a === b ? `GST working for ${a}` : `GST working from ${a} to ${b}`;
}

/* --- The workbook: a Summary like the CA's, then one tab per month ------------ */

const r2 = (paise: number) => Math.round(paise) / 100;
const m = (paise: number): XCell => ({ v: r2(paise), s: "money" });
const t = (v: string): XCell => ({ v, s: "text" });
const h = (v: string): XCell => ({ v, s: "head" });
const sum = (f: string, paise: number): XCell => ({ f, v: r2(paise), s: "total" });

export const NET_NOTE =
  "**Net payable is exclusive of interest, late filing fees, and RCM liability. The net payable amount will increase by the applicable interest and late filing fees upon filing of the respective monthly returns.";

export function summarySheet(rows: GstMonthRow[], generated: string): XSheet {
  const out: XCell[][] = [
    [],
    [{ v: "GENESIS EVENTS AND MEDIA GROUP", s: "title" }],
    [{ v: `${rangeTitle(rows)} (as per data available)`, s: "sub" }],
    [{ v: `Updated ${generated}. Source: CA = the CA's figures; CRM = worked out from Genesis's issued invoices and the GST on recorded expenses; From net = no return entered yet.`, s: "sub" }],
    [],
  ];
  const tot = totals(rows);
  const n = rows.length;

  /* Output (A): taxable and the GST on it; the total is taxable + GST, as the CA's. */
  out.push([{ v: "Output (A)", s: "label" }, h("Month"), h("Taxable"), h("IGST"), h("CGST"), h("SGST"), h("Sum of TOTAL"), h("Source")]);
  const outStart = out.length + 1;
  for (const r of rows) {
    const row = out.length + 1;
    out.push([null, t(monthLabel(r.period)), m(r.taxable), m(r.output.igst), m(r.output.cgst), m(r.output.sgst), { f: `SUM(C${row}:F${row})`, v: r2(r.taxable + sumHeads(r.output)), s: "money" }, t(sourceOf(r, "output"))]);
  }
  const outEnd = outStart + n - 1;
  out.push([null, { v: "Grand Total", s: "label" }, sum(`SUM(C${outStart}:C${outEnd})`, tot.taxable), sum(`SUM(D${outStart}:D${outEnd})`, tot.output.igst), sum(`SUM(E${outStart}:E${outEnd})`, tot.output.cgst), sum(`SUM(F${outStart}:F${outEnd})`, tot.output.sgst), sum(`SUM(G${outStart}:G${outEnd})`, tot.taxable + sumHeads(tot.output)), { v: "", s: "label" }]);
  out.push([]);

  /* Input (B): GST credit claimed. */
  out.push([{ v: "Input (B)", s: "label" }, h("Month"), h(""), h("IGST"), h("CGST"), h("SGST"), h("Sum of TOTAL"), h("Source")]);
  const inStart = out.length + 1;
  for (const r of rows) {
    const row = out.length + 1;
    out.push([null, t(monthLabel(r.period)), t(""), m(r.input.igst), m(r.input.cgst), m(r.input.sgst), { f: `SUM(D${row}:F${row})`, v: r2(sumHeads(r.input)), s: "money" }, t(sourceOf(r, "input"))]);
  }
  const inEnd = inStart + n - 1;
  out.push([null, { v: "Grand Total", s: "label" }, { v: "", s: "label" }, sum(`SUM(D${inStart}:D${inEnd})`, tot.input.igst), sum(`SUM(E${inStart}:E${inEnd})`, tot.input.cgst), sum(`SUM(F${inStart}:F${inEnd})`, tot.input.sgst), sum(`SUM(G${inStart}:G${inEnd})`, sumHeads(tot.input)), { v: "", s: "label" }]);
  out.push([]);

  /* Net payable (A−B), as formulas on the two blocks above. */
  out.push([{ v: "**Net Payable (A-B)", s: "label" }, h("Month"), h(""), h("IGST"), h("CGST"), h("SGST"), h("Sum of TOTAL"), h("")]);
  const netStart = out.length + 1;
  rows.forEach((r, i) => {
    const row = out.length + 1;
    const o = outStart + i;
    const b = inStart + i;
    out.push([null, t(monthLabel(r.period)), t(""), { f: `D${o}-D${b}`, v: r2(r.net.igst), s: "money" }, { f: `E${o}-E${b}`, v: r2(r.net.cgst), s: "money" }, { f: `F${o}-F${b}`, v: r2(r.net.sgst), s: "money" }, { f: `SUM(D${row}:F${row})`, v: r2(sumHeads(r.net)), s: "money" }, t("")]);
  });
  const netEnd = netStart + n - 1;
  out.push([null, { v: "Grand Total", s: "label" }, { v: "", s: "label" }, sum(`SUM(D${netStart}:D${netEnd})`, tot.net.igst), sum(`SUM(E${netStart}:E${netEnd})`, tot.net.cgst), sum(`SUM(F${netStart}:F${netEnd})`, tot.net.sgst), sum(`SUM(G${netStart}:G${netEnd})`, sumHeads(tot.net)), { v: "", s: "label" }]);
  out.push([]);

  /* What the returns came to, once RCM, interest, late fees and the cash ledger are in (the month tabs have the detail). */
  out.push([{ v: "As per returns (C)", s: "label" }, h("Month"), h("ON RCM"), h("Interest"), h("Late Fees"), h("Cash balance Utilised"), h("Balance Payable"), h("Source")]);
  const retStart = out.length + 1;
  for (const r of rows) {
    const pick = (k: keyof ReturnRow) => HEADS.reduce((s, x) => s + r.ret[x][k], 0);
    out.push([null, t(monthLabel(r.period)), m(pick("rcm")), m(pick("interest")), m(pick("lateFee")), m(pick("cashUsed")), m(pick("balance")), t(sourceOf(r, "ret"))]);
  }
  const retEnd = retStart + n - 1;
  out.push([null, { v: "Grand Total", s: "label" }, sum(`SUM(C${retStart}:C${retEnd})`, tot.rcm), sum(`SUM(D${retStart}:D${retEnd})`, tot.interest), sum(`SUM(E${retStart}:E${retEnd})`, tot.lateFee), sum(`SUM(F${retStart}:F${retEnd})`, tot.cashUsed), sum(`SUM(G${retStart}:G${retEnd})`, tot.balance), { v: "", s: "label" }]);
  out.push([], []);

  const noteRow = out.length;
  out.push([{ v: NET_NOTE, s: "note" }]);
  return { name: "Summary", rows: out, widths: [20, 14, 14, 12, 12, 12, 16, 14], merges: [`A${noteRow + 1}:H${noteRow + 1}`], heights: { [noteRow]: 48 } };
}

/** One month's return, as the CA's "March 26 GST Payable" tab. */
export function monthSheet(r: GstMonthRow): XSheet {
  const rows: XCell[][] = [
    ["Month", "Nature", "Taxable Supply", "Other than RCM", "ON RCM", "Interest Payable", "Late Fees", "Total Liability", "Cash balance Utilised", "Balance Payable"].map(h),
  ];
  (["cgst", "sgst", "igst"] as const).forEach((x, i) => {
    const row = i + 2;
    const l = r.ret[x];
    rows.push([
      i === 0 ? t(monthLabel(r.period)) : t(""),
      t(HEAD_LABEL[x]),
      i === 0 ? m(r.taxable) : t(""),
      m(l.otherThanRcm),
      m(l.rcm),
      m(l.interest),
      m(l.lateFee),
      { f: `SUM(D${row}:G${row})`, v: r2(l.total), s: "money" },
      m(l.cashUsed),
      { f: `H${row}-I${row}`, v: r2(l.balance), s: "money" },
    ]);
  });
  const all = (k: keyof ReturnRow) => HEADS.reduce((s, x) => s + r.ret[x][k], 0);
  rows.push([{ v: "Total", s: "label" }, { v: "", s: "label" }, { v: "", s: "label" }, sum("SUM(D2:D4)", all("otherThanRcm")), sum("SUM(E2:E4)", all("rcm")), sum("SUM(F2:F4)", all("interest")), sum("SUM(G2:G4)", all("lateFee")), sum("SUM(H2:H4)", all("total")), sum("SUM(I2:I4)", all("cashUsed")), sum("SUM(J2:J4)", all("balance"))]);
  rows.push([]);
  rows.push([{ v: r.source.ret === "ca" ? (r.note ?? "The CA's figures.") : `No return entered yet${r.partial ? " (this month so far)" : ""}: the balance is the net GST after input credit, with no RCM, interest, late fees or cash ledger. Enter the CA's return on the GST page to replace it.`, s: "note" }]);
  return { name: `${monthTab(r.period)} GST Payable`, rows, widths: [12, 10, 16, 16, 12, 16, 12, 16, 20, 16], merges: ["A2:A4", "C2:C4", "A7:J7"], heights: { 0: 32, 6: 32 } };
}

export function gstSheets(rows: GstMonthRow[], generated: string): XSheet[] {
  return [summarySheet(rows, generated), ...rows.map(monthSheet)];
}
