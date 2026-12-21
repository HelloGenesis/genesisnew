"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAuditLog } from "@/lib/audit";
import { toPaise, todayIst } from "@/lib/crm/catalog";
import { EXPENSE_CATEGORY } from "@/lib/crm/company";
import { addRecurringFor, deleteRecurring, getRecurring, listRecurring, saveBudgets, saveRecurring } from "@/lib/crm/expense-plans";
import { type ActionState, day, fail, ok, text } from "@/lib/crm/form-state";
import { removeExpenseReceipt } from "@/lib/crm/receipts";
import { requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";
import type { ExpenseCategory } from "@/lib/generated/prisma/enums";

/** Editing expenses, recurring expenses, budgets and receipts. Finance and owners, Genesis's own books. */

const done = () => revalidatePath("/admin/expenses", "layout");
const isMonth = (v: string | null): v is string => Boolean(v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v));

async function staff() {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  return viewer;
}

export async function updateExpense(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const id = text(form, "id", 60);
  const category = text(form, "category");
  const amount = toPaise(form.get("amount"));
  const description = text(form, "description", 200);
  if (!id) return fail("Nothing to save.");
  if (!category || !(category in EXPENSE_CATEGORY)) return fail("Choose a category.");
  if (!amount) return fail("Enter the amount.");
  if (!description) return fail("Say what it was for.");
  const gst = String(form.get("gst") ?? "").trim() === "" ? 0 : toPaise(form.get("gst"));
  if (gst === null || gst > amount) return fail("GST is an amount, at most the total.");
  await getPrisma().expense.update({
    where: { id },
    data: {
      date: day(form, "date") ?? undefined,
      category: category as ExpenseCategory,
      description,
      payee: text(form, "payee", 120),
      amountPaise: amount,
      gstPaise: gst,
      paidVia: text(form, "paidVia", 60),
      reference: text(form, "reference", 120),
      notes: text(form, "notes", 1000),
    },
  });
  await recordAuditLog({ action: "expense.updated", entity: "expense", entityId: id, actorId: viewer.id });
  done();
  return ok("Saved.");
}

export async function deleteExpenseAndBack(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const id = text(form, "id", 60);
  if (!id) return fail("Nothing to delete.");
  const row = await getPrisma().expense.findUnique({ where: { id }, select: { date: true, reference: true } });
  if (row?.reference?.startsWith("Salary slip ")) return fail("This is a salary slip's row: delete the slip instead, under Salary slips.");
  await getPrisma().expense.deleteMany({ where: { id } });
  await recordAuditLog({ action: "expense.deleted", entity: "expense", entityId: id, actorId: viewer.id });
  done();
  redirect(`/admin/expenses?month=${row ? row.date.toISOString().slice(0, 7) : todayIst().slice(0, 7)}`);
}

export async function removeReceiptAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const expenseId = text(form, "expenseId", 60);
  const id = text(form, "receiptId", 120);
  if (!expenseId || !id) return fail("Nothing to remove.");
  await removeExpenseReceipt(expenseId, id);
  await recordAuditLog({ action: "expense.receipt_removed", entity: "expense", entityId: expenseId, actorId: viewer.id });
  done();
  return ok("Receipt removed (it stays in Drive).");
}

/* --- Recurring --------------------------------------------------------------- */

export async function saveRecurringAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const category = text(form, "category");
  const description = text(form, "description", 200);
  const amount = toPaise(form.get("amount"));
  const gst = String(form.get("gst") ?? "").trim() === "" ? 0 : toPaise(form.get("gst"));
  const dayOf = Number(text(form, "day") ?? 1);
  if (!category || !(category in EXPENSE_CATEGORY)) return fail("Choose a category.");
  if (!description) return fail("Say what it is.");
  if (!amount) return fail("Enter the amount.");
  if (gst === null) return fail("GST is an amount in rupees.");
  if (!Number.isInteger(dayOf) || dayOf < 1 || dayOf > 31) return fail("The day is 1 to 31.");
  const id = text(form, "id", 60) ?? undefined;
  const before = id ? await getRecurring(id) : null;
  await saveRecurring({ id, category, description, payee: text(form, "payee", 120) ?? undefined, amount, gst, paidVia: text(form, "paidVia", 60) ?? undefined, day: dayOf, active: form.get("active") !== "off", added: before?.added });
  await recordAuditLog({ action: id ? "expense.recurring_updated" : "expense.recurring_added", entity: "expense", actorId: viewer.id });
  done();
  return ok(id ? "Saved." : `“${description}” will show as due on the ${dayOf}${dayOf === 1 ? "st" : dayOf === 2 ? "nd" : dayOf === 3 ? "rd" : "th"} each month.`);
}

export async function addRecurringNow(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  if (!isMonth(month)) return fail("Choose a month.");
  const id = text(form, "id", 60);
  const list = id ? [await getRecurring(id)].filter((r) => r !== null) : (await listRecurring()).filter((r) => r.active);
  let added = 0;
  for (const r of list) if (await addRecurringFor(r!, month, viewer.id)) added++;
  await recordAuditLog({ action: "expense.recurring_posted", entity: "expense", entityId: month, actorId: viewer.id, metadata: { added } });
  done();
  return added ? ok(`${added} expense${added === 1 ? "" : "s"} added.`) : ok("Already added this month.");
}

export async function removeRecurring(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const id = text(form, "id", 60);
  if (!id) return fail("Nothing to remove.");
  await deleteRecurring(id);
  await recordAuditLog({ action: "expense.recurring_removed", entity: "expense", entityId: id, actorId: viewer.id });
  done();
  return ok("Removed. Expenses already added stay.");
}

/* --- Budgets ------------------------------------------------------------------- */

export async function saveBudgetsAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const out: Record<string, number> = {};
  for (const key of Object.keys(EXPENSE_CATEGORY)) {
    const raw = String(form.get(`budget.${key}`) ?? "").trim();
    if (!raw) continue;
    const v = toPaise(raw);
    if (v === null) return fail(`Check the budget for ${EXPENSE_CATEGORY[key]}.`);
    if (v > 0) out[key] = v;
  }
  await saveBudgets(out);
  await recordAuditLog({ action: "expense.budgets_saved", entity: "expense", actorId: viewer.id, metadata: { count: Object.keys(out).length } });
  done();
  return ok(Object.keys(out).length ? "Budgets saved." : "Budgets cleared.");
}
