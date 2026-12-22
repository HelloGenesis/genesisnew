import "server-only";

import { randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/db";

import { todayIst } from "./catalog";
import { listRecurring } from "./expense-plans";
import { type CalcAccount, type CalcDue, type CalcEntry, type Division, addDays, canCredit, canPay, dayInMonth, paidAgainst, statusAfter } from "./finance-calc";
import { slipFigures, sumLines } from "./payroll";
import { getRun, listEmployees, listSlips, payrollSettings } from "./payroll-store";

/**
 * FINANCE STORE (Genesis, 21 Dec 2026): accounts, the cash ledger and dues.
 * Genesis's own books only (never an agency CRM's), so it always reads with
 * getPrisma(null). Dues are made from what the CRM already knows (salary
 * slips, invoices, approved vendor bills, renewals, recurring rent) by
 * `syncDues`, once per source, so running it again never doubles anything.
 */

const db = () => getPrisma(null);
const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
/** How far ahead renewals and recurring costs are laid out as dues. */
const HORIZON_DAYS = 45;

export type AccountRow = CalcAccount & { name: string; kind: string; last4: string | null; archived: boolean };
export type EntryRow = CalcEntry & { kind: string; counterparty: string | null; method: string | null; reference: string | null; note: string | null; reversalOfId: string | null; createdAt: string; createdById: string | null };
export type DueRow = CalcDue & { sourceType: string; sourceId: string; refundable: boolean; note: string | null; projectId: string | null };

export async function listAccounts(demo: boolean, withArchived = false): Promise<AccountRow[]> {
  const rows = await db().financeAccount.findMany({ where: { sandbox: demo, ...(withArchived ? {} : { archived: false }) }, orderBy: [{ archived: "asc" }, { createdAt: "asc" }] });
  return rows.map((a) => ({ id: a.id, name: a.name, kind: a.kind, last4: a.last4, archived: a.archived, division: a.division as Division, openingPaise: a.openingPaise, openingDate: day(a.openingDate) }));
}

export async function listEntries(demo: boolean, o: { from?: string; to?: string; dueId?: string } = {}): Promise<EntryRow[]> {
  const rows = await db().financeEntry.findMany({
    where: { sandbox: demo, ...(o.dueId ? { dueId: o.dueId } : {}), ...(o.from || o.to ? { date: { ...(o.from ? { gte: asDate(o.from) } : {}), ...(o.to ? { lte: asDate(o.to) } : {}) } } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  return rows.map((e) => ({
    id: e.id, accountId: e.accountId, date: day(e.date), direction: e.direction, amountPaise: e.amountPaise, dueId: e.dueId, division: e.division as Division, transferId: e.transferId,
    kind: e.kind, counterparty: e.counterparty, method: e.method, reference: e.reference, note: e.note, reversalOfId: e.reversalOfId, createdAt: e.createdAt.toISOString(), createdById: e.createdById,
  }));
}

/** The live credits on a due. */
function credited(d: { credits?: { amountPaise: number }[] }) {
  return (d.credits ?? []).reduce((n, c) => n + c.amountPaise, 0);
}

export async function listDues(demo: boolean, o: { ids?: string[] } = {}): Promise<DueRow[]> {
  const rows = await db().financeDue.findMany({ where: { sandbox: demo, ...(o.ids ? { id: { in: o.ids } } : {}) }, orderBy: { dueDate: "asc" }, include: { credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
  return rows.map((d) => ({
    id: d.id, direction: d.direction, kind: d.kind, title: d.title, counterparty: d.counterparty, division: d.division as Division, dueDate: day(d.dueDate), expectedDate: d.expectedDate ? day(d.expectedDate) : null,
    amountPaise: d.amountPaise, status: d.status, sourceType: d.sourceType, sourceId: d.sourceId, refundable: d.refundable, note: d.note, projectId: d.projectId, creditPaise: credited(d),
  }));
}

/* --- Making dues from the rest of the CRM ----------------------------------- */

type Draft = Omit<CalcDue, "id" | "status"> & { sourceType: string; sourceId: string; status?: CalcDue["status"]; refundable?: boolean; note?: string | null };

/** Everything the CRM says is owed or coming in, as dues (nothing saved). */
async function gather(today: string): Promise<Draft[]> {
  const prisma = db();
  const horizon = addDays(today, HORIZON_DAYS);
  const out: Draft[] = [];

  /* Clients: sent invoices, Genesis's own. */
  const invoices = await prisma.invoice.findMany({ where: { workspaceId: null, status: { in: ["SENT", "PAID", "CANCELLED"] } }, select: { id: true, number: true, billToName: true, status: true, issueDate: true, dueDate: true, paymentTermDays: true, totalPaise: true, paidAt: true } });
  for (const i of invoices) {
    if (i.totalPaise <= 0) continue;
    const due = i.dueDate ? day(i.dueDate) : addDays(day(i.issueDate), i.paymentTermDays || 15);
    /* A paid or cancelled invoice only matters if it was ever a due here. */
    out.push({ direction: "IN", kind: "CLIENT", title: `Invoice ${i.number}`, counterparty: i.billToName, division: "MEDIA", dueDate: due, amountPaise: i.totalPaise, sourceType: "invoice", sourceId: i.id, status: i.status === "PAID" ? "PAID" : i.status === "CANCELLED" ? "CANCELLED" : undefined });
  }

  /* Creators and talent agencies: verified bills (lib/crm/bookings), kept apart from vendors (Genesis, 21 Dec 2026). */
  const partnerBills = await prisma.partnerBill.findMany({ where: { status: { in: ["VERIFIED", "SCHEDULED", "PAID", "REJECTED"] } }, select: { id: true, number: true, amountPaise: true, taxPaise: true, status: true, dueDate: true, createdAt: true, creator: { select: { name: true } }, account: { select: { name: true } } } });
  for (const b of partnerBills) {
    out.push({ direction: "OUT", kind: "CREATOR", title: `Creator bill ${b.number}`, counterparty: b.account?.name ?? b.creator?.name ?? null, division: "MEDIA", dueDate: b.dueDate ? day(b.dueDate) : addDays(day(b.createdAt), 15), amountPaise: b.amountPaise + b.taxPaise, sourceType: "partner-bill", sourceId: b.id, status: b.status === "PAID" ? "PAID" : b.status === "REJECTED" ? "CANCELLED" : undefined });
  }

  /* Vendors and crew: approved bills. */
  const bills = await prisma.vendorInvoice.findMany({ where: { status: { in: ["APPROVED", "PAID", "REJECTED"] } }, select: { id: true, number: true, amountPaise: true, taxPaise: true, status: true, createdAt: true, vendor: { select: { name: true } } } });
  for (const b of bills) {
    out.push({ direction: "OUT", kind: "VENDOR", title: `Bill ${b.number}`, counterparty: b.vendor.name, division: "MEDIA", dueDate: addDays(day(b.createdAt), 15), amountPaise: b.amountPaise + b.taxPaise, sourceType: "vendor-invoice", sourceId: b.id, status: b.status === "PAID" ? "PAID" : b.status === "REJECTED" ? "CANCELLED" : undefined });
  }

  /* Partner commissions approved to pay. */
  const commissions = await prisma.commission.findMany({ where: { status: { in: ["APPROVED", "PAID", "VOID"] } }, select: { id: true, amountPaise: true, status: true, createdAt: true, partner: { select: { name: true } } } });
  for (const c of commissions) {
    out.push({ direction: "OUT", kind: "COMMISSION", title: "Partner commission", counterparty: c.partner.name, division: "MEDIA", dueDate: addDays(day(c.createdAt), 7), amountPaise: c.amountPaise, sourceType: "commission", sourceId: c.id, status: c.status === "PAID" ? "PAID" : c.status === "VOID" ? "CANCELLED" : undefined });
  }

  /* Software and other renewals, each date up to the horizon (overdue ones too). */
  const STEP = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 } as const;
  const subs = await prisma.companySubscription.findMany({ where: { active: true } });
  for (const s of subs) {
    let at = day(s.nextDueDate);
    const dayOfMonth = Number(at.slice(8, 10));
    for (let n = 0; at <= horizon && n < 24; n++) {
      out.push({ direction: "OUT", kind: "SOFTWARE", title: s.name, counterparty: s.vendor, division: "MEDIA", dueDate: at, amountPaise: s.amountPaise, sourceType: "subscription", sourceId: `${s.id}:${at}` });
      const [y, m] = at.split("-").map(Number) as [number, number];
      const next = new Date(Date.UTC(y, m - 1 + STEP[s.cycle], 1)).toISOString().slice(0, 7);
      at = dayInMonth(next, dayOfMonth);
    }
  }

  /* Recurring costs (rent, internet…): this month and next, unless already added as an expense. */
  const month = today.slice(0, 7);
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);
  for (const r of await listRecurring()) {
    if (!r.active) continue;
    for (const m of [month, nextMonth]) {
      const at = dayInMonth(m, r.day);
      if (at > horizon) continue;
      out.push({ direction: "OUT", kind: r.category === "RENT" ? "RENT" : r.category === "SOFTWARE" ? "SOFTWARE" : "OTHER", title: r.description, counterparty: r.payee ?? null, division: "MEDIA", dueDate: at, amountPaise: r.amount + (r.gst ?? 0), sourceType: "recurring", sourceId: `${r.id}:${m}`, status: r.added?.[m] ? "PAID" : undefined, note: r.added?.[m] ? "Added as an expense" : null });
    }
  }

  /* Salaries: each slip's net pay, due on payday the month after; an estimate for months with no slips yet. */
  const settings = await payrollSettings();
  const payday = settings.payday ?? 7;
  const paydayFor = (m: string) => dayInMonth(addDays(`${m}-28`, 7).slice(0, 7), payday);
  const [slips, people] = await Promise.all([listSlips(), listEmployees()]);
  const recentFrom = addDays(today, -75).slice(0, 7);
  const months = [...new Set(slips.map((s) => s.month))].filter((m) => m >= recentFrom);
  for (const m of months) {
    const run = await getRun(m);
    for (const s of slips.filter((x) => x.month === m)) {
      const f = slipFigures(s);
      if (f.net <= 0) continue;
      out.push({ direction: "OUT", kind: "SALARY", title: `Salary · ${m}`, counterparty: s.person.name, division: "MEDIA", dueDate: paydayFor(m), amountPaise: f.net, sourceType: "slip", sourceId: `${m}:${s.employeeId}`, note: run.status === "draft" ? "Payroll still a draft" : null });
    }
  }
  const active = people.filter((p) => p.active);
  const estimate = active.reduce((n, p) => n + sumLines(p.earnings), 0);
  for (const m of [month, nextMonth]) {
    const hasSlips = slips.some((s) => s.month === m);
    if (paydayFor(m) > horizon) continue;
    out.push({ direction: "OUT", kind: "SALARY", title: `Salaries · ${m} (estimate)`, counterparty: `${active.length} people`, division: "MEDIA", dueDate: paydayFor(m), amountPaise: Math.max(estimate, 1), sourceType: "payroll-estimate", sourceId: m, status: hasSlips || !estimate ? "CANCELLED" : undefined, note: "Gross from salary structures until the month's slips are made" });
  }
  return out;
}

/**
 * Brings dues in line with the CRM: new ones made, amounts and dates kept in
 * step, statuses from payments (or the source, when it says paid or
 * cancelled). Manual dues are left alone. Safe to run any time.
 */
export async function syncDues(today = todayIst()) {
  const prisma = db();
  const drafts = await gather(today);
  const existing = await prisma.financeDue.findMany({ where: { sandbox: false, sourceType: { not: "manual" } }, include: { entries: { select: { direction: true, amountPaise: true } }, credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
  const byKey = new Map(existing.map((d) => [`${d.sourceType}|${d.sourceId}`, d]));
  let made = 0;
  for (const d of drafts) {
    const have = byKey.get(`${d.sourceType}|${d.sourceId}`);
    if (!have) {
      /* Don't open a due for something already settled or cancelled before we ever knew it. */
      if (d.status === "PAID" || d.status === "CANCELLED") continue;
      await prisma.financeDue.create({ data: { direction: d.direction, kind: d.kind, title: d.title, counterparty: d.counterparty ?? null, division: d.division, dueDate: asDate(d.dueDate), amountPaise: d.amountPaise, sourceType: d.sourceType, sourceId: d.sourceId, note: d.note ?? null, refundable: Boolean(d.refundable) } }).catch(() => null);
      made++;
      continue;
    }
    const paid = have.entries.reduce((n, e) => n + (e.direction === have.direction ? e.amountPaise : -e.amountPaise), 0);
    const status = have.status === "CANCELLED" && !d.status ? "CANCELLED" : d.status === "CANCELLED" ? "CANCELLED" : d.status === "PAID" ? "PAID" : statusAfter(d.amountPaise, paid, "OPEN", credited(have));
    if (have.amountPaise !== d.amountPaise || day(have.dueDate) !== d.dueDate || have.status !== status || have.title !== d.title || (have.note ?? null) !== (d.note ?? null)) {
      await prisma.financeDue.update({ where: { id: have.id }, data: { amountPaise: d.amountPaise, dueDate: asDate(d.dueDate), status, title: d.title, counterparty: d.counterparty ?? null, note: d.note ?? null } });
    }
  }
  return { made };
}

/* --- Accounts, payments, transfers and reversals ---------------------------- */

export async function saveAccount(demo: boolean, input: { id?: string; name: string; kind: "BANK" | "CASH" | "UPI" | "CARD"; division: Division; last4?: string | null; openingPaise: number; openingDate: string; archived?: boolean }, actorId: string) {
  const data = { name: input.name, kind: input.kind, division: input.division, last4: input.last4 ?? null, openingPaise: input.openingPaise, openingDate: asDate(input.openingDate), archived: Boolean(input.archived) };
  return input.id ? db().financeAccount.update({ where: { id: input.id }, data }) : db().financeAccount.create({ data: { ...data, sandbox: demo, createdById: actorId } });
}

export class FinanceError extends Error {}
const isUnique = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/**
 * Pays (or receives) against a due, or records money in/out with no due.
 * In one transaction: the due is locked, an overpayment is refused, the
 * entry is written with the form's one-time key (so a refresh or a double
 * click returns the first entry instead of a second), and the due's status
 * follows. Returns the entry id and whether it was new.
 */
export async function recordEntry(input: {
  accountId: string; date: string; amountPaise: number; direction?: "IN" | "OUT"; dueId?: string | null; kind?: string; division?: Division;
  counterparty?: string | null; method?: string | null; reference?: string | null; note?: string | null; idempotencyKey: string;
}, actorId: string): Promise<{ id: string; created: boolean }> {
  const prisma = db();
  const known = await prisma.financeEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
  if (known) return { id: known.id, created: false };
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw new FinanceError("Enter an amount above zero.");
  const account = await prisma.financeAccount.findUnique({ where: { id: input.accountId } });
  if (!account || account.archived) throw new FinanceError("Choose an account.");
  if (input.date > todayFor(account.sandbox)) throw new FinanceError("A payment can't be dated in the future. Add it as a due instead.");
  if (input.date < day(account.openingDate)) throw new FinanceError(`That's before this account's opening date (${day(account.openingDate)}).`);
  try {
    return await prisma.$transaction(async (tx) => {
      let direction = input.direction ?? "OUT";
      let kind = input.kind ?? "OTHER";
      let division = input.division ?? (account.division as Division);
      let counterparty = input.counterparty ?? null;
      if (input.dueId) {
        await tx.$queryRaw`SELECT id FROM crm_finance_dues WHERE id = ${input.dueId} FOR UPDATE`;
        const due = await tx.financeDue.findUnique({ where: { id: input.dueId }, include: { entries: { select: { direction: true, amountPaise: true } }, credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
        if (!due) throw new FinanceError("That due no longer exists.");
        /* The same payment sent twice at once: the second waits on the lock, then finds the first (Genesis, 21 Dec 2026). */
        const twin = await tx.financeEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
        if (twin) return { id: twin.id, created: false };
        if (due.sandbox !== account.sandbox) throw new FinanceError("That account and that due are in different books.");
        const paid = due.entries.reduce((n, e) => n + (e.direction === due.direction ? e.amountPaise : -e.amountPaise), 0);
        const problem = canPay({ ...due, creditPaise: credited(due) }, paid, input.amountPaise);
        if (problem) throw new FinanceError(problem);
        direction = due.direction;
        kind = due.kind;
        division = due.division as Division;
        counterparty = counterparty ?? due.counterparty;
        const after = statusAfter(due.amountPaise, paid + input.amountPaise, due.status, credited(due));
        await tx.financeDue.update({ where: { id: due.id }, data: { status: after } });
        /* A creator bill paid in full: the bill and its bookings show paid. Cost doesn't change; only the payable goes (Genesis, 21 Dec 2026). */
        if (due.sourceType === "partner-bill" && after === "PAID") {
          await tx.partnerBill.update({ where: { id: due.sourceId }, data: { status: "PAID" } });
          const ids = (await tx.billAllocation.findMany({ where: { billId: due.sourceId }, select: { assignmentId: true } })).map((x) => x.assignmentId);
          await tx.creatorAssignment.updateMany({ where: { id: { in: ids } }, data: { settlement: "PAID" } });
        }
      }
      const entry = await tx.financeEntry.create({
        data: { accountId: account.id, date: asDate(input.date), direction, amountPaise: input.amountPaise, division, kind, counterparty, method: input.method ?? null, reference: input.reference ?? null, note: input.note ?? null, dueId: input.dueId ?? null, idempotencyKey: input.idempotencyKey, sandbox: account.sandbox, createdById: actorId },
      });
      return { id: entry.id, created: true };
    });
  } catch (e) {
    if (isUnique(e)) {
      const again = await prisma.financeEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (again) return { id: again.id, created: false };
    }
    throw e;
  }
}

/** Money moved between two of our accounts: an OUT and an IN sharing one transfer id. */
export async function transfer(input: { fromId: string; toId: string; date: string; amountPaise: number; note?: string | null; idempotencyKey: string }, actorId: string) {
  if (input.fromId === input.toId) throw new FinanceError("Choose two different accounts.");
  const prisma = db();
  const known = await prisma.financeEntry.findUnique({ where: { idempotencyKey: `${input.idempotencyKey}:out` } });
  if (known) return known.transferId;
  const [from, to] = await Promise.all([prisma.financeAccount.findUnique({ where: { id: input.fromId } }), prisma.financeAccount.findUnique({ where: { id: input.toId } })]);
  if (!from || !to) throw new FinanceError("Choose both accounts.");
  if (from.sandbox !== to.sandbox) throw new FinanceError("Those accounts are in different books.");
  if (!(input.amountPaise > 0)) throw new FinanceError("Enter an amount above zero.");
  const transferId = randomUUID();
  const common = { date: asDate(input.date), amountPaise: input.amountPaise, kind: "TRANSFER", note: input.note ?? null, transferId, sandbox: from.sandbox, createdById: actorId };
  await prisma.$transaction([
    prisma.financeEntry.create({ data: { ...common, accountId: from.id, direction: "OUT", division: from.division, counterparty: to.name, idempotencyKey: `${input.idempotencyKey}:out` } }),
    prisma.financeEntry.create({ data: { ...common, accountId: to.id, direction: "IN", division: to.division, counterparty: from.name, idempotencyKey: `${input.idempotencyKey}:in` } }),
  ]);
  return transferId;
}

/** Undoes an entry with an opposite one (the original stays, for the record); its due reopens by that much. Once only. */
export async function reverseEntry(entryId: string, reason: string, actorId: string) {
  const prisma = db();
  return prisma.$transaction(async (tx) => {
    const e = await tx.financeEntry.findUnique({ where: { id: entryId } });
    if (!e) throw new FinanceError("That entry no longer exists.");
    if (e.reversalOfId) throw new FinanceError("That's already a reversal.");
    if (await tx.financeEntry.findUnique({ where: { reversalOfId: e.id } })) throw new FinanceError("Already reversed.");
    const back = await tx.financeEntry.create({
      data: { accountId: e.accountId, date: asDate(todayFor(e.sandbox)), sandbox: e.sandbox, direction: e.direction === "IN" ? "OUT" : "IN", amountPaise: e.amountPaise, division: e.division, kind: e.kind, counterparty: e.counterparty, reference: e.reference, note: `Reversal: ${reason}`, dueId: e.dueId, transferId: null, reversalOfId: e.id, idempotencyKey: `reverse:${e.id}`, createdById: actorId },
    });
    if (e.dueId) {
      const due = await tx.financeDue.findUnique({ where: { id: e.dueId }, include: { entries: { select: { direction: true, amountPaise: true } }, credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
      if (due) {
        const paid = due.entries.reduce((n, x) => n + (x.direction === due.direction ? x.amountPaise : -x.amountPaise), 0);
        await tx.financeDue.update({ where: { id: due.id }, data: { status: statusAfter(due.amountPaise, paid, due.status === "PAID" ? "OPEN" : due.status, credited(due)) } });
      }
    }
    return back.id;
  });
}

/**
 * A credit note or write-off against a due (Genesis, 21 Dec 2026): what's
 * owed goes down by that much; cash doesn't move. Locked like a payment so two
 * at once can't take it below zero; one per form render.
 */
export async function addCredit(dueId: string, input: { amountPaise: number; reason: string; reference?: string | null; date: string; idempotencyKey: string }, actorId: string) {
  const known = await db().financeCredit.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
  if (known) return known.id;
  try {
    return await db().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM crm_finance_dues WHERE id = ${dueId} FOR UPDATE`;
      const due = await tx.financeDue.findUnique({ where: { id: dueId }, include: { entries: { select: { direction: true, amountPaise: true } }, credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
      if (!due) throw new FinanceError("That due no longer exists.");
      const paid = due.entries.reduce((n, e) => n + (e.direction === due.direction ? e.amountPaise : -e.amountPaise), 0);
      const problem = canCredit({ ...due, creditPaise: credited(due) }, paid, input.amountPaise);
      if (problem) throw new FinanceError(problem);
      const credit = await tx.financeCredit.create({ data: { dueId, amountPaise: input.amountPaise, reason: input.reason, reference: input.reference ?? null, date: asDate(input.date), idempotencyKey: input.idempotencyKey, sandbox: due.sandbox, createdById: actorId } });
      await tx.financeDue.update({ where: { id: dueId }, data: { status: statusAfter(due.amountPaise, paid, due.status, credited(due) + input.amountPaise) } });
      return credit.id;
    });
  } catch (e) {
    /* The same form sent twice at once: the other request saved it. */
    if (isUnique(e)) {
      const again = await db().financeCredit.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (again) return again.id;
    }
    throw e;
  }
}

/** Takes a credit back (kept, marked reversed); the due reopens by that much. */
export async function reverseCredit(creditId: string) {
  return db().$transaction(async (tx) => {
    const c = await tx.financeCredit.findUnique({ where: { id: creditId } });
    if (!c) throw new FinanceError("That credit no longer exists.");
    if (c.reversedAt) throw new FinanceError("Already reversed.");
    await tx.financeCredit.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
    const due = await tx.financeDue.findUniqueOrThrow({ where: { id: c.dueId }, include: { entries: { select: { direction: true, amountPaise: true } }, credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
    const paid = due.entries.reduce((n, e) => n + (e.direction === due.direction ? e.amountPaise : -e.amountPaise), 0);
    await tx.financeDue.update({ where: { id: due.id }, data: { status: statusAfter(due.amountPaise, paid, due.status === "PAID" ? "OPEN" : due.status, credited(due)) } });
  });
}

/** A due added by hand: a deposit, a one-off bill, a client's promised payment. */
export async function addManualDue(demo: boolean, input: { direction: "IN" | "OUT"; kind: string; title: string; counterparty?: string | null; division: Division; dueDate: string; expectedDate?: string | null; amountPaise: number; refundable?: boolean; note?: string | null }, actorId: string) {
  return db().financeDue.create({
    data: { ...input, counterparty: input.counterparty ?? null, dueDate: asDate(input.dueDate), expectedDate: input.expectedDate ? asDate(input.expectedDate) : null, refundable: Boolean(input.refundable), note: input.note ?? null, sourceType: "manual", sourceId: randomUUID(), sandbox: demo, createdById: actorId },
  });
}

export async function updateDue(id: string, data: { expectedDate?: string | null; dueDate?: string; status?: "CANCELLED" | "OPEN"; division?: Division; note?: string | null }) {
  const prisma = db();
  const due = await prisma.financeDue.findUnique({ where: { id }, include: { entries: { select: { direction: true, amountPaise: true } }, credits: { where: { reversedAt: null }, select: { amountPaise: true } } } });
  if (!due) throw new FinanceError("That due no longer exists.");
  const paid = due.entries.reduce((n, e) => n + (e.direction === due.direction ? e.amountPaise : -e.amountPaise), 0);
  if (data.status === "CANCELLED" && paid > 0) throw new FinanceError("Part of this is paid. Reverse the payments first.");
  return prisma.financeDue.update({
    where: { id },
    data: {
      ...(data.expectedDate !== undefined ? { expectedDate: data.expectedDate ? asDate(data.expectedDate) : null } : {}),
      ...(data.dueDate ? { dueDate: asDate(data.dueDate) } : {}),
      ...(data.division ? { division: data.division } : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
      ...(data.status === "CANCELLED" ? { status: "CANCELLED" } : data.status === "OPEN" ? { status: statusAfter(due.amountPaise, paid, "OPEN", credited(due)) } : {}),
    },
  });
}

/** Everything the dashboard needs, in one go (the real book's dues synced first). */
export async function financeSnapshot(demo: boolean) {
  const today = todayFor(demo);
  if (!demo) await syncDues(today);
  else await seedDemo(false);
  const [accounts, entries, dues] = await Promise.all([listAccounts(demo), listEntries(demo), listDues(demo)]);
  return { today, accounts, entries, dues, paid: paidAgainst(dues, entries) };
}

/* --- The demo book ---------------------------------------------------------- */

/** The demo book's frozen day (the brief's acceptance cases). */
export const DEMO_TODAY = "2026-12-21";
export const todayFor = (demo: boolean) => (demo ? DEMO_TODAY : todayIst());

/**
 * Fills the demo book with the brief's fictional case: ₹2,00,000 in the bank,
 * ₹2,05,000 due within a week, an ₹80,000 invoice expected. `reset` wipes it
 * first. Only ever touches sandbox rows.
 */
export async function seedDemo(reset: boolean) {
  const prisma = db();
  if (reset) {
    await prisma.$transaction([
      prisma.financeEntry.deleteMany({ where: { sandbox: true } }),
      prisma.financeDue.deleteMany({ where: { sandbox: true } }),
      prisma.financeAccount.deleteMany({ where: { sandbox: true } }),
    ]);
  } else if (await prisma.financeAccount.count({ where: { sandbox: true } })) return;
  const T = DEMO_TODAY;
  await prisma.financeAccount.create({ data: { name: "Demo current account", kind: "BANK", division: "MEDIA", last4: "0000", openingPaise: 200_000_00, openingDate: asDate("2026-12-01"), sandbox: true } });
  await prisma.financeAccount.create({ data: { name: "Demo petty cash", kind: "CASH", division: "SHARED", openingPaise: 0, openingDate: asDate("2026-12-01"), sandbox: true } });
  const dues: { direction: "IN" | "OUT"; kind: string; title: string; counterparty: string; division: Division; dueDate: string; expectedDate?: string; amountPaise: number; refundable?: boolean }[] = [
    { direction: "OUT", kind: "SALARY", title: "Salary · 2026-11", counterparty: "Asha Demo (fictional)", division: "MEDIA", dueDate: addDays(T, 3), amountPaise: 60_000_00 },
    { direction: "OUT", kind: "SALARY", title: "Salary · 2026-11", counterparty: "Ravi Demo (fictional)", division: "MEDIA", dueDate: addDays(T, 3), amountPaise: 60_000_00 },
    { direction: "OUT", kind: "RENT", title: "Office rent · December", counterparty: "Demo landlord", division: "COWORKING", dueDate: addDays(T, 5), amountPaise: 35_000_00 },
    { direction: "OUT", kind: "CREATOR", title: "Creator fee · winter campaign", counterparty: "Demo creator", division: "MEDIA", dueDate: addDays(T, 6), amountPaise: 40_000_00 },
    { direction: "OUT", kind: "SOFTWARE", title: "Design software renewal", counterparty: "Demo software", division: "SHARED", dueDate: addDays(T, 7), amountPaise: 10_000_00 },
    { direction: "IN", kind: "CLIENT", title: "Invoice DEMO/0001", counterparty: "Demo Brand Pvt Ltd", division: "MEDIA", dueDate: addDays(T, 10), expectedDate: addDays(T, 7), amountPaise: 80_000_00 },
    { direction: "OUT", kind: "DEPOSIT", title: "Security deposit · new studio", counterparty: "Demo landlord", division: "ESTATE", dueDate: addDays(T, 40), amountPaise: 1_00_000_00, refundable: true },
    { direction: "IN", kind: "CLIENT", title: "Party booking balance", counterparty: "Demo family (fictional)", division: "BOUNCE_TOWN", dueDate: addDays(T, -9), amountPaise: 12_500_00 },
  ];
  for (const [i, d] of dues.entries()) {
    await prisma.financeDue.create({ data: { ...d, dueDate: asDate(d.dueDate), expectedDate: d.expectedDate ? asDate(d.expectedDate) : null, refundable: Boolean(d.refundable), sourceType: "demo", sourceId: `demo-${i}-${randomUUID()}`, sandbox: true } });
  }
}

export { addDays };
