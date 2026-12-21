import type { XCell, XSheet } from "@/lib/xlsx";

/**
 * SALARY SLIPS (Genesis, 21 Dec 2026: "the salary structure … like this", then
 * "think as an employee salary and expenses manager … all the relevant
 * features"). Each person's structure (Basic, HRA, Conveyance, Special Pay,
 * Performance Incentive, or other heads), and each month's slip laid out as
 * Genesis's own sheet: earnings, deductions, net pay, the amount in words,
 * mode of payment, paid and sick leave.
 *
 * Deductions follow the sheet's working: a day is the month's gross over the
 * days in that month (October: ÷ 31), a half day half of that. Then, for
 * whoever has them switched on, the statutory ones as Indian payroll tools
 * (RazorpayX, Zoho Payroll) do them:
 *   PF   12% of the Basic earned, on at most ₹15,000 unless set otherwise;
 *        the employer pays the same 12% on top.
 *   ESI  0.75% of the gross earned, for gross up to ₹21,000 a month; the
 *        employer pays 3.25% on top. Rounded up to the rupee.
 *   PT   Maharashtra's slab: men up to ₹7,500 nil, to ₹10,000 ₹175, above
 *        ₹200 (₹300 in February); women up to ₹25,000 nil, above as men.
 *   TDS  the month's figure, as worked out with the CA.
 * Then advance recovery and anything else taken off. Approved reimbursements
 * are paid with the salary, outside the gross (no LOP or PF on them).
 *
 * The per-day figures are shown on screen for reference only and never go
 * into an export or an email. Nothing here touches the database
 * (lib/crm/payroll-store). Money in paise.
 */

export const COMPANY = "Genesis Events & Media Group";
export const DEFAULT_HEADS = ["Basic", "HRA", "Conveyance", "Special Pay", "Performance Incentive"] as const;
export const PAID_VIA = ["Bank transfer", "UPI", "Cash", "Cheque"] as const;
export const PF_WAGE_CAP = 15_000_00;
export const ESI_GROSS_LIMIT = 21_000_00;

export type Line = { head: string; amount: number };
export type Statutory = { pf?: boolean; pfCap?: boolean; esi?: boolean; pt?: boolean; tds?: number };
export type Sex = "M" | "F";

export type Employee = {
  id: string;
  name: string;
  designation?: string;
  department?: string;
  location?: string;
  /** "2024-01-24". */
  joiningDate?: string;
  /** The last day, for someone who has left. */
  exitDate?: string;
  /** Where the slip is emailed. */
  email?: string;
  phone?: string;
  /** For the professional tax slab. */
  sex?: Sex;
  pan?: string;
  uan?: string;
  paidVia?: string;
  bank?: { holder?: string; account?: string; ifsc?: string; upi?: string };
  earnings: Line[];
  statutory?: Statutory;
  /** Leave a year (April to March). */
  leave?: { paid: number; sick: number };
  /** Each change of the monthly gross. */
  revisions?: { from: string; before: number; after: number; at: string; by?: string; note?: string }[];
  active: boolean;
};

export type Slip = {
  /** "2026-10". */
  month: string;
  employeeId: string;
  /** The person as they were that month, so a later change of title or pay doesn't rewrite old slips. */
  person: Pick<Employee, "name" | "designation" | "location" | "joiningDate" | "email" | "sex" | "pan" | "uan">;
  earnings: Line[];
  halfDays: number;
  absences: number;
  statutory?: Statutory & { sex?: Sex };
  /** Taken back this month from an advance or loan. */
  advance?: number;
  /** Paid with this salary: approved claims, by id. */
  reimbursements?: (Line & { claimId?: string })[];
  /** Anything else taken off. */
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

/** The financial year a month falls in: "2026-10" → "2026-04" to "2027-03". */
export function financialYear(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return { from: `${start}-04`, to: `${start + 1}-03`, label: `FY ${start}-${String(start + 1).slice(2)}` };
}

/** Maharashtra professional tax for a month's gross (see the note at the top). */
export function professionalTax(grossPaise: number, sex: Sex | undefined, month: string) {
  const rupees = grossPaise / 100;
  const feb = month.endsWith("-02");
  if (sex === "F") return rupees <= 25_000 ? 0 : (feb ? 300 : 200) * 100;
  if (rupees <= 7_500) return 0;
  if (rupees <= 10_000) return 175_00;
  return (feb ? 300 : 200) * 100;
}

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
  /** Gross less the half days and absences. */
  earnedGross: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  advance: number;
  employerPf: number;
  employerEsi: number;
  /** Earnings then reimbursements, as on the slip. */
  earningsLines: Line[];
  reimbursed: number;
  totalEarnings: number;
  deductions: Line[];
  totalDeductions: number;
  /** Rounded to the rupee, as the sheet's ₹9,032. */
  net: number;
  /** What the month costs Genesis: gross earned, the employer's PF and ESI, and reimbursements. */
  cost: number;
  workingDays: number;
};

type SlipInput = Pick<Slip, "month" | "earnings" | "halfDays" | "absences" | "otherDeductions" | "workingDays" | "statutory" | "advance" | "reimbursements">;

export function slipFigures(slip: SlipInput): SlipFigures {
  const gross = sumLines(slip.earnings);
  const days = daysIn(slip.month);
  const perDay = gross / days;
  const perHalfDay = perDay / 2;
  const halfDayCut = Math.round(slip.halfDays * perHalfDay);
  const absenceCut = Math.round(slip.absences * perDay);
  const earnedGross = Math.max(0, gross - halfDayCut - absenceCut);
  const ratio = gross ? earnedGross / gross : 0;
  const st = slip.statutory ?? {};
  const basic = slip.earnings.find((e) => e.head === "Basic")?.amount ?? 0;
  const pfWage = Math.round(basic * ratio);
  const pfBase = st.pfCap === false ? pfWage : Math.min(pfWage, PF_WAGE_CAP);
  const toRupee = (p: number) => Math.round(p / 100) * 100;
  const upRupee = (p: number) => Math.ceil(p / 100) * 100;
  const pf = st.pf ? toRupee(pfBase * 0.12) : 0;
  const esiApplies = Boolean(st.esi) && gross <= ESI_GROSS_LIMIT;
  const esi = esiApplies ? upRupee(earnedGross * 0.0075) : 0;
  const pt = st.pt ? professionalTax(earnedGross, st.sex, slip.month) : 0;
  const tds = Math.max(0, st.tds ?? 0);
  const advance = Math.max(0, slip.advance ?? 0);
  const deductions: Line[] = [
    ...(slip.halfDays ? [{ head: `Half Day (${slip.halfDays})`, amount: halfDayCut }] : []),
    ...(slip.absences ? [{ head: `Unexcused Absence (${slip.absences})`, amount: absenceCut }] : []),
    ...(pf ? [{ head: "Provident Fund (12%)", amount: pf }] : []),
    ...(esi ? [{ head: "ESI (0.75%)", amount: esi }] : []),
    ...(pt ? [{ head: "Professional Tax", amount: pt }] : []),
    ...(tds ? [{ head: "TDS", amount: tds }] : []),
    ...(advance ? [{ head: "Advance recovery", amount: advance }] : []),
    ...slip.otherDeductions.filter((d) => d.amount > 0),
  ];
  const reimbursements = (slip.reimbursements ?? []).filter((r) => r.amount > 0).map((r) => ({ head: r.head, amount: r.amount }));
  const reimbursed = sumLines(reimbursements);
  const totalDeductions = sumLines(deductions);
  const totalEarnings = gross + reimbursed;
  const net = Math.max(0, Math.round((totalEarnings - totalDeductions) / 100) * 100);
  const employerPf = st.pf ? toRupee(pfBase * 0.12) : 0;
  const employerEsi = esiApplies ? upRupee(earnedGross * 0.0325) : 0;
  return {
    gross, days, perDay30: gross / 30, perDay31: gross / 31, perDay, perHalfDay, halfDayCut, absenceCut, earnedGross,
    pf, esi, pt, tds, advance, employerPf, employerEsi,
    earningsLines: [...slip.earnings, ...reimbursements], reimbursed, totalEarnings,
    deductions, totalDeductions, net,
    cost: earnedGross + employerPf + employerEsi + reimbursed,
    workingDays: slip.workingDays ?? Math.max(0, days - slip.absences),
  };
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
    ...(slip.person.pan ? [["PAN :", slip.person.pan] as const] : []),
    ...(slip.person.uan ? [["UAN :", slip.person.uan] as const] : []),
  ] as const) rows.push([{ v: k, s: "key" }, { v, s: "plain" }]);
  rows.push([]);

  /* Earnings (A–C) beside deductions (D–F). */
  const head = rows.length;
  rows.push([{ v: `Earnings · ${monthName(slip.month)}`, s: "band" }, { s: "band" }, { s: "band" }, { v: "Deductions", s: "band" }, { s: "band" }, { s: "band" }]);
  merge(`A${R(head)}:C${R(head)}`);
  merge(`D${R(head)}:F${R(head)}`);
  rows.push(["Serial No.", "Salary Head", "Amount (₹)", "Serial No.", "Salary Head", "Amount (₹)"].map((v) => ({ v, s: "band" as const })));
  const earnings = f.earningsLines;
  const lines = Math.max(earnings.length, f.deductions.length, 1);
  const first = rows.length;
  for (let i = 0; i < lines; i++) {
    const e = earnings[i];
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
    { f: `SUM(C${R(first)}:C${R(last)})`, v: r2(f.totalEarnings), s: "rupeeBold" },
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

/* The summary's columns: what each shows, whether it is money (and so totalled). */
type Col = { head: string; width: number; money?: boolean; get: (s: Slip, f: SlipFigures) => string | number };
const headOf = (s: Slip, h: string) => s.earnings.find((e) => e.head === h)?.amount ?? 0;
const COLS: Col[] = [
  { head: "Month", width: 16, get: (s) => monthName(s.month) },
  { head: "Name", width: 22, get: (s) => s.person.name },
  { head: "Designation", width: 26, get: (s) => s.person.designation ?? "" },
  ...DEFAULT_HEADS.map((h): Col => ({ head: h, width: h.length > 12 ? 13 : 11, money: true, get: (s) => headOf(s, h) })),
  { head: "Other earnings", width: 11, money: true, get: (s) => sumLines(s.earnings.filter((e) => !(DEFAULT_HEADS as readonly string[]).includes(e.head))) },
  { head: "Gross", width: 12, money: true, get: (_, f) => f.gross },
  { head: "Half days", width: 8, get: (s) => s.halfDays },
  { head: "Absences", width: 8, get: (s) => s.absences },
  { head: "Loss of pay", width: 11, money: true, get: (_, f) => f.halfDayCut + f.absenceCut },
  { head: "PF", width: 9, money: true, get: (_, f) => f.pf },
  { head: "ESI", width: 9, money: true, get: (_, f) => f.esi },
  { head: "PT", width: 8, money: true, get: (_, f) => f.pt },
  { head: "TDS", width: 9, money: true, get: (_, f) => f.tds },
  { head: "Advance recovery", width: 10, money: true, get: (_, f) => f.advance },
  { head: "Other deductions", width: 10, money: true, get: (s) => sumLines(s.otherDeductions) },
  { head: "Total deductions", width: 11, money: true, get: (_, f) => f.totalDeductions },
  { head: "Reimbursements", width: 12, money: true, get: (_, f) => f.reimbursed },
  { head: "Net pay", width: 12, money: true, get: (_, f) => f.net },
  { head: "Employer PF", width: 10, money: true, get: (_, f) => f.employerPf },
  { head: "Employer ESI", width: 10, money: true, get: (_, f) => f.employerEsi },
  { head: "Cost to Genesis", width: 13, money: true, get: (_, f) => f.cost },
  { head: "Working days", width: 8, get: (_, f) => f.workingDays },
  { head: "Paid leave", width: 7, get: (s) => s.paidLeave },
  { head: "Sick leave", width: 7, get: (s) => s.sickLeave },
  { head: "Mode of payment", width: 15, get: (s) => s.paidVia },
  { head: "Paid on", width: 11, get: (s) => s.paidOn ?? "" },
  { head: "Emailed", width: 11, get: (s) => (s.sentAt ? s.sentAt.slice(0, 10) : "") },
];
const colLetter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(65 + i - 26)}`);

/** One row per slip, months together with a total each, then a grand total. */
export function payrollSummarySheet(slips: Slip[], updated: string): XSheet {
  const rows: XCell[][] = [
    [{ v: COMPANY, s: "title" }],
    [{ v: `Salary summary · updated ${updated}`, s: "sub" }],
    [],
    COLS.map((c) => ({ v: c.head, s: "head" as const })),
  ];
  const months = [...new Set(slips.map((s) => s.month))].sort();
  const totalRows: number[] = [];
  const totalLine = (label: string, second: string, of: Slip[], formula: (c: string) => string): XCell[] =>
    COLS.map((c, i): XCell => {
      if (i === 0) return { v: label, s: "label" };
      if (i === 1) return { v: second, s: "label" };
      if (!c.money) return { s: "label" };
      return { f: formula(colLetter(i)), v: r2(of.reduce((n, s) => n + Number(c.get(s, slipFigures(s))), 0)), s: "rupeeBold" };
    });
  for (const month of months) {
    const of = slips.filter((s) => s.month === month).sort((a, b) => a.person.name.localeCompare(b.person.name));
    const start = rows.length + 1;
    for (const s of of) {
      const f = slipFigures(s);
      rows.push(COLS.map((c): XCell => {
        const v = c.get(s, f);
        return c.money ? { v: r2(Number(v)), s: "rupee" } : typeof v === "number" ? { v, s: "cell" } : { v, s: "text" };
      }));
    }
    const end = rows.length;
    rows.push(totalLine(`${monthName(month)} total`, `${of.length} ${of.length === 1 ? "person" : "people"}`, of, (c) => `SUM(${c}${start}:${c}${end})`));
    totalRows.push(rows.length);
    rows.push([]);
  }
  if (months.length > 1) rows.push(totalLine("All months", `${slips.length} slips`, slips, (c) => totalRows.map((r) => `${c}${r}`).join("+")));
  return { name: "Summary", rows, widths: COLS.map((c) => c.width) };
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
