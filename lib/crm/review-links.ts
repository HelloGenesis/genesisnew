import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { getPrisma } from "@/lib/db";

import { isOverLimit, readyToBill } from "./review-rounds";

import { emailHtml } from "./email-html";
import { appUrl, queueStaffEmail } from "./notify";
import { notifyProjectTeam } from "./project-team";

/**
 * APPROVE FROM THE EMAIL (Genesis, 31 Oct 2026: "take approval from clients
 * with an approval button right there in the email"). Each review email
 * carries a signed link for that one deliverable; it opens /review/<token>,
 * where the client confirms Approve or writes their changes. Nothing is
 * decided by opening the link (mail scanners open links), only by the button
 * on the page. The link works for 60 days and only while it's still in review.
 */
const secret = () => process.env.AUTH0_SECRET || process.env.CRM_DEV_SECRET || "genesis-local-development-only";
const DAYS = 60;

export function reviewToken(deliverableId: string) {
  const body = Buffer.from(JSON.stringify({ d: deliverableId, exp: Date.now() + DAYS * 86400_000 })).toString("base64url");
  return `${body}.${createHmac("sha256", secret()).update(`review:${body}`).digest("base64url")}`;
}

export function readReviewToken(token: string): string | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret()).update(`review:${body}`).digest("base64url");
  if (expected.length !== sig.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString()) as { d: string; exp: number };
    return t.exp > Date.now() ? t.d : null;
  } catch {
    return null;
  }
}

export const reviewUrl = (deliverableId: string, choice?: "approve" | "changes") => appUrl(`/review/${reviewToken(deliverableId)}${choice ? `?do=${choice}` : ""}`);

/** The client's decision, from their portal or from the email's page. */
export async function decideDeliverable(input: { id: string; decision: "approve" | "changes"; feedback: string | null; by: string; userId: string | null }) {
  const prisma = getPrisma();
  const d = await prisma.deliverable.findUnique({ where: { id: input.id }, include: { project: true } });
  if (!d || d.status !== "IN_REVIEW") return null;
  const approve = input.decision === "approve";
  /* One decision = one round, however many comments (Genesis, 21 Dec 2026). Past the rounds included, the next version waits for an approved change request. */
  const siblings = approve ? [] : await prisma.deliverable.findMany({ where: { projectId: d.projectId, title: d.title, roundUsed: true }, select: { id: true } });
  const over = !approve && isOverLimit(d.project.includedRounds, siblings.length);
  /* Only the request that moves it out of review counts (a double click can't use two rounds). */
  const moved = await prisma.deliverable.updateMany({
    where: { id: d.id, status: "IN_REVIEW" },
    data: { status: approve ? "APPROVED" : "CHANGES_REQUESTED", feedback: approve ? null : input.feedback, reviewedById: input.userId, reviewedAt: new Date(), ...(approve ? {} : { roundUsed: true, overLimit: over }) },
  });
  if (moved.count !== 1) return null;
  if (over) {
    const used = siblings.length + 1;
    await prisma.activity.create({ data: { projectId: d.projectId, kind: "SYSTEM", body: `"${d.title}": round ${used} of ${d.project.includedRounds} included. Before the next version, record the client's approval of the extra round and its cost.` } });
    await prisma.task.create({ data: { title: `Extra review round on "${d.title}" — get it approved`, details: `The client asked for changes beyond the ${d.project.includedRounds} round(s) included. Price the extra round, get the client's OK, then record it on the deliverable before sending the next version.`, priority: "HIGH", projectId: d.projectId, ownerId: d.project.managerId, workspaceId: d.project.workspaceId } });
  }
  await prisma.activity.create({ data: { projectId: d.projectId, kind: "STATUS", actorId: input.userId, body: `Client ${approve ? "approved" : "asked for changes to"} "${d.title}" v${d.version}${input.userId ? "" : " (from the email)"}.` } });
  /* The last piece approved: one "ready to bill" task for finance, once per project. Nothing is issued — invoices take a GST number, so a person raises it (Genesis, 21 Dec 2026). */
  if (approve) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM crm_projects WHERE id = ${d.projectId} FOR UPDATE`;
      const all = await tx.deliverable.findMany({ where: { projectId: d.projectId }, select: { title: true, version: true, status: true } });
      const marker = `billing:final:${d.projectId}`;
      if (!readyToBill(all) || (await tx.task.findFirst({ where: { projectId: d.projectId, details: { contains: marker } }, select: { id: true } }))) return;
      await tx.task.create({ data: { title: `Ready to bill: ${d.project.name}`, details: `Every deliverable is approved on its latest version (last: "${d.title}" v${d.version}). Raise the final invoice from the project's quote — check milestones already billed first.
${marker}`, priority: "HIGH", projectId: d.projectId, ownerId: d.project.managerId, workspaceId: d.project.workspaceId } });
      await tx.activity.create({ data: { projectId: d.projectId, kind: "SYSTEM", body: "All deliverables approved. A billing task was created for finance; no invoice was issued." } });
    });
  }
  const subject = `${approve ? "Approved" : "Changes requested"}: ${d.title} · ${d.project.name}`;
  const text = `${input.by} ${approve ? "approved" : "asked for changes to"} "${d.title}" (v${d.version}).${input.feedback && !approve ? `\n\nTheir note:\n${input.feedback}` : ""}\n\n${appUrl(`/admin/projects/${d.projectId}`)}`;
  await queueStaffEmail({ kind: approve ? "deliverable_approved" : "deliverable_changes", scope: "producers", subject, text });
  /* Everyone on the project, editors and crew included (lib/crm/project-team). */
  await notifyProjectTeam(d.projectId, input.userId, { vendorsToo: true, subject, text });
  return d;
}

/** The review email: the piece, Approve and Ask for changes buttons, and the portal as the long way round. */
export function reviewEmail(r: { id: string; title: string; project: string; to: string[]; portal: string }) {
  const approve = reviewUrl(r.id, "approve");
  const changes = reviewUrl(r.id, "changes");
  const watch = reviewUrl(r.id);
  return {
    kind: "deliverable_review",
    to: r.to,
    subject: `Ready for your review: ${r.title}`,
    text: `"${r.title}" for ${r.project} is ready.\n\nWatch it, then approve it or tell us what to change:\nApprove: ${approve}\nAsk for changes: ${changes}\n\nOr open it in your portal: ${r.portal}\n\nOne consolidated round of feedback per piece keeps things moving fastest.`,
    html: emailHtml({
      heading: `Ready for your review: ${r.title}`,
      paragraphs: [`**${r.title}** for ${r.project} is ready. Watch it, then approve it or tell us what to change.`],
      buttons: [
        { label: "Approve", url: approve, tone: "primary" },
        { label: "Ask for changes", url: changes, tone: "secondary" },
        { label: "Watch it", url: watch, tone: "secondary" },
      ],
      note: `One consolidated round of feedback per piece keeps things moving fastest. You can also review it in your portal: ${r.portal}`,
    }),
  };
}
