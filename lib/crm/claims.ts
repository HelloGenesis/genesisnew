import "server-only";

import { getPrisma } from "@/lib/db";

import type { Division } from "./finance-calc";
import { type Claim, getClaim, listClaims, listEmployees, saveClaim } from "./payroll-store";

/**
 * EXPENSE CLAIMS (Genesis, 21 Dec 2026, the Odoo way): filed by the person,
 * reviewed by someone else, then paid once, either with their salary or
 * directly. A company-paid expense is booked as an expense and never paid
 * back. Every step is kept on the claim's log.
 */

export const CLAIM_CATEGORIES = [["TRAVEL", "Travel"], ["MEALS", "Meals & client meetings"], ["SOFTWARE", "Software"], ["EQUIPMENT", "Equipment"], ["PRODUCTION", "Production"], ["MARKETING", "Marketing"], ["OTHER", "Other"]] as const;
const EXPENSE_CATEGORY: Record<string, string> = { TRAVEL: "TRAVEL", SOFTWARE: "SOFTWARE", EQUIPMENT: "EQUIPMENT", PRODUCTION: "PRODUCTION", MARKETING: "MARKETING" };

export const STAGES = [["draft", "Draft"], ["pending", "Submitted"], ["approved", "Approved"], ["posted", "Awaiting payment"], ["paid", "Paid"]] as const;
export const statusLabel = (c: Claim) =>
  c.status === "pending" ? "Submitted" : c.status === "changes" ? "Changes asked" : c.status === "posted" ? "Awaiting payment" : c.status === "approved" ? (c.paidBy === "company" ? "Approved" : c.via === "direct" ? "Approved" : "On next payroll") : c.status === "paid" ? (c.paidBy === "company" ? "Booked · paid by company" : c.month ? `Paid with ${c.month} salary` : "Paid") : c.status[0]!.toUpperCase() + c.status.slice(1);

export class ClaimError extends Error {}

const now = () => new Date().toISOString();
const step = (c: Claim, by: { id: string; name?: string | null }, action: string, text?: string): Claim => ({ ...c, log: [...(c.log ?? []), { at: now(), by: by.id, byName: by.name ?? undefined, action, ...(text ? { text } : {}) }] });

/** The People record that is this CRM user (matched by email). */
export async function employeeFor(email: string | null | undefined) {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  return (await listEmployees()).find((p) => p.email?.trim().toLowerCase() === e) ?? null;
}

/** Same person, same amount, within 3 days: worth a second look. */
export function duplicatesOf(c: Claim, all: Claim[]) {
  const t = Date.parse(c.date);
  return all.filter((o) => o.id !== c.id && o.employeeId === c.employeeId && o.amount === c.amount && o.status !== "rejected" && Math.abs(Date.parse(o.date) - t) <= 3 * 864e5);
}

/**
 * Approve, send back or reject. Never your own claim. Approving:
 * company-paid → booked as an expense, done; employee-paid via payroll →
 * waits for the next slip; direct → a due to pay (awaiting payment).
 */
export async function review(id: string, decision: "approve" | "changes" | "reject", reason: string | null, by: { id: string; name?: string | null; email?: string | null }) {
  const c = await getClaim(id);
  if (!c) throw new ClaimError("That claim is gone.");
  if (c.byUserId === by.id) throw new ClaimError("You can't review your own claim. Someone else in finance has to.");
  if (c.status !== "pending") throw new ClaimError(c.status === "changes" ? "It's back with the person for changes." : "Only a submitted claim can be reviewed.");
  if (decision !== "approve" && !reason) throw new ClaimError("Say what needs changing, or why it's rejected.");
  if (decision === "changes") return saveClaim({ ...step(c, by, "changes", reason!), status: "changes" });
  if (decision === "reject") return saveClaim({ ...step(c, by, "rejected", reason!), status: "rejected", decidedBy: by.email ?? by.id });
  const approved = step(c, by, "approved", reason ?? undefined);
  if (c.paidBy === "company") {
    const employee = (await listEmployees()).find((p) => p.id === c.employeeId);
    const row = await getPrisma(null).expense.create({
      data: { date: new Date(`${c.date}T00:00:00Z`), category: (EXPENSE_CATEGORY[c.category ?? ""] ?? "OTHER") as "OTHER", description: c.what, payee: null, amountPaise: c.amount, gstPaise: 0, paidVia: "Company", reference: `Claim ${c.id}`, notes: `Filed by ${employee?.name ?? "staff"}${c.client ? ` · client ${c.client}` : ""}${c.billable ? " · billable" : ""}`, projectId: c.projectId ?? null, createdById: by.id },
    });
    return saveClaim({ ...step(approved, by, "posted", "Booked as a company expense; nothing to reimburse"), status: "paid", expenseId: row.id, decidedBy: by.email ?? by.id });
  }
  if (c.via === "direct") {
    const employee = (await listEmployees()).find((p) => p.id === c.employeeId);
    const due = await getPrisma(null).financeDue.upsert({
      where: { sourceType_sourceId: { sourceType: "claim", sourceId: c.id } },
      create: { direction: "OUT", kind: "CLAIM", title: `Reimbursement · ${c.what}`, counterparty: employee?.name ?? "Employee", division: ((c.division as Division) ?? "MEDIA"), dueDate: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`), amountPaise: c.amount, sourceType: "claim", sourceId: c.id, createdById: by.id },
      update: {},
    });
    return saveClaim({ ...step(approved, by, "posted", "Awaiting payment"), status: "posted", dueId: due.id, decidedBy: by.email ?? by.id });
  }
  return saveClaim({ ...approved, status: "approved", decidedBy: by.email ?? by.id });
}

/** Direct reimbursements whose due is paid off are marked paid (and back, if a payment is reversed). */
export async function settleDirectClaims() {
  const claims = (await listClaims({ status: ["posted", "paid"] })).filter((c) => c.dueId && c.via === "direct" && c.paidBy !== "company");
  if (!claims.length) return;
  const dues = await getPrisma(null).financeDue.findMany({ where: { id: { in: claims.map((c) => c.dueId!) } }, select: { id: true, status: true } });
  const st = new Map(dues.map((d) => [d.id, d.status]));
  for (const c of claims) {
    const paid = st.get(c.dueId!) === "PAID";
    if (paid && c.status !== "paid") await saveClaim({ ...c, status: "paid", log: [...(c.log ?? []), { at: now(), by: "system", action: "paid", text: "Reimbursed directly" }] });
    if (!paid && c.status === "paid") await saveClaim({ ...c, status: "posted", log: [...(c.log ?? []), { at: now(), by: "system", action: "reopened", text: "A payment was reversed" }] });
  }
}

export { step as claimStep };
