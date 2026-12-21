import "server-only";

import { getPrisma } from "@/lib/db";

import type { Employee } from "./payroll";
import { type ImportCheck, type ImportFile, checkImport, expenseReference, slipFor } from "./payroll-import";
import { getRun, getSlip, listEmployees, saveEmployee, saveRun, saveSlip } from "./payroll-store";

/**
 * The uploaded file waits here (settings table) until someone looks at the
 * preview and presses Import, so nothing reaches the books unseen.
 */

const DRAFT = "payroll-import:draft";
const LAST = "payroll-import:last";

export type ImportDraft = { raw: unknown; fileName: string; at: string; by: string };
export type ImportResult = {
  at: string;
  by: string;
  fileName: string;
  people: { added: number; matched: number };
  slips: { added: number; skipped: string[] };
  expenses: { added: number; skipped: number };
  monthsMarkedPaid: string[];
};

const read = async <T>(key: string) => {
  const row = await getPrisma().appSetting.findUnique({ where: { key } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
};
const write = async (key: string, data: unknown) => {
  const value = JSON.stringify(data);
  await getPrisma().appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
};

export const importDraft = () => read<ImportDraft>(DRAFT);
export const lastImport = () => read<ImportResult>(LAST);
export const saveImportDraft = (draft: ImportDraft) => write(DRAFT, draft);
export const discardImportDraft = () => getPrisma().appSetting.deleteMany({ where: { key: DRAFT } });

const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

/** Who in the file is already on the payroll (same name): they're kept as they are, and get the slips. */
export async function matchPeople(file: ImportFile) {
  const existing = await listEmployees();
  return new Map(file.people.map((p) => [p.key, existing.find((e) => sameName(e.name, p.name)) ?? null]));
}

/** Previewed months that already have a slip for that person: those are left alone. */
export async function existingSlips(file: ImportFile, matched: Map<string, Employee | null>) {
  const found = new Set<string>();
  for (const s of file.slips) {
    const e = matched.get(s.person);
    if (e && (await getSlip(s.month, e.id))) found.add(`${s.month}:${s.person}`);
  }
  return found;
}

export async function existingExpenseKeys(file: ImportFile) {
  const refs = file.expenses.map((e) => expenseReference(e.key));
  const rows = refs.length ? await getPrisma().expense.findMany({ where: { reference: { in: refs } }, select: { reference: true } }) : [];
  return new Set(rows.map((r) => r.reference));
}

/**
 * Brings the checked file in. Safe to run twice: people match by name, a
 * month that already has someone's slip is skipped, and each expense is
 * recognised by its reference. Months that were still drafts are marked paid
 * (they're history), which locks their slips.
 */
export async function runImport(check: ImportCheck, actorId: string, fileName: string): Promise<ImportResult> {
  if (check.problems.length) throw new Error("The file has problems; fix them first.");
  const { file } = check;
  const prisma = getPrisma();
  const now = new Date().toISOString();
  const matched = await matchPeople(file);
  const result: ImportResult = { at: now, by: actorId, fileName, people: { added: 0, matched: 0 }, slips: { added: 0, skipped: [] }, expenses: { added: 0, skipped: 0 }, monthsMarkedPaid: [] };

  const people = new Map<string, Employee>();
  for (const p of file.people) {
    const found = matched.get(p.key);
    if (found) {
      people.set(p.key, found);
      result.people.matched++;
      continue;
    }
    const saved = await saveEmployee({
      name: p.name,
      designation: p.designation,
      department: p.department,
      joiningDate: p.joiningDate,
      exitDate: p.exitDate,
      sex: p.sex,
      earnings: p.earnings,
      paidVia: "Bank transfer",
      revisions: p.revisions?.map((r) => ({ ...r, at: now, by: actorId, note: r.note ?? "From the salary workbook" })),
      active: p.active,
    });
    people.set(p.key, saved);
    result.people.added++;
  }

  const months = new Set<string>();
  for (const s of [...file.slips].sort((a, b) => a.month.localeCompare(b.month))) {
    const employee = people.get(s.person)!;
    if (await getSlip(s.month, employee.id)) {
      result.slips.skipped.push(`${employee.name} · ${s.month}`);
      continue;
    }
    await saveSlip({ ...slipFor(s, employee), at: now, by: actorId }, actorId);
    result.slips.added++;
    months.add(s.month);
  }

  for (const month of [...months].sort()) {
    const run = await getRun(month);
    if (run.status !== "draft") continue;
    const paidOn = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    await saveRun({ month, status: "paid", approvedAt: now, approvedBy: actorId, paidOn, paidAt: now, paidBy: actorId });
    result.monthsMarkedPaid.push(month);
  }

  const known = await existingExpenseKeys(file);
  for (const e of file.expenses) {
    const reference = expenseReference(e.key);
    if (known.has(reference)) {
      result.expenses.skipped++;
      continue;
    }
    await prisma.expense.create({
      data: {
        date: new Date(`${e.date}T00:00:00Z`),
        category: e.category,
        description: e.description,
        payee: e.payee ?? null,
        amountPaise: e.amount,
        paidVia: e.paidVia ?? null,
        reference,
        notes: e.notes ?? null,
        createdById: actorId,
      },
    });
    result.expenses.added++;
  }

  await write(LAST, result);
  await discardImportDraft();
  return result;
}

export { checkImport };
