"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { recordAuditLog } from "@/lib/audit";
import { toPaise } from "@/lib/crm/catalog";
import { BOOK_COOKIE, financeViewer } from "@/lib/crm/finance-book";
import { DIVISIONS, type Division } from "@/lib/crm/finance-calc";
import { FinanceError, addManualDue, recordEntry, reverseEntry, saveAccount, seedDemo, todayFor, transfer, updateDue } from "@/lib/crm/finance-store";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";

/** Finance: accounts, payments, receipts, transfers, reversals, dues and the demo book. */

const done = () => revalidatePath("/admin/finance", "layout");
const division = (form: FormData, name = "division"): Division => {
  const v = String(form.get(name) ?? "");
  return (DIVISIONS.some((d) => d.key === v) ? v : "SHARED") as Division;
};
const paise = (form: FormData, name: string) => {
  const raw = String(form.get(name) ?? "").replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return NaN;
  return toPaise(raw) ?? NaN;
};
const isDay = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
const why = (e: unknown) => (e instanceof FinanceError ? e.message : "Something went wrong. Nothing was saved.");

export async function chooseBook(form: FormData) {
  await financeViewer();
  const demo = form.get("book") === "demo";
  (await cookies()).set(BOOK_COOKIE, demo ? "demo" : "live", { path: "/admin", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
  done();
}

export async function resetDemo(): Promise<ActionState> {
  const { viewer } = await financeViewer();
  await seedDemo(true);
  await recordAuditLog({ action: "finance.demo_reset", entity: "finance", actorId: viewer.id });
  done();
  return ok("Demo book reset to 21 Dec 2026.");
}

export async function saveFinanceAccount(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, demo } = await financeViewer();
  const name = text(form, "name", 80);
  const opening = paise(form, "opening");
  const openingDate = text(form, "openingDate", 10);
  const kind = String(form.get("kind") ?? "BANK");
  const last4 = text(form, "last4", 4);
  if (!name) return fail("Give the account a name.");
  if (!Number.isFinite(opening)) return fail("Enter the opening balance in rupees.");
  if (!isDay(openingDate)) return fail("Choose the opening date.");
  if (last4 && !/^\d{4}$/.test(last4)) return fail("Only the last 4 digits, please.");
  if (!["BANK", "CASH", "UPI", "CARD"].includes(kind)) return fail("Choose a kind.");
  const id = text(form, "id", 40) ?? undefined;
  const row = await saveAccount(demo, { id, name, kind: kind as "BANK", division: division(form), last4, openingPaise: opening, openingDate, archived: form.get("archived") === "on" }, viewer.id);
  await recordAuditLog({ action: id ? "finance.account_updated" : "finance.account_added", entity: "finance_account", entityId: row.id, actorId: viewer.id, metadata: { demo } });
  done();
  return ok(id ? "Account saved." : "Account added.");
}

/** Pay a due, receive against one, or record money in/out on its own. */
export async function recordFinanceEntry(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, demo } = await financeViewer();
  const amount = paise(form, "amount");
  const date = text(form, "date", 10) ?? todayFor(demo);
  const key = text(form, "key", 80);
  const accountId = text(form, "accountId", 40);
  if (!key) return fail("Reload the page and try again.");
  if (!accountId) return fail("Choose the account the money moved through.");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Enter an amount above zero.");
  if (!isDay(date)) return fail("Choose a date.");
  try {
    const dir = form.get("direction") === "IN" ? "IN" : "OUT";
    const r = await recordEntry({
      accountId, date, amountPaise: amount, direction: dir, dueId: text(form, "dueId", 40), kind: text(form, "kind", 20) ?? (dir === "IN" ? "OTHER" : "OTHER"), division: division(form),
      counterparty: text(form, "counterparty", 120), method: text(form, "method", 40), reference: text(form, "reference", 120), note: text(form, "note", 500), idempotencyKey: key,
    }, viewer.id);
    if (r.created) await recordAuditLog({ action: "finance.entry_recorded", entity: "finance_entry", entityId: r.id, actorId: viewer.id, metadata: { demo, amount, dueId: text(form, "dueId", 40) } });
    done();
    return ok(r.created ? "Recorded." : "Already recorded. It wasn't posted twice.");
  } catch (e) {
    return fail(why(e));
  }
}

export async function moveBetweenAccounts(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, demo } = await financeViewer();
  const amount = paise(form, "amount");
  const date = text(form, "date", 10) ?? todayFor(demo);
  const key = text(form, "key", 80);
  if (!key || !isDay(date)) return fail("Reload the page and try again.");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Enter an amount above zero.");
  try {
    const id = await transfer({ fromId: text(form, "fromId", 40) ?? "", toId: text(form, "toId", 40) ?? "", date, amountPaise: amount, note: text(form, "note", 300), idempotencyKey: key }, viewer.id);
    await recordAuditLog({ action: "finance.transfer", entity: "finance_entry", entityId: id ?? undefined, actorId: viewer.id, metadata: { demo, amount } });
    done();
    return ok("Moved.");
  } catch (e) {
    return fail(why(e));
  }
}

export async function reverseFinanceEntry(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer } = await financeViewer();
  const id = text(form, "id", 40);
  const reason = text(form, "reason", 300);
  if (!id) return fail("Missing entry.");
  if (!reason) return fail("Say why it's being reversed.");
  try {
    const back = await reverseEntry(id, reason, viewer.id);
    await recordAuditLog({ action: "finance.entry_reversed", entity: "finance_entry", entityId: id, actorId: viewer.id, metadata: { reversal: back, reason } });
    done();
    return ok("Reversed.");
  } catch (e) {
    return fail(why(e));
  }
}

export async function addFinanceDue(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, demo } = await financeViewer();
  const title = text(form, "title", 160);
  const amount = paise(form, "amount");
  const dueDate = text(form, "dueDate", 10);
  const expected = text(form, "expectedDate", 10);
  const direction = form.get("direction") === "IN" ? "IN" : "OUT";
  if (!title) return fail("What is it for?");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Enter an amount above zero.");
  if (!isDay(dueDate)) return fail("Choose the due date.");
  const row = await addManualDue(demo, { direction, kind: text(form, "kind", 20) ?? "OTHER", title, counterparty: text(form, "counterparty", 120), division: division(form), dueDate, expectedDate: isDay(expected) ? expected : null, amountPaise: amount, refundable: form.get("refundable") === "on", note: text(form, "note", 500) }, viewer.id);
  await recordAuditLog({ action: "finance.due_added", entity: "finance_due", entityId: row.id, actorId: viewer.id, metadata: { demo, amount, direction } });
  done();
  return ok(direction === "IN" ? "Added to receivables." : "Added to payables.");
}

export async function editFinanceDue(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer } = await financeViewer();
  const id = text(form, "id", 40);
  if (!id) return fail("Missing due.");
  const expected = form.has("expectedDate") ? text(form, "expectedDate", 10) : undefined;
  const status = form.get("status") === "CANCELLED" ? "CANCELLED" : form.get("status") === "OPEN" ? "OPEN" : undefined;
  try {
    await updateDue(id, { ...(expected !== undefined ? { expectedDate: isDay(expected) ? expected : null } : {}), ...(status ? { status } : {}), ...(form.has("division") ? { division: division(form) } : {}) });
    await recordAuditLog({ action: "finance.due_updated", entity: "finance_due", entityId: id, actorId: viewer.id, metadata: { expected, status } });
    done();
    return ok(status === "CANCELLED" ? "Cancelled." : "Saved.");
  } catch (e) {
    return fail(why(e));
  }
}
