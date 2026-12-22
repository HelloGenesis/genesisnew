import "server-only";

import { getPrisma } from "@/lib/db";

import { ENGAGEMENTS, type Obligation, type PlanRow, allocationProblems, canMove, confirmBlockers, costSplit, importKey, isEngagement, planDrafts, presetFlags } from "./creator-rules";
import { istDay } from "./schedule";

/** Creator bookings, their deliverables and bills (lib/crm/creator-rules has the rules). Nothing here contacts anyone or pays. */

export class BookingError extends Error {}
const db = () => getPrisma(null);
const isUnique = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/** The plan's lines as rows, for the review screen and the drafts. */
export async function planRows(quoteId: string) {
  const q = await db().quote.findUniqueOrThrow({ where: { id: quoteId }, select: { id: true, revisionOfId: true, revision: true, status: true, kind: true, creators: { orderBy: { position: "asc" } } } });
  const rows: (PlanRow & { handle: string; platform: string })[] = q.creators.map((c) => ({ lineId: c.id, creatorId: c.creatorId, name: c.name, handle: c.handle, platform: c.platform, feePaise: c.feePaise ?? c.reelCostPaise ?? null, pricePaise: c.reelPricePaise ?? null, deliverables: c.deliverables }));
  return { quote: q, rootId: q.revisionOfId ?? q.id, rows };
}

/**
 * Draft bookings from an approved plan's selected lines (Genesis, 21 Dec 2026):
 * keyed by project + plan line, so a replay creates only what's missing.
 * Each row stands alone — one failure never stops the rest. Nothing is sent.
 */
export async function draftsFromPlan(projectId: string, quoteId: string, lineIds: string[], actorId: string, engagement = "INFLUENCER") {
  const { quote, rootId, rows } = await planRows(quoteId);
  if (!["ACCEPTED", "PAID"].includes(quote.status)) throw new BookingError("Only an accepted plan can be booked from. Shortlists stay shortlists.");
  const chosen = rows.filter((r) => lineIds.includes(r.lineId));
  const existing = new Set((await db().creatorAssignment.findMany({ where: { projectId, importKey: { in: chosen.map((r) => importKey(rootId, r.lineId)) } }, select: { importKey: true } })).map((x) => x.importKey!));
  const plan = planDrafts(chosen, existing, rootId);
  const errors = [...plan.errors];
  let created = 0;
  const flags = presetFlags(engagement);
  for (const r of plan.create) {
    try {
      await db().$transaction(async (tx) => {
        const a = await tx.creatorAssignment.create({ data: { projectId, creatorId: r.creatorId!, engagement, feePaise: r.feePaise, clientPricePaise: r.pricePaise, importKey: importKey(rootId, r.lineId), sourceQuoteId: quote.id, sourceRevision: quote.revision, terms: r.deliverables, createdById: actorId } });
        await tx.creatorDeliverable.create({ data: { assignmentId: a.id, title: r.deliverables || "Content", ...flags } });
      });
      created++;
    } catch (e) {
      if (isUnique(e)) plan.skipped.push(r.lineId);
      else errors.push({ lineId: r.lineId, ok: false, why: `${r.name}: ${e instanceof Error ? e.message.slice(0, 120) : "couldn't save"}` });
    }
  }
  if (created) await db().activity.create({ data: { projectId, kind: "SYSTEM", actorId, body: `${created} draft creator booking${created > 1 ? "s" : ""} from the plan (R${quote.revision}). Nobody has been contacted; nothing is committed until each is confirmed.` } });
  return { created, skipped: plan.skipped.length, errors };
}

/** A creator booked straight onto a project (no plan). */
export async function bookDirect(projectId: string, creatorId: string, engagement: string, actorId: string, extra: { feePaise?: number | null; clientPricePaise?: number | null; payeeAccountId?: string | null; brandAccountId?: string | null } = {}) {
  if (!isEngagement(engagement)) throw new BookingError("Choose the kind of engagement.");
  return db().$transaction(async (tx) => {
    const a = await tx.creatorAssignment.create({ data: { projectId, creatorId, engagement, feePaise: extra.feePaise ?? null, clientPricePaise: extra.clientPricePaise ?? null, payeeAccountId: extra.payeeAccountId ?? null, brandAccountId: extra.brandAccountId ?? null, createdById: actorId } });
    await tx.creatorDeliverable.create({ data: { assignmentId: a.id, title: ENGAGEMENTS[engagement].label, ...presetFlags(engagement) } });
    await tx.activity.create({ data: { projectId, kind: "SYSTEM", actorId, body: `Creator booking drafted directly (${engagement.toLowerCase()}).` } });
    return a;
  });
}

/** Moves a booking on; confirmation is checked against its terms. Row-locked so two people can't both move it. */
export async function moveBooking(id: string, to: string, actorId: string, note?: string | null) {
  return db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM crm_creator_assignments WHERE id = ${id} FOR UPDATE`;
    const a = await tx.creatorAssignment.findUnique({ where: { id }, include: { creator: { select: { name: true } } } });
    if (!a) throw new BookingError("That booking no longer exists.");
    if (!canMove(a.booking, to)) throw new BookingError(`Can't go from ${a.booking.toLowerCase()} to ${to.toLowerCase()}.`);
    if (to === "CONFIRMED") {
      const blockers = confirmBlockers({ ...a, consentExpiry: a.consentExpiry?.toISOString().slice(0, 10) ?? null }, istDay(new Date()));
      if (blockers.length) throw new BookingError(blockers.join(" "));
    }
    const settlement = to === "CONFIRMED" ? (isEngagement(a.engagement) && a.engagement === "BARTER" ? "NON_CASH" : "UNBILLED") : a.settlement;
    await tx.creatorAssignment.update({ where: { id }, data: { booking: to, settlement, ...(to === "CANCELLED" || to === "DECLINED" ? { endReason: note ?? null } : {}) } });
    await tx.activity.create({ data: { projectId: a.projectId, kind: "SYSTEM", actorId, body: `${a.creator.name}: booking ${a.booking.toLowerCase()} → ${to.toLowerCase()}${note ? ` (${note})` : ""}.` } });
  });
}

/**
 * Replace a creator: the old booking keeps its history, files and any earned
 * fee or cancellation charge; the rest is released; a new draft takes the
 * remaining scope. Consent and rights never carry over — fresh acceptance.
 */
export async function replaceBooking(id: string, input: { reason: string; earnedPaise: number; creatorId: string }, actorId: string) {
  if (!input.reason) throw new BookingError("Say why they're being replaced.");
  return db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM crm_creator_assignments WHERE id = ${id} FOR UPDATE`;
    const a = await tx.creatorAssignment.findUnique({ where: { id }, include: { deliverables: true, creator: { select: { name: true } } } });
    if (!a) throw new BookingError("That booking no longer exists.");
    if (!canMove(a.booking, "REPLACED")) throw new BookingError("Only a confirmed, declined or cancelled booking can be replaced.");
    if (input.earnedPaise < 0 || input.earnedPaise > (a.feePaise ?? 0)) throw new BookingError("The earned fee can't be more than the fee.");
    await tx.creatorAssignment.update({ where: { id }, data: { booking: "REPLACED", endReason: input.reason, earnedPaise: input.earnedPaise } });
    const open = a.deliverables.filter((d) => d.status !== "DONE" && d.status !== "APPROVED");
    const next = await tx.creatorAssignment.create({
      data: { projectId: a.projectId, creatorId: input.creatorId, engagement: a.engagement, feePaise: null, clientPricePaise: a.clientPricePaise, brandAccountId: a.brandAccountId, terms: a.terms, replacesId: a.id, sourceQuoteId: a.sourceQuoteId, sourceRevision: a.sourceRevision, createdById: actorId },
    });
    for (const d of open) await tx.creatorDeliverable.create({ data: { assignmentId: next.id, title: d.title, format: d.format, quantity: d.quantity, platform: d.platform, location: d.location, brandAccountId: d.brandAccountId, dueDate: d.dueDate, needsPost: d.needsPost, needsTag: d.needsTag, needsLiveLink: d.needsLiveLink, needsAttendance: d.needsAttendance } });
    await tx.activity.create({ data: { projectId: a.projectId, kind: "SYSTEM", actorId, body: `${a.creator.name} replaced: ${input.reason}. Kept ₹${(input.earnedPaise / 100).toLocaleString("en-IN")} earned; ${open.length} open deliverable${open.length === 1 ? "" : "s"} moved to a new draft booking.` } });
    return next.id;
  });
}

/* --- Bills --------------------------------------------------------------------- */

async function obligations(ids: string[]) {
  const rows = await db().creatorAssignment.findMany({ where: { id: { in: ids } }, include: { allocations: { where: { bill: { status: { notIn: ["REJECTED"] } } }, select: { amountPaise: true } } } });
  return new Map<string, Obligation>(
    rows.map((a) => {
      const owed = a.booking === "CONFIRMED" ? (a.feePaise ?? 0) : a.earnedPaise;
      return [a.id, { id: a.id, feePaise: owed, payee: a.payeeAccountId ? { kind: "AGENCY", id: a.payeeAccountId } : { kind: "CREATOR", id: a.creatorId }, allocatedPaise: a.allocations.reduce((n, x) => n + x.amountPaise, 0), booking: a.booking }];
    }),
  );
}

/**
 * A creator's or agency's bill, split across the bookings it covers. Checked
 * against payee, what's left on each booking and the bill's total; the bill
 * number is unique per payee. Bookings are locked while it's saved.
 */
export async function recordBill(input: { payee: { kind: "CREATOR" | "AGENCY"; id: string }; number: string; amountPaise: number; taxPaise: number; dueDate?: string | null; fileUrl?: string | null; note?: string | null; lines: { obligationId: string; amountPaise: number }[] }, actorId: string) {
  if (!input.number) throw new BookingError("Add the bill number.");
  try {
    return await db().$transaction(async (tx) => {
      const ids = input.lines.map((l) => l.obligationId);
      if (ids.length) await tx.$queryRaw`SELECT id FROM crm_creator_assignments WHERE id = ANY(${ids}) FOR UPDATE`;
      const problems = allocationProblems({ payee: input.payee, amountPaise: input.amountPaise }, input.lines, await obligations(ids));
      if (problems.length) throw new BookingError(problems.join(" "));
      const bill = await tx.partnerBill.create({
        data: { payeeKind: input.payee.kind, creatorId: input.payee.kind === "CREATOR" ? input.payee.id : null, accountId: input.payee.kind === "AGENCY" ? input.payee.id : null, payeeKey: input.payee.id, number: input.number, amountPaise: input.amountPaise, taxPaise: input.taxPaise, dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00Z`) : null, fileUrl: input.fileUrl ?? null, note: input.note ?? null, submittedById: actorId, allocations: { create: input.lines.map((l) => ({ assignmentId: l.obligationId, amountPaise: l.amountPaise })) } },
      });
      await tx.creatorAssignment.updateMany({ where: { id: { in: ids } }, data: { settlement: "BILLED" } });
      return bill.id;
    });
  } catch (e) {
    if (isUnique(e)) throw new BookingError(`Bill ${input.number} from this payee is already recorded.`);
    throw e;
  }
}

/** Finance verifies a bill (it then shows in payables), or rejects or disputes it. */
export async function setBillStatus(id: string, to: "VERIFIED" | "REJECTED" | "DISPUTED" | "SCHEDULED", actorId: string) {
  const b = await db().partnerBill.findUnique({ where: { id } });
  if (!b) throw new BookingError("That bill no longer exists.");
  const ok: Record<string, string[]> = { RECEIVED: ["VERIFIED", "REJECTED", "DISPUTED"], DISPUTED: ["VERIFIED", "REJECTED"], VERIFIED: ["SCHEDULED", "DISPUTED"], SCHEDULED: ["DISPUTED"] };
  if (!(ok[b.status] ?? []).includes(to)) throw new BookingError(`Can't go from ${b.status.toLowerCase()} to ${to.toLowerCase()}.`);
  await db().partnerBill.update({ where: { id }, data: { status: to, ...(to === "VERIFIED" ? { verifiedById: actorId } : {}) } });
  if (to === "REJECTED") {
    const ids = (await db().billAllocation.findMany({ where: { billId: id }, select: { assignmentId: true } })).map((x) => x.assignmentId);
    await db().creatorAssignment.updateMany({ where: { id: { in: ids } }, data: { settlement: "UNBILLED" } });
  }
}

/* --- Cost ---------------------------------------------------------------------- */

/**
 * A project's direct cost, creators and vendors kept apart (Genesis, 21 Dec
 * 2026). Committed = confirmed fees and accepted vendor jobs (plus fees earned
 * on cancelled or replaced bookings); actual = matched, verified bills.
 * Paying a bill changes neither.
 */
export async function projectCost(projectId: string) {
  const [creators, vendors] = await Promise.all([
    db().creatorAssignment.findMany({ where: { projectId }, include: { allocations: { where: { bill: { status: { in: ["VERIFIED", "SCHEDULED", "PAID"] } } }, select: { amountPaise: true } } } }),
    db().vendorAssignment.findMany({ where: { projectId }, include: { invoices: { where: { status: { in: ["APPROVED", "PAID"] } }, select: { amountPaise: true } } } }),
  ]);
  const creatorItems = creators.map((a) => ({ committedPaise: a.booking === "CONFIRMED" ? (a.feePaise ?? 0) : ["CANCELLED", "REPLACED"].includes(a.booking) ? a.earnedPaise : 0, billedPaise: a.allocations.reduce((n, x) => n + x.amountPaise, 0) }));
  const vendorItems = vendors.map((a) => ({ committedPaise: ["ACCEPTED", "SUBMITTED", "APPROVED", "PAID"].includes(a.status) ? a.feePaise : 0, billedPaise: a.invoices.reduce((n, x) => n + x.amountPaise, 0) }));
  const price = creators.filter((a) => a.booking === "CONFIRMED").reduce((n, a) => n + (a.clientPricePaise ?? 0), 0);
  return { creators: costSplit(creatorItems), vendors: costSplit(vendorItems), creatorClientPrice: price, missingFees: creators.filter((a) => a.booking !== "REPLACED" && a.booking !== "CANCELLED" && a.feePaise === null && a.engagement !== "BARTER").length };
}
