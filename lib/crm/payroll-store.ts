import "server-only";

import { randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/db";

import { type Employee, type Slip, daysIn, monthName, slipFigures } from "./payroll";

/**
 * Where salary structures and slips are kept: the settings table, one key a
 * person (`payroll-person:<id>`) and one a slip (`payroll-slip:2026-10:<id>`),
 * read only by the finance pages (no migration needed). Each slip keeps its
 * salary row in Expenses in step, so the month's spend and the "Salaries"
 * figure stay right.
 */

const PERSON = "payroll-person:";
const SLIP = "payroll-slip:";
const SETTINGS = "payroll-settings";

export type PayrollSettings = {
  /** Copied on every slip email (an accountant, HR). */
  cc?: string[];
  /** Day of the month salaries are paid for the month before (default 7). */
  payday?: number;
};

const parse = <T>(value: string): T | null => {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
};

export async function listEmployees(): Promise<Employee[]> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: PERSON } } });
  return rows
    .map((r) => parse<Employee>(r.value))
    .filter((e): e is Employee => Boolean(e))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

export async function getEmployee(id: string) {
  const row = await getPrisma().appSetting.findUnique({ where: { key: `${PERSON}${id}` } });
  return row ? parse<Employee>(row.value) : null;
}

export async function saveEmployee(input: Omit<Employee, "id"> & { id?: string }) {
  const employee: Employee = { ...input, id: input.id || randomUUID() };
  const key = `${PERSON}${employee.id}`;
  const value = JSON.stringify(employee);
  await getPrisma().appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return employee;
}

export async function listSlips(month?: string): Promise<Slip[]> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: month ? `${SLIP}${month}:` : SLIP } } });
  return rows.map((r) => parse<Slip>(r.value)).filter((s): s is Slip => Boolean(s));
}

export async function getSlip(month: string, employeeId: string) {
  const row = await getPrisma().appSetting.findUnique({ where: { key: `${SLIP}${month}:${employeeId}` } });
  return row ? parse<Slip>(row.value) : null;
}

/** Saves the slip and its salary row in Expenses (net pay, paid on the slip's date). */
export async function saveSlip(slip: Slip, actorId: string) {
  const prisma = getPrisma();
  const f = slipFigures(slip);
  /* Paid on the slip's date, or the month's last day. */
  const paidOn = new Date(`${slip.paidOn ?? `${slip.month}-${daysIn(slip.month)}`}T00:00:00Z`);
  const expense = {
    date: paidOn,
    category: "SALARY" as const,
    description: `Salary · ${monthName(slip.month)}`,
    payee: slip.person.name.slice(0, 120),
    amountPaise: f.net,
    paidVia: slip.paidVia.slice(0, 60),
    reference: `Salary slip ${slip.month}`,
  };
  const existing = slip.expenseId ? await prisma.expense.findUnique({ where: { id: slip.expenseId }, select: { id: true } }) : null;
  const row = existing ? await prisma.expense.update({ where: { id: existing.id }, data: expense }) : await prisma.expense.create({ data: { ...expense, createdById: actorId } });
  const saved: Slip = { ...slip, expenseId: row.id };
  const key = `${SLIP}${slip.month}:${slip.employeeId}`;
  const value = JSON.stringify(saved);
  await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return saved;
}

/** Notes that a slip went out, without touching its figures or its expense row. */
export async function markSlipSent(slip: Slip, to: string[]) {
  const key = `${SLIP}${slip.month}:${slip.employeeId}`;
  const value = JSON.stringify({ ...slip, sentAt: new Date().toISOString(), sentTo: to });
  await getPrisma().appSetting.update({ where: { key }, data: { value } });
}

export async function deleteSlip(month: string, employeeId: string) {
  const prisma = getPrisma();
  const slip = await getSlip(month, employeeId);
  if (!slip) return;
  if (slip.expenseId) await prisma.expense.deleteMany({ where: { id: slip.expenseId } });
  await prisma.appSetting.deleteMany({ where: { key: `${SLIP}${month}:${employeeId}` } });
  await settleClaims(employeeId, month, []);
}

export async function payrollSettings(): Promise<PayrollSettings> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: SETTINGS } });
  return (row && parse<PayrollSettings>(row.value)) || {};
}

export async function savePayrollSettings(settings: PayrollSettings) {
  const value = JSON.stringify(settings);
  await getPrisma().appSetting.upsert({ where: { key: SETTINGS }, create: { key: SETTINGS, value }, update: { value } });
}

/* --- The month's payroll run: draft → approved (slips locked) → paid ------- */

export type RunStatus = "draft" | "approved" | "paid";
export type PayrollRun = { month: string; status: RunStatus; approvedAt?: string; approvedBy?: string; paidOn?: string; paidAt?: string; paidBy?: string };

const RUN = "payroll-run:";

export async function getRun(month: string): Promise<PayrollRun> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: `${RUN}${month}` } });
  return (row && parse<PayrollRun>(row.value)) || { month, status: "draft" };
}

export async function listRuns(): Promise<PayrollRun[]> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: RUN } } });
  return rows.map((r) => parse<PayrollRun>(r.value)).filter((r): r is PayrollRun => Boolean(r));
}

export async function saveRun(run: PayrollRun) {
  const key = `${RUN}${run.month}`;
  const value = JSON.stringify(run);
  await getPrisma().appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Marks the month paid on `paidOn`: every slip's date, and its salary row in Expenses. */
export async function markRunPaid(month: string, paidOn: string) {
  const prisma = getPrisma();
  for (const slip of await listSlips(month)) {
    const saved: Slip = { ...slip, paidOn };
    const key = `${SLIP}${month}:${slip.employeeId}`;
    await prisma.appSetting.update({ where: { key }, data: { value: JSON.stringify(saved) } });
    if (slip.expenseId) await prisma.expense.updateMany({ where: { id: slip.expenseId }, data: { date: new Date(`${paidOn}T00:00:00Z`) } });
  }
}

/* --- Advances and loans, recovered from salary ------------------------------ */

export type Advance = { id: string; employeeId: string; date: string; amount: number; monthly: number; note?: string; at: string; by?: string };
const ADVANCE = "payroll-advance:";

export async function listAdvances(employeeId?: string): Promise<Advance[]> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: ADVANCE } } });
  return rows
    .map((r) => parse<Advance>(r.value))
    .filter((a): a is Advance => Boolean(a) && (!employeeId || a!.employeeId === employeeId))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function saveAdvance(input: Omit<Advance, "id"> & { id?: string }) {
  const advance: Advance = { ...input, id: input.id || randomUUID() };
  const key = `${ADVANCE}${advance.id}`;
  const value = JSON.stringify(advance);
  await getPrisma().appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return advance;
}

export async function deleteAdvance(id: string) {
  await getPrisma().appSetting.deleteMany({ where: { key: `${ADVANCE}${id}` } });
}

/**
 * What a person still owes on advances, leaving out one month's slip (the
 * one being made or edited), and what to take back that month: the monthly
 * recovery of every advance, at most what's left.
 */
export function advanceBalance(advances: Advance[], slips: Slip[], employeeId: string, exceptMonth?: string) {
  const mine = advances.filter((a) => a.employeeId === employeeId);
  const given = mine.reduce((n, a) => n + a.amount, 0);
  const recovered = slips.filter((s) => s.employeeId === employeeId && s.month !== exceptMonth).reduce((n, s) => n + (s.advance ?? 0), 0);
  const balance = Math.max(0, given - recovered);
  const monthly = mine.reduce((n, a) => n + a.monthly, 0);
  return { given, recovered, balance, suggested: Math.min(balance, monthly) };
}

/* --- Reimbursement claims, paid with the salary ------------------------------ */

/**
 * A claim's life (Genesis, 21 Dec 2026, as in Odoo): draft → pending
 * (submitted) → approved → posted (awaiting payment) → paid; "changes" when
 * the reviewer sends it back, "rejected" for good. Approved claims reimbursed
 * through payroll go on the next slip; direct ones become a due to pay.
 */
export type ClaimStatus = "draft" | "pending" | "changes" | "approved" | "posted" | "rejected" | "paid";
export type ClaimEvent = { at: string; by: string; byName?: string; action: string; text?: string };
export type Claim = {
  id: string;
  employeeId: string;
  date: string;
  what: string;
  amount: number;
  category?: string;
  /** A receipt kept in Drive (lib/crm/receipts). */
  receipt?: { id: string; name: string; mimeType: string };
  status: ClaimStatus;
  /** The slip it was paid with. */
  month?: string;
  note?: string;
  at: string;
  by?: string;
  decidedBy?: string;
  /** Who paid: the employee (to reimburse) or the company (nothing to reimburse). Missing = employee. */
  paidBy?: "employee" | "company";
  /** How an employee is paid back: with salary (default) or directly. */
  via?: "payroll" | "direct";
  division?: string;
  projectId?: string;
  client?: string;
  billable?: boolean;
  /** The CRM user who filed it (no approving your own). */
  byUserId?: string;
  /** The due made for a direct reimbursement, or the expense booked for a company-paid one. */
  dueId?: string;
  expenseId?: string;
  /** Comments and every step, oldest first. */
  log?: ClaimEvent[];
};
const CLAIM = "payroll-claim:";

export async function listClaims(filter: { employeeId?: string; status?: ClaimStatus[] } = {}): Promise<Claim[]> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: CLAIM } } });
  return rows
    .map((r) => parse<Claim>(r.value))
    .filter((c): c is Claim => Boolean(c))
    .filter((c) => (!filter.employeeId || c.employeeId === filter.employeeId) && (!filter.status || filter.status.includes(c.status)))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function getClaim(id: string) {
  const row = await getPrisma().appSetting.findUnique({ where: { key: `${CLAIM}${id}` } });
  return row ? parse<Claim>(row.value) : null;
}

export async function saveClaim(input: Omit<Claim, "id"> & { id?: string }) {
  const claim: Claim = { ...input, id: input.id || randomUUID() };
  const key = `${CLAIM}${claim.id}`;
  const value = JSON.stringify(claim);
  await getPrisma().appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return claim;
}

export async function deleteClaim(id: string) {
  await getPrisma().appSetting.deleteMany({ where: { key: `${CLAIM}${id}` } });
}

/** After a slip is saved or deleted: its claims are paid with it, any it dropped are approved again. */
export async function settleClaims(employeeId: string, month: string, paidIds: string[]) {
  for (const c of await listClaims({ employeeId })) {
    if (paidIds.includes(c.id) && (c.status !== "paid" || c.month !== month)) await saveClaim({ ...c, status: "paid", month });
    else if (!paidIds.includes(c.id) && c.status === "paid" && c.month === month) await saveClaim({ ...c, status: "approved", month: undefined });
  }
}

/** Leave taken in the financial year of `month`, from the slips. */
export function leaveTaken(slips: Slip[], employeeId: string, fy: { from: string; to: string }) {
  const of = slips.filter((s) => s.employeeId === employeeId && s.month >= fy.from && s.month <= fy.to);
  return { paid: of.reduce((n, s) => n + s.paidLeave, 0), sick: of.reduce((n, s) => n + s.sickLeave, 0) };
}
