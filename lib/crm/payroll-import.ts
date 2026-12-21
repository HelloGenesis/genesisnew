import { type Employee, type Line, type Slip, slipFigures } from "./payroll";

/**
 * Past salaries brought in from a file: people, their slips month by month,
 * and other spend (rent, one-off payments, salaries paid without a slip).
 * Amounts in the file are rupees; the CRM keeps paise. Checking is pure (no
 * database) so the preview and the tests share it; saving lives in
 * payroll-import-store.ts.
 */

export const IMPORT_KIND = "genesis-payroll-import";

export const EXPENSE_CATEGORIES = [
  "SALARY", "FREELANCER", "SOFTWARE", "RENT", "UTILITIES", "MARKETING", "PRODUCTION", "TRAVEL", "EQUIPMENT", "PROFESSIONAL_FEES", "TAXES", "OTHER",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type ImportPerson = {
  key: string;
  name: string;
  designation?: string;
  department?: string;
  joiningDate?: string;
  exitDate?: string;
  sex?: "M" | "F";
  earnings: Line[];
  revisions?: { from: string; before: number; after: number; note?: string }[];
  active: boolean;
};

export type ImportSlip = {
  month: string;
  person: string;
  designation?: string;
  earnings: Line[];
  deductions: Line[];
  additions: Line[];
  workingDays?: number;
  paidLeave: number;
  sickLeave: number;
  /** What was paid, to check the lines against. */
  net: number;
  paidVia: string;
};

export type ImportExpense = {
  key: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  payee?: string;
  amount: number;
  paidVia?: string;
  notes?: string;
};

export type ImportFile = { source?: string; people: ImportPerson[]; slips: ImportSlip[]; expenses: ImportExpense[] };

export type SlipCheck = { slip: ImportSlip; name: string; net: number; gross: number; ok: boolean };
export type ImportCheck = { file: ImportFile; slips: SlipCheck[]; problems: string[] };

const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
const str = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
/** Rupees (2 decimals at most) to paise. */
export const paise = (rupees: number) => Math.round(rupees * 100);

function lines(v: unknown, where: string, problems: string[]): Line[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    problems.push(`${where}: lines must be a list.`);
    return [];
  }
  return v.flatMap((l, i) => {
    const head = str((l as Line)?.head, 80);
    const amount = num((l as Line)?.amount);
    if (!head || !(amount >= 0)) {
      problems.push(`${where}: line ${i + 1} needs a name and an amount of 0 or more.`);
      return [];
    }
    return [{ head, amount: paise(amount) }];
  });
}

/** Reads and checks an import file. Nothing is saved; `problems` empty means it can go in. */
export function checkImport(raw: unknown): ImportCheck {
  const problems: string[] = [];
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.kind !== IMPORT_KIND || r.version !== 1) problems.push(`Not a payroll import file (expected kind "${IMPORT_KIND}", version 1).`);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);

  const people: ImportPerson[] = list(r.people).flatMap((p: Record<string, unknown>, i) => {
    const key = str(p?.key, 60);
    const name = str(p?.name, 120);
    if (!key || !name) {
      problems.push(`Person ${i + 1}: needs a key and a name.`);
      return [];
    }
    const where = name;
    for (const d of ["joiningDate", "exitDate"] as const) if (p[d] !== undefined && !isDay(p[d])) problems.push(`${where}: ${d} must be YYYY-MM-DD.`);
    const revisions = list(p.revisions).flatMap((v: Record<string, unknown>) => {
      if (!isMonth(v?.from) || !(num(v.before) >= 0) || !(num(v.after) >= 0)) {
        problems.push(`${where}: each pay change needs a month and two amounts.`);
        return [];
      }
      return [{ from: v.from, before: paise(num(v.before)), after: paise(num(v.after)), note: str(v.note) }];
    });
    return [{
      key, name,
      designation: str(p.designation), department: str(p.department),
      joiningDate: isDay(p.joiningDate) ? p.joiningDate : undefined,
      exitDate: isDay(p.exitDate) ? p.exitDate : undefined,
      sex: p.sex === "F" || p.sex === "M" ? p.sex : undefined,
      earnings: lines(p.earnings, where, problems),
      revisions,
      active: p.active === true,
    }];
  });
  const byKey = new Map(people.map((p) => [p.key, p]));
  if (byKey.size !== people.length) problems.push("Two people share a key.");

  const seen = new Set<string>();
  const slips: SlipCheck[] = list(r.slips).flatMap((s: Record<string, unknown>, i) => {
    const person = byKey.get(String(s?.person));
    const where = `Slip ${i + 1}${person ? ` (${person.name}, ${String(s.month)})` : ""}`;
    if (!person) {
      problems.push(`${where}: no person with key "${String(s?.person)}".`);
      return [];
    }
    if (!isMonth(s.month)) {
      problems.push(`${where}: month must be YYYY-MM.`);
      return [];
    }
    const id = `${s.month}:${person.key}`;
    if (seen.has(id)) problems.push(`${where}: a second slip for the same person and month.`);
    seen.add(id);
    const net = num(s.net);
    if (!(net >= 0)) problems.push(`${where}: needs the net amount paid.`);
    const slip: ImportSlip = {
      month: s.month,
      person: person.key,
      designation: str(s.designation),
      earnings: lines(s.earnings, where, problems),
      deductions: lines(s.deductions, where, problems),
      additions: lines(s.additions, where, problems),
      workingDays: Number.isInteger(s.workingDays) ? (s.workingDays as number) : undefined,
      paidLeave: Math.max(0, num(s.paidLeave) || 0),
      sickLeave: Math.max(0, num(s.sickLeave) || 0),
      net: paise(net),
      paidVia: str(s.paidVia, 60) ?? "Bank transfer",
    };
    if (!slip.earnings.length) problems.push(`${where}: no earnings.`);
    const f = slipFigures(toSlipInput(slip));
    const ok = f.net === slip.net;
    if (!ok) problems.push(`${where}: the lines come to ${f.net / 100}, not the ${slip.net / 100} paid.`);
    return [{ slip, name: person.name, net: f.net, gross: f.gross, ok }];
  });

  const keys = new Set<string>();
  const expenses: ImportExpense[] = list(r.expenses).flatMap((e: Record<string, unknown>, i) => {
    const key = str(e?.key, 60);
    const description = str(e?.description, 200);
    const where = `Expense ${i + 1}${description ? ` (${description})` : ""}`;
    const amount = num(e?.amount);
    const category = EXPENSE_CATEGORIES.find((c) => c === e?.category);
    if (!key || !description || !isDay(e?.date) || !(amount > 0) || !category) {
      problems.push(`${where}: needs a key, date (YYYY-MM-DD), category, description and an amount above 0.`);
      return [];
    }
    if (keys.has(key)) problems.push(`${where}: key "${key}" is used twice.`);
    keys.add(key);
    return [{ key, date: e.date as string, category, description, payee: str(e.payee, 120), amount: paise(amount), paidVia: str(e.paidVia, 60), notes: str(e.notes, 1000) }];
  });

  return { file: { source: str(r.source), people, slips: slips.map((s) => s.slip), expenses }, slips, problems };
}

/** The slip's lines as the payroll maths reads them: no half days or absences of its own, everything as written. */
export function toSlipInput(s: ImportSlip) {
  return {
    month: s.month,
    earnings: s.earnings,
    halfDays: 0,
    absences: 0,
    otherDeductions: s.deductions,
    reimbursements: s.additions,
    workingDays: s.workingDays,
    statutory: {},
  };
}

/** A slip ready to save for `employee`, as it was that month. */
export function slipFor(s: ImportSlip, employee: Employee): Slip {
  const lastDay = new Date(Date.UTC(Number(s.month.slice(0, 4)), Number(s.month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return {
    ...toSlipInput(s),
    employeeId: employee.id,
    person: { name: employee.name, designation: s.designation ?? employee.designation, joiningDate: employee.joiningDate, sex: employee.sex },
    paidLeave: s.paidLeave,
    sickLeave: s.sickLeave,
    paidVia: s.paidVia,
    paidOn: lastDay,
  };
}

/** Where an imported expense is recognised, so a second import skips it. */
export const expenseReference = (key: string) => `Import ${key}`;
