import type { XCell, XSheet } from "@/lib/xlsx";

/**
 * SALARY SLIPS (Genesis, 21 Dec 2026: "the salary structure … like this").
 * Each person's structure (Basic, HRA, Conveyance, Special Pay, Performance
 * Incentive, or other heads), and each month's slip laid out as Genesis's own
 * sheet: earnings, deductions for half days and unexcused absences, net pay,
 * the amount in words, mode of payment, paid and sick leave.
 *
 * Deductions follow the sheet's working: a day is the month's gross over the
 * days in that month (October: ÷ 31), a half day half of that. The working
 * days are the month's days less the absences. The per-day figures are shown
 * on screen for reference only and never go into an export or an email.
 * Nothing here touches the database (lib/crm/payroll-store). Money in paise.
 */

export const COMPANY = "Genesis Events & Media Group";
export const DEFAULT_HEADS = ["Basic", "HRA", "Conveyance", "Special Pay", "Performance Incentive"] as const;
export const PAID_VIA = ["Bank transfer", "UPI", "Cash", "Cheque"] as const;

export type Line = { head: string; amount: number };

export type Employee = {
  id: string;
  name: string;
  designation?: string;
  location?: string;
  /** "2024-01-24". */
  joiningDate?: string;
  /** Where the slip is emailed. */
  email?: string;
  paidVia?: string;
  earnings: Line[];
  active: boolean;
};

export type Slip = {
  /** "2026-10". */
  month: string;
  employeeId: string;
  /** The person as they were that month, so a later change of title or pay doesn't rewrite old slips. */
  person: Pick<Employee, "name" | "designation" | "location" | "joiningDate" | "email">;
  earnings: Line[];
  halfDays: number;
  absences: number;
  /** Anything else taken off (advance, TDS…). */
  otherDeductions: Line[];
  paidLeave: number;
  sickLeave: number;
  /** Set to override the month's days less absences. */
  workingDays?: number;
  paidVia: string;
  /** "2026-10-31". */
  paidOn?: string;
  /** The salary row in Expenses this slip keeps in step. */
  expenseId?: string;
  sentAt?: string;
  sentTo?: string[];
  at?: string;
  by?: string;
};

export const daysIn = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

const fmtMonth = (month: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
/** "October 2026". */
export const monthName = (month: string) => fmtMonth(month);

export const sumLines = (lines: Line[]) => lines.reduce((n, l) => n + l.amount, 0);

export type SlipFigures = {
  gross: number;
  days: number;
  /** The reference figures (on screen only). */
  perDay30: number;
  perDay31: number;
  perDay: number;
  perHalfDay: number;
  halfDayCut: number;
  absenceCut: number;
  deductions: Line[];
  totalDeductions: number;
  /** Rounded to the rupee, as the sheet's ₹9,032. */
  net: number;
  workingDays: number;
};

export function slipFigures(slip: Pick<Slip, "month" | "earnings" | "halfDays" | "absences" | "otherDeductions" | "workingDays">): SlipFigures {
  const gross = sumLines(slip.earnings);
  const days = daysIn(slip.month);
  const perDay = gross / days;
  const perHalfDay = perDay / 2;
  const halfDayCut = Math.round(slip.halfDays * perHalfDay);
  const absenceCut = Math.round(slip.absences * perDay);
  const deductions: Line[] = [
    ...(slip.halfDays ? [{ head: `Half Day (${slip.halfDays})`, amount: halfDayCut }] : []),
    ...(slip.absences ? [{ head: `Unexcused Absence (${slip.absences})`, amount: absenceCut }] : []),
    ...slip.otherDeductions.filter((d) => d.amount > 0),
  ];
  const totalDeductions = sumLines(deductions);
  const net = Math.max(0, Math.round((gross - totalDeductions) / 100) * 100);
  return { gross, days, perDay30: gross / 30, perDay31: gross / 31, perDay, perHalfDay, halfDayCut, absenceCut, deductions, totalDeductions, net, workingDays: slip.workingDays ?? Math.max(0, days - slip.absences) };
}

/* --- Amount in words, the Indian way (lakh, crore) --------------------------- */

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const twoDigits = (n: number) => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const threeDigits = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : "", n % 100 ? twoDigits(n % 100) : ""].filter(Boolean).join(" ");

/** 903200 paise → "Nine Thousand Thirty Two Rupees Only". */
export function rupeesInWords(paise: number) {
  let n = Math.round(paise / 100);
  if (n === 0) return "Zero Rupees Only";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  n %= 1e5;
  const thousand = Math.floor(n / 1e3);
  n %= 1e3;
  if (crore) parts.push(`${crore >= 100 ? threeDigits(crore) : twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return `${parts.join(" ")} Rupees Only`;
}

const dateLong = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return `${day}${suffix} ${new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(d)}`;
};

/* --- The slip, as Genesis's sheet --------------------------------------------- */

const r2 = (paise: number) => Math.round(paise) / 100;
const blank = (s: XCell = { s: "plain" }) => s;

/**
 * One slip's rows, A–F, at a starting row (so a month's tab can stack every
 * person's slip). The per-day reference figures are left out on purpose.
 */
function slipRows(slip: Slip, top: number): { rows: XCell[][]; merges: string[] } {
  const f = slipFigures(slip);
  const R = (i: number) => top + i; // 1-based Excel row of the i-th row in this block
  const rows: XCell[][] = [];
  const merges: string[] = [];
  const merge = (a: string) => merges.push(a);

  rows.push([{ v: COMPANY, s: "banner" }, { s: "banner" }, { s: "banner" }, { s: "banner" }, { s: "banner" }, { s: "banner" }]);
  merge(`A${R(0)}:F${R(0)}`);
  rows.push([{ v: `Salary Slip for ${monthName(slip.month)}`, s: "band" }, { s: "band" }, { s: "band" }, { s: "band" }, { s: "band" }, { s: "band" }]);
  merge(`A${R(1)}:F${R(1)}`);
  rows.push([]);
  for (const [k, v] of [
    ["Name :", slip.person.name],
    ["Designation :", slip.person.designation ?? ""],
    ["Location :", slip.person.location ?? ""],
    ["Joining Date :", dateLong(slip.person.joiningDate)],
  ] as const) rows.push([{ v: k, s: "key" }, { v, s: "plain" }]);
  rows.push([]);

  /* Earnings (A–C) beside deductions (D–F). */
  const head = rows.length;
  rows.push([{ v: `Earnings · ${monthName(slip.month)}`, s: "band" }, { s: "band" }, { s: "band" }, { v: "Deductions", s: "band" }, { s: "band" }, { s: "band" }]);
  merge(`A${R(head)}:C${R(head)}`);
  merge(`D${R(head)}:F${R(head)}`);
  rows.push(["Serial No.", "Salary Head", "Amount (₹)", "Serial No.", "Salary Head", "Amount (₹)"].map((v) => ({ v, s: "band" as const })));
  const lines = Math.max(slip.earnings.length, f.deductions.length, 1);
  const first = rows.length;
  for (let i = 0; i < lines; i++) {
    const e = slip.earnings[i];
    const d = f.deductions[i];
    rows.push([
      e ? { v: i + 1, s: "cell" } : { s: "cell" },
      e ? { v: e.head, s: "cell" } : { s: "cell" },
      e ? { v: r2(e.amount), s: "rupee" } : { s: "cell" },
      d ? { v: i + 1, s: "cell" } : { s: "cell" },
      d ? { v: d.head, s: "cell" } : { s: "cell" },
      d ? { v: r2(d.amount), s: "rupee" } : { s: "cell" },
    ]);
  }
  const last = rows.length - 1;
  rows.push([
    { v: "Total", s: "band" },
    { s: "band" },
    { f: `SUM(C${R(first)}:C${R(last)})`, v: r2(f.gross), s: "rupeeBold" },
    { v: "Total", s: "band" },
    { s: "band" },
    { f: `SUM(F${R(first)}:F${R(last)})`, v: r2(f.totalDeductions), s: "rupeeBold" },
  ]);
  const totals = rows.length - 1;
  rows.push([{ v: "Net Pay :", s: "key" }, { f: `ROUND(C${R(totals)}-F${R(totals)},0)`, v: r2(f.net), s: "rupeeBold" }, blank(), { v: "Total Working Days", s: "band" }, { s: "band" }, { v: f.workingDays, s: "cell" }]);
  merge(`D${R(rows.length - 1)}:E${R(rows.length - 1)}`);
  rows.push([{ v: "Amount in Words:", s: "key" }, { v: rupeesInWords(f.net), s: "plain" }]);
  merge(`B${R(rows.length - 1)}:F${R(rows.length - 1)}`);
  rows.push([{ v: "Mode of Payment :", s: "key" }, { v: slip.paidVia, s: "plain" }]);
  rows.push([{ v: "Paid Leave:", s: "key" }, { v: String(slip.paidLeave), s: "plain" }]);
  rows.push([{ v: "Sick Leave:", s: "key" }, { v: String(slip.sickLeave), s: "plain" }]);
  rows.push([]);
  rows.push([{ v: "\"This payslip is computer generated, hence no signature is required\"", s: "plain" }]);
  merge(`A${R(rows.length - 1)}:F${R(rows.length - 1)}`);
  return { rows, merges };
}

const WIDTHS = [18, 24, 16, 12, 26, 16];
const tabName = (s: string) => s.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);

/** One person's slip, a tab of its own. */
export function slipSheet(slip: Slip): XSheet {
  const { rows, merges } = slipRows(slip, 1);
  return { name: tabName(slip.person.name || "Salary slip"), rows, merges, widths: WIDTHS };
}

/** Every slip of a month, one under another, as one tab. */
export function monthSlipsSheet(month: string, slips: Slip[]): XSheet {
  const rows: XCell[][] = [];
  const merges: string[] = [];
  for (const slip of slips) {
    const block = slipRows(slip, rows.length + 1);
    rows.push(...block.rows, [], []);
    merges.push(...block.merges);
  }
  return { name: tabName(monthName(month)), rows, merges, widths: WIDTHS };
}

const SUMMARY_HEAD = ["Month", "Name", "Designation", ...DEFAULT_HEADS, "Other earnings", "Gross", "Half days", "Absences", "Deductions", "Net pay", "Working days", "Paid leave", "Sick leave", "Mode of payment", "Paid on", "Emailed"];
/* The summary's money columns (D–J, M, N) and each slip's figure for them. */
const MONEY_COLS = ["D", "E", "F", "G", "H", "I", "J", "M", "N"] as const;
function moneyCols(s: Slip): Record<(typeof MONEY_COLS)[number], number> {
  const f = slipFigures(s);
  const head = (h: string) => s.earnings.find((e) => e.head === h)?.amount ?? 0;
  const other = sumLines(s.earnings.filter((e) => !(DEFAULT_HEADS as readonly string[]).includes(e.head)));
  return { D: head("Basic"), E: head("HRA"), F: head("Conveyance"), G: head("Special Pay"), H: head("Performance Incentive"), I: other, J: f.gross, M: f.totalDeductions, N: f.net };
}
const colLetter = (i: number) => String.fromCharCode(65 + i);
const isMoneyCol = (c: string): c is (typeof MONEY_COLS)[number] => (MONEY_COLS as readonly string[]).includes(c);

/** One row per slip, months together with a total each, then a grand total. */
export function payrollSummarySheet(slips: Slip[], updated: string): XSheet {
  const rows: XCell[][] = [
    [{ v: COMPANY, s: "title" }],
    [{ v: `Salary summary · updated ${updated}`, s: "sub" }],
    [],
    SUMMARY_HEAD.map((v) => ({ v, s: "head" as const })),
  ];
  const money = (p: number): XCell => ({ v: r2(p), s: "rupee" });
  const months = [...new Set(slips.map((s) => s.month))].sort();
  const totalRows: number[] = [];
  const totalLine = (label: string, second: string, of: Slip[], formula: (c: string) => string): XCell[] => {
    const line: XCell[] = [{ v: label, s: "label" }, { v: second, s: "label" }, { s: "label" }];
    for (let i = 3; i < SUMMARY_HEAD.length; i++) {
      const c = colLetter(i);
      line.push(isMoneyCol(c) ? { f: formula(c), v: r2(of.reduce((n, s) => n + moneyCols(s)[c], 0)), s: "rupeeBold" } : { s: "label" });
    }
    return line;
  };
  for (const month of months) {
    const of = slips.filter((s) => s.month === month).sort((a, b) => a.person.name.localeCompare(b.person.name));
    const start = rows.length + 1;
    for (const s of of) {
      const f = slipFigures(s);
      const m = moneyCols(s);
      rows.push([
        { v: monthName(month), s: "text" },
        { v: s.person.name, s: "text" },
        { v: s.person.designation ?? "", s: "text" },
        money(m.D), money(m.E), money(m.F), money(m.G), money(m.H), money(m.I), money(m.J),
        { v: s.halfDays, s: "cell" },
        { v: s.absences, s: "cell" },
        money(m.M), money(m.N),
        { v: f.workingDays, s: "cell" },
        { v: s.paidLeave, s: "cell" },
        { v: s.sickLeave, s: "cell" },
        { v: s.paidVia, s: "text" },
        { v: s.paidOn ?? "", s: "text" },
        { v: s.sentAt ? s.sentAt.slice(0, 10) : "", s: "text" },
      ]);
    }
    const end = rows.length;
    rows.push(totalLine(`${monthName(month)} total`, `${of.length} ${of.length === 1 ? "person" : "people"}`, of, (c) => `SUM(${c}${start}:${c}${end})`));
    totalRows.push(rows.length);
    rows.push([]);
  }
  if (months.length > 1) rows.push(totalLine("All months", `${slips.length} slips`, slips, (c) => totalRows.map((r) => `${c}${r}`).join("+")));
  return { name: "Summary", rows, widths: [16, 22, 26, 12, 10, 12, 12, 14, 12, 12, 10, 10, 12, 12, 12, 10, 10, 16, 12, 12] };
}

/** A month's workbook: its summary, then each person's slip on a tab of its own. */
export function monthWorkbook(month: string, slips: Slip[], updated: string): XSheet[] {
  const sorted = [...slips].sort((a, b) => a.person.name.localeCompare(b.person.name));
  const used = new Set<string>();
  return [
    payrollSummarySheet(sorted, updated),
    ...sorted.map((s) => {
      const sheet = slipSheet(s);
      let name = sheet.name;
      for (let i = 2; used.has(name); i++) name = `${sheet.name.slice(0, 28)} ${i}`;
      used.add(name);
      return { ...sheet, name };
    }),
  ];
}

/** The live Google Sheet: the summary of every month, then a tab per month with each person's slip. */
export function payrollBook(slips: Slip[], updated: string): XSheet[] {
  const months = [...new Set(slips.map((s) => s.month))].sort();
  return [payrollSummarySheet(slips, updated), ...months.map((m) => monthSlipsSheet(m, slips.filter((s) => s.month === m).sort((a, b) => a.person.name.localeCompare(b.person.name))))];
}

/** The email that carries a slip (the Excel goes with it). */
export function slipEmail(slip: Slip) {
  const f = slipFigures(slip);
  const first = slip.person.name.split(" ")[0] || slip.person.name;
  return {
    subject: `Salary slip · ${monthName(slip.month)} · ${slip.person.name}`,
    text: [
      `Hi ${first},`,
      "",
      `Your salary slip for ${monthName(slip.month)} is attached.`,
      "",
      `Gross: ₹${r2(f.gross).toLocaleString("en-IN")}`,
      `Deductions: ₹${r2(f.totalDeductions).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `Net pay: ₹${r2(f.net).toLocaleString("en-IN")} (${rupeesInWords(f.net)})`,
      `Mode of payment: ${slip.paidVia}`,
      "",
      "Reply to this email if anything looks wrong.",
    ].join("\n"),
  };
}
