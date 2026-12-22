/**
 * CREATOR BOOKINGS (Genesis, 21 Dec 2026) — pure rules for module 12A. A
 * booking is separate from discovery and the shortlist; it has its own
 * booking, production and settlement states. Nothing here invites anyone,
 * commits spend or creates a payable by itself.
 */

export const ENGAGEMENTS = {
  INFLUENCER: { label: "Influencer collaboration", post: true, tag: true, liveLink: true, attendance: false, cash: true, rights: true },
  UGC: { label: "UGC production", post: false, tag: false, liveLink: false, attendance: false, cash: true, rights: true },
  CELEBRITY: { label: "Celebrity endorsement", post: false, tag: false, liveLink: false, attendance: false, cash: true, rights: true },
  ACTOR: { label: "Actor or model", post: false, tag: false, liveLink: false, attendance: true, cash: true, rights: true },
  EVENT: { label: "Event appearance", post: false, tag: false, liveLink: false, attendance: true, cash: true, rights: false },
  BARTER: { label: "Barter", post: false, tag: false, liveLink: false, attendance: false, cash: false, rights: false },
  AFFILIATE: { label: "Affiliate", post: false, tag: false, liveLink: false, attendance: false, cash: true, rights: false },
  AI_AVATAR: { label: "AI avatar licensing", post: false, tag: false, liveLink: false, attendance: false, cash: true, rights: true },
} as const;
export type Engagement = keyof typeof ENGAGEMENTS;
export const isEngagement = (v: string): v is Engagement => v in ENGAGEMENTS;

export const BOOKING = ["DRAFT", "INVITED", "NEGOTIATING", "CONFIRMED", "DECLINED", "CANCELLED", "REPLACED"] as const;
export type Booking = (typeof BOOKING)[number];
const NEXT: Record<Booking, Booking[]> = {
  DRAFT: ["INVITED", "NEGOTIATING", "CANCELLED"],
  INVITED: ["NEGOTIATING", "CONFIRMED", "DECLINED", "CANCELLED"],
  NEGOTIATING: ["CONFIRMED", "DECLINED", "CANCELLED"],
  CONFIRMED: ["CANCELLED", "REPLACED"],
  DECLINED: ["REPLACED"],
  CANCELLED: ["REPLACED"],
  REPLACED: [],
};
export const canMove = (from: string, to: string) => (NEXT[from as Booking] ?? []).includes(to as Booking);

export type AssignmentFacts = {
  engagement: string;
  booking: string;
  availability: string;
  feePaise: number | null;
  barterItem?: string | null;
  rightsMonths?: number | null;
  rightsChannels?: string[];
  consentExpiry?: string | null;
  consentEvidence?: string | null;
  conflict?: boolean;
  brandApprovalNeeded?: boolean;
  brandApproved?: boolean;
};

/** Why a booking can't be confirmed yet (empty when it can). Shortlisted is never confirmed by itself. */
export function confirmBlockers(a: AssignmentFacts, today: string): string[] {
  const e = ENGAGEMENTS[a.engagement as Engagement];
  const out: string[] = [];
  if (!e) return ["Unknown engagement type."];
  if (!["INVITED", "NEGOTIATING"].includes(a.booking)) out.push("Invite them (or start negotiating) first.");
  if (a.availability !== "AVAILABLE") out.push("Availability isn't confirmed.");
  if (e.cash && (a.feePaise === null || a.feePaise === undefined)) out.push("Final fee isn't set — a blank rate is incomplete, not zero.");
  if (!e.cash && !a.barterItem) out.push("Say what's exchanged.");
  if (e.rights && !(a.rightsMonths && a.rightsChannels?.length)) out.push("Usage rights (channels and duration) aren't set.");
  if (a.engagement === "AI_AVATAR" && (!a.consentEvidence || !a.consentExpiry || a.consentExpiry < today)) out.push("Likeness and voice consent is missing or expired.");
  if (a.conflict) out.push("There's an exclusivity conflict to clear.");
  if (a.brandApprovalNeeded && !a.brandApproved) out.push("The brand hasn't approved this creator.");
  return out;
}

/** Whether an AI avatar booking may still be used (consent current). */
export const consentValid = (expiry: string | null | undefined, today: string) => Boolean(expiry && expiry >= today);

/** The day usage rights end: start + months (month-end safe). */
export function rightsEnd(start: string | null, months: number | null): string | null {
  if (!start || !months) return null;
  const [y, m, d] = start.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return new Date(target.getTime() - 86_400_000).toISOString().slice(0, 10);
}

/** Whether Genesis may re-use an asset: right brand, channel in the rights, inside the window. */
export function reuseAllowed(r: { brandId: string | null; channels: string[]; start: string | null; months: number | null }, use: { brandId: string | null; channel: string; on: string }) {
  if (r.brandId && use.brandId !== r.brandId) return { ok: false, why: "These rights belong to another brand." };
  if (!r.channels.includes(use.channel)) return { ok: false, why: `Not licensed for ${use.channel}.` };
  const end = rightsEnd(r.start, r.months);
  if (!r.start || !end) return { ok: false, why: "The rights haven't started (no start date)." };
  if (use.on < r.start || use.on > end) return { ok: false, why: `Rights run ${r.start} to ${end}.` };
  return { ok: true, why: null };
}

export type DeliverableFacts = { needsPost: boolean; needsTag: boolean; needsLiveLink: boolean; needsAttendance: boolean; status: string; liveUrl: string | null; liveVerifiedAt: string | null; tagVerified: boolean; attendedAt: string | null; handedOverAt: string | null };

/**
 * Whether a creator deliverable is complete under its own terms. Approval of
 * a file is never "live": a post needs a verified link (and tag if required);
 * an appearance needs attendance; a handover needs the handover.
 */
export function deliverableDone(d: DeliverableFacts): { done: boolean; missing: string[] } {
  const missing: string[] = [];
  if (d.needsAttendance) {
    if (!d.attendedAt) missing.push("attendance");
  } else if (d.needsPost) {
    if (!d.liveUrl || !d.liveVerifiedAt) missing.push("verified live link");
    if (d.needsTag && !d.tagVerified) missing.push("required tag");
  } else {
    if (d.status !== "APPROVED" && d.status !== "DONE") missing.push("approval");
    if (!d.handedOverAt) missing.push("handover");
  }
  return { done: missing.length === 0, missing };
}

/** Default deliverable flags for an engagement (editable per deliverable). */
export function presetFlags(engagement: string) {
  const e = ENGAGEMENTS[engagement as Engagement] ?? ENGAGEMENTS.UGC;
  return { needsPost: e.post, needsTag: e.tag, needsLiveLink: e.liveLink, needsAttendance: e.attendance };
}

/* --- Bulk drafts from an approved plan ----------------------------------------- */

export type PlanRow = { lineId: string; creatorId: string | null; name: string; feePaise: number | null; pricePaise: number | null; deliverables: string | null };
export type RowResult = { lineId: string; ok: boolean; why?: string };

/** The stable key for one plan line on one project (the plan's revision is carried separately). */
export const importKey = (rootQuoteId: string, lineId: string) => `plan:${rootQuoteId}:${lineId}`;

/**
 * Which rows can become draft bookings: a creator in the database and a fee
 * (blank is incomplete, never zero). Rows already drafted are skipped, so a
 * replay only creates what's missing.
 */
export function planDrafts(rows: PlanRow[], existing: Set<string>, rootQuoteId: string) {
  const create: PlanRow[] = [];
  const skipped: string[] = [];
  const errors: RowResult[] = [];
  for (const r of rows) {
    if (existing.has(importKey(rootQuoteId, r.lineId))) skipped.push(r.lineId);
    else if (!r.creatorId) errors.push({ lineId: r.lineId, ok: false, why: `${r.name}: not linked to a creator in the database.` });
    else if (r.feePaise === null) errors.push({ lineId: r.lineId, ok: false, why: `${r.name}: no fee — blank is incomplete, not zero.` });
    else create.push(r);
  }
  return { create, skipped, errors };
}

/** Differences between two plan revisions, by line: added, removed, changed fee. */
export function planDiff(before: PlanRow[], after: PlanRow[]) {
  const b = new Map(before.map((r) => [r.creatorId ?? r.lineId, r]));
  const a = new Map(after.map((r) => [r.creatorId ?? r.lineId, r]));
  return {
    added: after.filter((r) => !b.has(r.creatorId ?? r.lineId)).map((r) => r.name),
    removed: before.filter((r) => !a.has(r.creatorId ?? r.lineId)).map((r) => r.name),
    changed: after.filter((r) => b.has(r.creatorId ?? r.lineId) && b.get(r.creatorId ?? r.lineId)!.feePaise !== r.feePaise).map((r) => ({ name: r.name, from: b.get(r.creatorId ?? r.lineId)!.feePaise, to: r.feePaise })),
  };
}

/* --- Bills, allocations and cost ------------------------------------------------ */

export type Obligation = { id: string; feePaise: number; payee: { kind: "CREATOR" | "AGENCY"; id: string }; allocatedPaise: number; booking: string };

/**
 * Checks one bill's allocations against the bookings it covers: the right
 * payee (an agency bills only for creators it represents; a creator can't bill
 * what their agency bills), no more than what's left, and adding up to the
 * bill (before tax).
 */
export function allocationProblems(bill: { payee: { kind: "CREATOR" | "AGENCY"; id: string }; amountPaise: number }, lines: { obligationId: string; amountPaise: number }[], obligations: Map<string, Obligation>): string[] {
  const out: string[] = [];
  let sum = 0;
  const seen = new Set<string>();
  for (const l of lines) {
    const o = obligations.get(l.obligationId);
    if (!o) { out.push("A line points at a booking that isn't there."); continue; }
    if (seen.has(o.id)) out.push("The same booking appears twice.");
    seen.add(o.id);
    if (o.payee.kind !== bill.payee.kind || o.payee.id !== bill.payee.id) out.push(o.payee.kind === "AGENCY" ? "That creator is paid through their agency, not directly." : "That booking is paid to the creator directly, not this agency.");
    if (!["CONFIRMED", "CANCELLED", "REPLACED"].includes(o.booking)) out.push("A booking on this bill isn't confirmed.");
    if (!(l.amountPaise > 0)) out.push("Every line needs an amount.");
    if (l.amountPaise > o.feePaise - o.allocatedPaise) out.push(`More than the ₹${((o.feePaise - o.allocatedPaise) / 100).toLocaleString("en-IN")} left on one booking.`);
    sum += l.amountPaise;
  }
  if (sum !== bill.amountPaise) out.push(`Lines add up to ₹${(sum / 100).toLocaleString("en-IN")}, the bill says ₹${(bill.amountPaise / 100).toLocaleString("en-IN")}.`);
  return [...new Set(out)];
}

/**
 * Committed vs actual. An approved PO (or a confirmed fee) commits cost once;
 * a matched bill moves that much from committed to actual; paying a bill
 * changes neither (it only reduces the payable).
 */
export function costSplit(items: { committedPaise: number; billedPaise: number }[]) {
  let committed = 0;
  let actual = 0;
  for (const i of items) {
    actual += i.billedPaise;
    committed += Math.max(0, i.committedPaise - i.billedPaise);
  }
  return { actual, committed, forecast: actual + committed };
}

/** Profit, margin (profit ÷ revenue) and markup (profit ÷ cost); undefined (null) on a zero base. */
export function profitOf(netRevenuePaise: number, directCostPaise: number) {
  const profit = netRevenuePaise - directCostPaise;
  return { profit, margin: netRevenuePaise ? profit / netRevenuePaise : null, markup: directCostPaise ? profit / directCostPaise : null };
}

/** Affiliate commission on valid sales: (sales − returns) × rate, never below zero. */
export function affiliateCommission(salesPaise: number, returnsPaise: number, percent: number) {
  return Math.max(0, Math.round(((salesPaise - returnsPaise) * percent) / 100));
}

/** On replacement: what stays owed (earned or a cancellation fee) and what's released. */
export function replacementSplit(feePaise: number, earnedPaise: number) {
  const earned = Math.max(0, Math.min(feePaise, earnedPaise));
  return { keep: earned, release: feePaise - earned };
}
