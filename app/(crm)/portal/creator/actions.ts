"use server";

import { revalidatePath } from "next/cache";

import { BookingError, recordBill } from "@/lib/crm/bookings";
import { toPaise } from "@/lib/crm/catalog";
import { creatorPortal } from "@/lib/crm/creator-portal";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";
import { getPrisma } from "@/lib/db";

/** Creator portal actions (Genesis, 21 Dec 2026). Every one re-checks the grant; nothing is sent anywhere. */

const done = () => revalidatePath("/portal/creator");

async function grantFor(creatorId: string | null) {
  const { viewer, grants } = await creatorPortal();
  const g = grants.find((x) => x.creatorId === creatorId);
  return { viewer, g };
}

/** Says whether they're available for an invited booking. Staff still confirm. */
export async function answerInvite(_: ActionState, form: FormData): Promise<ActionState> {
  const id = text(form, "id", 40);
  const a = id ? await getPrisma(null).creatorAssignment.findUnique({ where: { id }, select: { id: true, creatorId: true, projectId: true, booking: true } }) : null;
  const { viewer, g } = await grantFor(a?.creatorId ?? null);
  if (!a || !g || !viewer) return fail("That booking isn't yours.");
  if (!["INVITED", "NEGOTIATING"].includes(a.booking)) return fail("This booking isn't waiting for an answer.");
  const yes = form.get("answer") === "yes";
  await getPrisma(null).creatorAssignment.update({ where: { id: a.id }, data: { availability: yes ? "AVAILABLE" : "UNAVAILABLE" } });
  await getPrisma(null).activity.create({ data: { projectId: a.projectId, kind: "SYSTEM", actorId: viewer.id, body: `${g.creator.name} said they're ${yes ? "available" : "not available"} (portal).` } });
  done();
  return ok(yes ? "Thanks — the team will confirm the booking." : "Noted. Thanks for letting us know.");
}

/** Hands in a file or a live link for one deliverable. Staff verify it. */
export async function submitCreatorWork(_: ActionState, form: FormData): Promise<ActionState> {
  const id = text(form, "id", 40);
  const d = id ? await getPrisma(null).creatorDeliverable.findUnique({ where: { id }, include: { assignment: { select: { creatorId: true, booking: true, projectId: true } } } }) : null;
  const { viewer, g } = await grantFor(d?.assignment.creatorId ?? null);
  if (!d || !g || !viewer) return fail("That isn't yours.");
  if (d.assignment.booking !== "CONFIRMED") return fail("Wait until the booking is confirmed.");
  const file = text(form, "fileUrl", 1000);
  const live = text(form, "liveUrl", 1000);
  if (!file && !live) return fail("Add a link to the file or the live post.");
  if ([file, live].some((u) => u && !/^https:\/\//i.test(u))) return fail("Links must start with https://");
  await getPrisma(null).creatorDeliverable.update({ where: { id: d.id }, data: { fileUrl: file ?? d.fileUrl, liveUrl: live ?? d.liveUrl, ...(live && live !== d.liveUrl ? { liveVerifiedAt: null, tagVerified: false } : {}), status: d.status === "APPROVED" || d.status === "DONE" ? d.status : "SUBMITTED" } });
  await getPrisma(null).activity.create({ data: { projectId: d.assignment.projectId, kind: "SYSTEM", actorId: viewer.id, body: `${g.creator.name} handed in “${d.title}” (portal). Check it before it counts.` } });
  done();
  return ok("Sent to the team.");
}

/** A creator who bills Genesis directly sends their bill for confirmed work. */
export async function submitCreatorBill(_: ActionState, form: FormData): Promise<ActionState> {
  const creatorId = text(form, "creatorId", 40);
  const { viewer, g } = await grantFor(creatorId);
  if (!g || !viewer) return fail("Not yours.");
  if (!g.canBill) return fail("Billing for this creator isn't switched on. Ask the team.");
  const ids = form.getAll("line").map(String);
  const lines = ids.map((aid) => ({ obligationId: aid, amountPaise: toPaise(form.get(`amt.${aid}`)) ?? 0 })).filter((l) => l.amountPaise > 0);
  const fileUrl = text(form, "fileUrl", 1000);
  if (fileUrl && !/^https:\/\//i.test(fileUrl)) return fail("The bill link must start with https://");
  try {
    await recordBill({ payee: { kind: "CREATOR", id: creatorId! }, number: text(form, "number", 60) ?? "", amountPaise: toPaise(form.get("amount")) ?? 0, taxPaise: toPaise(form.get("tax")) ?? 0, fileUrl, lines }, viewer.id);
  } catch (e) {
    return fail(e instanceof BookingError ? e.message : "Couldn't send the bill.");
  }
  done();
  return ok("Bill sent. The finance team will verify it.");
}
