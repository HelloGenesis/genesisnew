"use server";

import { revalidatePath } from "next/cache";

import { recordAuditLog } from "@/lib/audit";
import { BookingError, bookDirect, draftsFromPlan, moveBooking, recordBill, replaceBooking, setBillStatus } from "@/lib/crm/bookings";
import { toPaise } from "@/lib/crm/catalog";
import { BOOKING, isEngagement } from "@/lib/crm/creator-rules";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";
import { creatorScope, projectScope, seesCreators } from "@/lib/crm/scope";
import { type Viewer, can, requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

/**
 * Creator bookings (Genesis, 21 Dec 2026, module 12A). Drafting, confirming,
 * replacing and billing never contact anyone: invites go out by hand until an
 * integration is approved. Fees, client prices and margins stay staff-only.
 */

const done = () => revalidatePath("/admin", "layout");
const why = (e: unknown) => (e instanceof BookingError ? e.message : null);

async function staffOnProject(projectId: string | null) {
  const viewer = await requireStaff("delivery");
  if (!seesCreators(viewer)) return { viewer, error: "Only the influencer team books creators." };
  if (!projectId || !(await getPrisma().project.findFirst({ where: { id: projectId, ...projectScope(viewer) }, select: { id: true } }))) return { viewer, error: "That project isn't yours." };
  return { viewer, error: null };
}

async function bookingInScope(viewer: Viewer, id: string | null) {
  /* The panel is hidden from staff who can't see creators; the actions refuse them too. */
  if (!id || !seesCreators(viewer)) return null;
  return getPrisma(null).creatorAssignment.findFirst({ where: { id, project: projectScope(viewer) }, select: { id: true, projectId: true } });
}

/** Draft bookings from the selected lines of an accepted plan. Replays only fill gaps. */
export async function bookFromPlan(_: ActionState, form: FormData): Promise<ActionState> {
  const projectId = text(form, "projectId", 40);
  const { viewer, error } = await staffOnProject(projectId);
  if (error) return fail(error);
  const quoteId = text(form, "quoteId", 40);
  const lines = form.getAll("line").map(String).filter(Boolean);
  const engagement = String(form.get("engagement") ?? "INFLUENCER");
  if (!quoteId || !lines.length) return fail("Pick at least one creator from the plan.");
  if (!isEngagement(engagement)) return fail("Choose the kind of engagement.");
  /* The plan must be in the same family as the project's accepted quote. */
  const project = await getPrisma().project.findUnique({ where: { id: projectId! }, select: { quoteId: true } });
  const [mine, chosen] = await Promise.all([project?.quoteId ? getPrisma().quote.findUnique({ where: { id: project.quoteId }, select: { id: true, revisionOfId: true } }) : null, getPrisma().quote.findUnique({ where: { id: quoteId }, select: { id: true, revisionOfId: true } })]);
  const quote = mine && chosen && (mine.revisionOfId ?? mine.id) === (chosen.revisionOfId ?? chosen.id) ? chosen : null;
  if (!quote) return fail("That plan isn't linked to this project.");
  try {
    const r = await draftsFromPlan(projectId!, quoteId, lines, viewer.id, engagement);
    await recordAuditLog({ action: "creators.drafted_from_plan", entity: "project", entityId: projectId!, actorId: viewer.id, metadata: { quoteId, chosen: lines.length, created: r.created, skipped: r.skipped, errors: r.errors.length } });
    done();
    const head = `${r.created} drafted${r.skipped ? `, ${r.skipped} already there` : ""}${r.errors.length ? `, ${r.errors.length} need fixing` : ""}. Nobody has been contacted.`;
    return r.errors.length ? fail(`${head} ${r.errors.map((e) => e.why).join(" ")}`) : ok(head);
  } catch (e) {
    return fail(why(e) ?? "Couldn't draft the bookings.");
  }
}

/** A creator booked straight onto any project (UGC, an actor, an event, an avatar…). */
export async function bookCreator(_: ActionState, form: FormData): Promise<ActionState> {
  const projectId = text(form, "projectId", 40);
  const { viewer, error } = await staffOnProject(projectId);
  if (error) return fail(error);
  const creatorId = text(form, "creatorId", 40);
  if (!creatorId || !(await getPrisma().creator.findFirst({ where: { id: creatorId, ...creatorScope(viewer) }, select: { id: true } }))) return fail("Choose a creator from the database.");
  const payee = text(form, "payeeAccountId", 40);
  if (payee && !(await getPrisma().account.findFirst({ where: { id: payee }, select: { id: true } }))) return fail("Choose the agency that bills for them.");
  try {
    await bookDirect(projectId!, creatorId, String(form.get("engagement") ?? ""), viewer.id, { feePaise: toPaise(form.get("fee")), clientPricePaise: toPaise(form.get("price")), payeeAccountId: payee });
  } catch (e) {
    return fail(why(e) ?? "Couldn't add the booking.");
  }
  done();
  return ok("Draft booking added. Invite them yourself; nothing was sent.");
}

/** Terms that gate confirmation: availability, fee, rights, consent, exclusivity. */
export async function saveBookingTerms(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const b = await bookingInScope(viewer, text(form, "id", 40));
  if (!b) return fail("That booking isn't yours.");
  const current = await getPrisma(null).creatorAssignment.findUniqueOrThrow({ where: { id: b.id } });
  if (current.booking === "CONFIRMED" && toPaise(form.get("fee")) !== current.feePaise && !text(form, "changeNote", 300)) return fail("The fee is confirmed. Say why it's changing.");
  const date = (k: string) => {
    const v = text(form, k, 10);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
  };
  const percent = Number(form.get("commission"));
  await getPrisma(null).creatorAssignment.update({
    where: { id: b.id },
    data: {
      availability: ["UNKNOWN", "AVAILABLE", "UNAVAILABLE"].includes(String(form.get("availability"))) ? String(form.get("availability")) : "UNKNOWN",
      feePaise: toPaise(form.get("fee")),
      clientPricePaise: toPaise(form.get("price")),
      barterItem: text(form, "barter", 300),
      commissionPercent: percent > 0 && percent <= 100 ? percent : null,
      salesPaise: toPaise(form.get("sales")),
      returnsPaise: toPaise(form.get("returns")),
      rightsChannels: (text(form, "channels", 300) ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      rightsTerritory: text(form, "territory", 120),
      rightsTrigger: text(form, "trigger", 120),
      rightsStart: date("rightsStart"),
      rightsMonths: Number(form.get("months")) > 0 ? Math.trunc(Number(form.get("months"))) : null,
      exclusivity: text(form, "exclusivity", 300),
      consentEvidence: text(form, "consent", 1000),
      consentExpiry: date("consentExpiry"),
      brandApproved: form.get("brandApproved") === "on",
      conflict: form.get("conflict") === "on",
      terms: text(form, "terms", 2000),
    },
  });
  if (current.booking === "CONFIRMED" && toPaise(form.get("fee")) !== current.feePaise) {
    await getPrisma(null).activity.create({ data: { projectId: b.projectId, kind: "SYSTEM", actorId: viewer.id, body: `Confirmed creator fee changed: ${text(form, "changeNote", 300)}.` } });
  }
  done();
  return ok("Saved.");
}

export async function moveCreatorBooking(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const b = await bookingInScope(viewer, text(form, "id", 40));
  const to = String(form.get("to") ?? "");
  if (!b) return fail("That booking isn't yours.");
  if (!(BOOKING as readonly string[]).includes(to) || to === "REPLACED") return fail("Choose what happened.");
  const note = text(form, "note", 300);
  if ((to === "CANCELLED" || to === "DECLINED") && !note) return fail("Say why.");
  try {
    await moveBooking(b.id, to, viewer.id, note);
  } catch (e) {
    return fail(why(e) ?? "Couldn't update the booking.");
  }
  await recordAuditLog({ action: "creators.booking_moved", entity: "creator_assignment", entityId: b.id, actorId: viewer.id, metadata: { to } });
  done();
  return ok(to === "CONFIRMED" ? "Confirmed. The fee is now committed cost." : "Updated.");
}

export async function replaceCreator(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const b = await bookingInScope(viewer, text(form, "id", 40));
  if (!b) return fail("That booking isn't yours.");
  const creatorId = text(form, "creatorId", 40);
  if (!creatorId || !(await getPrisma().creator.findFirst({ where: { id: creatorId, ...creatorScope(viewer) }, select: { id: true } }))) return fail("Choose who replaces them.");
  try {
    await replaceBooking(b.id, { reason: text(form, "reason", 300) ?? "", earnedPaise: toPaise(form.get("earned")) ?? 0, creatorId }, viewer.id);
  } catch (e) {
    return fail(why(e) ?? "Couldn't replace them.");
  }
  await recordAuditLog({ action: "creators.replaced", entity: "creator_assignment", entityId: b.id, actorId: viewer.id, metadata: { creatorId } });
  done();
  return ok("Replaced. The new creator is a draft — their terms and consent start fresh.");
}

/** Evidence on one creator deliverable: file, live link, tag, attendance, handover, metrics. */
export async function saveCreatorDeliverable(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const id = text(form, "id", 40);
  const d = id && seesCreators(viewer) ? await getPrisma(null).creatorDeliverable.findFirst({ where: { id, assignment: { project: projectScope(viewer) } }, include: { assignment: { select: { projectId: true } } } }) : null;
  if (!d) return fail("That deliverable isn't yours.");
  const live = text(form, "liveUrl", 1000);
  if (live && !/^https?:\/\//i.test(live)) return fail("The live link must start with https://");
  const file = text(form, "fileUrl", 1000);
  if (file && !/^https?:\/\//i.test(file)) return fail("The file link must start with https://");
  const status = ["TODO", "SUBMITTED", "CHANGES", "APPROVED", "DONE"].includes(String(form.get("status"))) ? String(form.get("status")) : d.status;
  const now = new Date();
  const flag = (k: string, was: Date | null) => (form.get(k) === "on" ? (was ?? now) : null);
  const views = Number(form.get("views"));
  await getPrisma(null).creatorDeliverable.update({
    where: { id: d.id },
    data: {
      status,
      fileUrl: file,
      liveUrl: live,
      /* Verifying needs the link itself; changing the link clears the check. */
      liveVerifiedAt: live && form.get("liveVerified") === "on" ? (live === d.liveUrl ? (d.liveVerifiedAt ?? now) : now) : null,
      tagVerified: Boolean(live) && form.get("tagVerified") === "on",
      attendedAt: flag("attended", d.attendedAt),
      handedOverAt: flag("handedOver", d.handedOverAt),
      ...(views > 0 ? { metrics: { views: Math.trunc(views) }, metricsAt: now } : {}),
    },
  });
  done();
  return ok("Saved.");
}

/* --- Bills (finance) --------------------------------------------------------- */

/** Records a creator or agency bill split across bookings. Finance only. */
export async function recordCreatorBill(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("finance");
  const payee = String(form.get("payee") ?? "");
  const [kind, id] = payee.split(":");
  if ((kind !== "CREATOR" && kind !== "AGENCY") || !id) return fail("Choose who sent the bill.");
  const amount = toPaise(form.get("amount"));
  if (!amount) return fail("Add the bill amount before tax.");
  const lines = form
    .getAll("line")
    .map(String)
    .map((aid) => ({ obligationId: aid, amountPaise: toPaise(form.get(`amt.${aid}`)) ?? 0 }))
    .filter((l) => l.amountPaise > 0);
  if (!lines.length) return fail("Split the bill across at least one booking.");
  const fileUrl = text(form, "fileUrl", 1000);
  if (fileUrl && !/^https?:\/\//i.test(fileUrl)) return fail("The bill link must start with https://");
  try {
    const billId = await recordBill({ payee: { kind, id }, number: text(form, "number", 60) ?? "", amountPaise: amount, taxPaise: toPaise(form.get("tax")) ?? 0, dueDate: text(form, "due", 10), fileUrl, note: text(form, "note", 500), lines }, viewer.id);
    await recordAuditLog({ action: "creators.bill_recorded", entity: "partner_bill", entityId: billId, actorId: viewer.id, metadata: { kind, lines: lines.length, amount } });
  } catch (e) {
    return fail(why(e) ?? "Couldn't record the bill.");
  }
  done();
  return ok("Bill recorded. Verify it to send it to payables.");
}

export async function decideCreatorBill(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("finance");
  if (!can(viewer, "finance")) return fail("Finance only.");
  const id = text(form, "id", 40);
  const to = String(form.get("to") ?? "");
  if (!id || !["VERIFIED", "REJECTED", "DISPUTED", "SCHEDULED"].includes(to)) return fail("Choose what to do with it.");
  try {
    await setBillStatus(id, to as "VERIFIED", viewer.id);
  } catch (e) {
    return fail(why(e) ?? "Couldn't update the bill.");
  }
  await recordAuditLog({ action: "creators.bill_decided", entity: "partner_bill", entityId: id, actorId: viewer.id, metadata: { to } });
  done();
  return ok(to === "VERIFIED" ? "Verified. It now shows in Finance payables." : "Updated.");
}

/* --- Portal access ------------------------------------------------------------- */

/**
 * Lets a verified email act for a creator in the portal: the creator
 * themselves or a representative. No email is sent — share the portal link
 * yourself. Rates and billing are separate switches.
 */
export async function grantCreatorAccess(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const creatorId = text(form, "creatorId", 40);
  if (!seesCreators(viewer) || !creatorId || !(await getPrisma().creator.findFirst({ where: { id: creatorId, ...creatorScope(viewer) }, select: { id: true } }))) return fail("That creator isn't yours.");
  const email = (text(form, "email", 200) ?? "").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Add a valid email.");
  const role = form.get("role") === "REPRESENTATIVE" ? "REPRESENTATIVE" : "SELF";
  const data = { role, canSeeRates: form.get("rates") === "on", canBill: form.get("bill") === "on", revokedAt: null };
  await getPrisma(null).creatorAccess.upsert({ where: { creatorId_email: { creatorId, email } }, create: { creatorId, email, ...data, createdById: viewer.id }, update: data });
  await recordAuditLog({ action: "creators.access_granted", entity: "creator", entityId: creatorId, actorId: viewer.id, metadata: { role, rates: data.canSeeRates, bill: data.canBill } });
  done();
  return ok("Access saved. Nothing was sent — share the portal link (/portal/creator) yourself.");
}

export async function revokeCreatorAccess(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const id = text(form, "id", 40);
  const row = id ? await getPrisma(null).creatorAccess.findUnique({ where: { id }, select: { id: true, creatorId: true } }) : null;
  if (!row || !seesCreators(viewer) || !(await getPrisma().creator.findFirst({ where: { id: row.creatorId, ...creatorScope(viewer) }, select: { id: true } }))) return fail("Not yours.");
  await getPrisma(null).creatorAccess.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  await recordAuditLog({ action: "creators.access_revoked", entity: "creator", entityId: row.creatorId, actorId: viewer.id });
  done();
  return ok("Access removed.");
}
