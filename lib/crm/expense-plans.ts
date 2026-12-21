import "server-only";

import { randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/db";

/**
 * RECURRING EXPENSES AND BUDGETS (Genesis, 21 Dec 2026: expenses "as an
 * expenses manager"). A recurring expense is a template (internet, the
 * accountant's retainer, cloud storage) that each month shows as due until it
 * is added in one click. A budget is a monthly limit per category, shown
 * against what was spent. Both live in the settings table.
 */

export type Recurring = {
  id: string;
  category: string;
  description: string;
  payee?: string;
  amount: number;
  gst: number;
  paidVia?: string;
  /** Day of the month it falls on. */
  day: number;
  active: boolean;
  /** The expense added for each month: { "2026-12": expenseId }. */
  added?: Record<string, string>;
};

const RECURRING = "expense-recurring:";
const BUDGETS = "expense-budgets";

const parse = <T>(value: string): T | null => {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
};

export async function listRecurring(): Promise<Recurring[]> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: RECURRING } } });
  return rows
    .map((r) => parse<Recurring>(r.value))
    .filter((r): r is Recurring => Boolean(r))
    .sort((a, b) => a.day - b.day || a.description.localeCompare(b.description));
}

export async function getRecurring(id: string) {
  const row = await getPrisma().appSetting.findUnique({ where: { key: `${RECURRING}${id}` } });
  return row ? parse<Recurring>(row.value) : null;
}

export async function saveRecurring(input: Omit<Recurring, "id"> & { id?: string }) {
  const r: Recurring = { ...input, id: input.id || randomUUID() };
  const key = `${RECURRING}${r.id}`;
  const value = JSON.stringify(r);
  await getPrisma().appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return r;
}

export async function deleteRecurring(id: string) {
  await getPrisma().appSetting.deleteMany({ where: { key: `${RECURRING}${id}` } });
}

/** Adds a recurring expense for a month, once. Returns the expense's id, or null if it was already added. */
export async function addRecurringFor(r: Recurring, month: string, actorId: string) {
  const prisma = getPrisma();
  const done = r.added?.[month];
  if (done && (await prisma.expense.findUnique({ where: { id: done }, select: { id: true } }))) return null;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const row = await prisma.expense.create({
    data: {
      date: new Date(Date.UTC(y, m - 1, Math.min(r.day, last))),
      category: r.category as never,
      description: r.description,
      payee: r.payee ?? null,
      amountPaise: r.amount,
      gstPaise: r.gst,
      paidVia: r.paidVia ?? null,
      notes: "Recurring expense",
      createdById: actorId,
    },
  });
  await saveRecurring({ ...r, added: { ...(r.added ?? {}), [month]: row.id } });
  return row.id;
}

/** Monthly budget per category, in paise. */
export async function budgets(): Promise<Record<string, number>> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: BUDGETS } });
  return (row && parse<Record<string, number>>(row.value)) || {};
}

export async function saveBudgets(value: Record<string, number>) {
  const v = JSON.stringify(value);
  await getPrisma().appSetting.upsert({ where: { key: BUDGETS }, create: { key: BUDGETS, value: v }, update: { value: v } });
}
