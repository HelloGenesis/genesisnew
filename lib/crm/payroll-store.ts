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
}

export async function payrollSettings(): Promise<PayrollSettings> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: SETTINGS } });
  return (row && parse<PayrollSettings>(row.value)) || {};
}

export async function savePayrollSettings(settings: PayrollSettings) {
  const value = JSON.stringify(settings);
  await getPrisma().appSetting.upsert({ where: { key: SETTINGS }, create: { key: SETTINGS, value }, update: { value } });
}
