import "server-only";

import { randomBytes } from "node:crypto";

import { getPrisma } from "@/lib/db";
import { notes, razorpay, razorpayKeys } from "@/lib/razorpay";

import { agencyEmail, workspaceProfile } from "./workspace";
import { date, moneyIn } from "./catalog";
import { emailHtml } from "./email-html";
import { gmailDraft } from "./gmail-draft";
import { SIGN_OFF, appUrl, queueEmail, queueStaffEmail, sendNow } from "./notify";
import { renderPdf } from "./pdf";
import { makePlanSheets, shareExternalSheet } from "./plan-sheets";
import { brandSheetLink, type PlanColumns, sharesSheet } from "./plan-tables";
import { openProject, winLead } from "./projects";
import { docRef, quoteTotals } from "./quote-templates";
import { approvedDelta } from "./quote-family";
export { approvedOf } from "./quote-family";
import { queueSheet } from "./sheets";

/**
 * QUOTES, FROM THE DASHBOARD TO A PROJECT.
 *
 *   Draft → Send (a Razorpay payment link for the total, a pending order, and
 *   the quotation email with its link) → the client opens /quote/<token>,
 *   accepts, and pays → the webhook fulfils the order (lib/crm/orders): one
 *   project for the quote, the lead won.
 *
 * An influencer plan is the same document with its creator list; approving
 * it opens the campaign with those creators shortlisted, paid or not.
 */

export const newToken = () => randomBytes(18).toString("base64url");

export async function totalsOf(quoteId: string) {
  const q = await getPrisma().quote.findUniqueOrThrow({ where: { id: quoteId }, include: { lines: true, creators: true } });
  /* A sample plan (no costing for the brand) adds no creator fees to the total. */
  /* Creator fees count only when "add them to the total" is ticked, and never on a sample (Genesis, 13 Oct 2026). */
  const cols = (q.planColumns ?? {}) as { extPrices?: boolean; feesInTotal?: boolean };
  const withFees = cols.feesInTotal === true && cols.extPrices !== false;
  return { quote: q, ...quoteTotals({ lines: q.lines, creatorFees: !withFees ? [] : q.creators.map((c) => c.feePaise), discountPaise: q.discountPaise, addGst: q.addGst, gstPercent: q.gstPercent }) };
}

/** Recomputes and stores the totals (after any edit). */
export async function refreshTotals(quoteId: string) {
  const t = await totalsOf(quoteId);
  await getPrisma().quote.update({ where: { id: quoteId }, data: { subtotalPaise: t.subtotal, taxPaise: t.tax, totalPaise: t.total } });
  return t;
}

/**
 * Sends a quote: a fresh payment link when the total is due now (the old one
 * cancelled, so a client can never pay a superseded figure), a pending order
 * the webhook can fulfil, the email, and the lead moved to Proposal sent.
 */
/**
 * How it reaches the client (Genesis, 31 Oct 2026): the CRM's email (queued),
 * the same with the PDF attached (sent now), or a draft with the PDF in the
 * sender's own Gmail for them to change and send themselves.
 */
export type QuoteDelivery = "email" | "email-pdf" | "draft";

export async function sendQuote(quoteId: string, actorId: string, message: string | null, withPayment: boolean, view: "both" | "proposal" | "pricing" | "plan" | "proposal-plan" = "both", delivery: QuoteDelivery = "email", opts: { saveOnly?: boolean } = {}): Promise<{ paymentUrl: string | null; draftUrl?: string; draftAccount?: string }> {
  /*
   * SAVE DRAFT INTO GMAIL (Genesis, 3 Nov 2026: "draft should be saved in Gmail
   * draft"): the same email as a Gmail draft, but nothing moves: the quote
   * stays as it is, no new payment link (an existing one goes in), and the
   * lead and briefs don't change until it's really sent.
   */
  const saveOnly = Boolean(opts.saveOnly);
  const prisma = getPrisma();
  const t = await refreshTotals(quoteId);
  const q = t.quote;
  const ref = docRef(q);
  /* Amounts in the quote's own currency (₹ unless the client is abroad). */
  const cur = (minor: number) => moneyIn(minor, q.currency);
  let paymentUrl: string | null = null;
  let linkId: string | null = null;

  /* Pay links collect into Genesis's Razorpay: never on an agency CRM's quote. */
  const agency = q.workspaceId ? await workspaceProfile(q.workspaceId) : null;
  if (saveOnly) paymentUrl = withPayment ? q.paymentUrl : null;
  else if (withPayment && !agency && t.total > 0 && razorpayKeys()) {
    if (q.razorpayLinkId) await razorpay(`payment_links/${q.razorpayLinkId}/cancel`, {}).catch(() => undefined);
    const reference = `GMQ${q.number}-${randomBytes(3).toString("hex")}`.toUpperCase();
    const link = await razorpay<{ id: string; short_url: string }>("payment_links", {
      amount: t.total,
      /* The client's currency abroad (Genesis, 5 Nov 2026); Razorpay settles it to us in rupees. */
      currency: q.currency,
      reference_id: reference,
      description: `Genesis Media quote ${ref}: ${q.title}`.slice(0, 250),
      customer: { name: q.contactName, email: q.contactEmail, ...(q.contactPhone ? { contact: q.contactPhone.replace(/[\s-]/g, "") } : {}) },
      notify: { sms: false, email: false },
      reminder_enable: true,
      expire_by: Math.floor(Math.max(q.expiresAt.getTime(), Date.now() + 86400_000) / 1000) + 7 * 86400,
      notes: notes({ quote: ref, items: q.lines.map((l) => `${l.title} x${l.qty}`).join("; "), company: q.company ?? undefined }),
      callback_url: appUrl(`/quote/${q.token}?paid=1`),
      callback_method: "get",
    });
    linkId = link.id;
    paymentUrl = link.short_url;

    /* The order the webhook fulfils. One per quote: a re-send replaces the unpaid one. */
    await prisma.order.deleteMany({ where: { quoteId: q.id, status: "PENDING" } });
    const order = await prisma.order.create({
      data: {
        reference,
        channel: "MANUAL",
        quoteId: q.id,
        accountId: q.accountId,
        subtotalPaise: t.subtotal - t.discount,
        discountPaise: t.discount,
        taxPaise: t.tax,
        taxLabel: q.currency !== "INR" ? `No GST: export of services (${q.currency})` : q.addGst ? `GST ${q.gstPercent}%` : "GST included / not applicable",
        currency: q.currency,
        totalPaise: t.total,
        oneTimePaise: t.total,
        contactName: q.contactName,
        contactEmail: q.contactEmail,
        contactPhone: q.contactPhone,
        company: q.company,
        razorpayLinkId: link.id,
        createdById: actorId,
        lines: {
          create: [
            ...q.lines.map((l) => ({ productId: l.productId ?? `quote.${l.kind}`, name: l.title, group: l.subtitle ?? "Quote", division: l.division ?? q.division ?? "STUDIOS", kind: "ONE_TIME" as const, qty: l.qty, chargePaise: l.qty * l.unitPaise })),
            ...(t.creators > 0 ? [{ productId: "quote.creators", name: `Creator fees (${q.creators.length})`, group: "Influencer plan", division: "INFLUENCE" as const, kind: "ONE_TIME" as const, qty: 1, chargePaise: t.creators }] : []),
          ],
        },
      },
    });
    await queueSheet("orders", order.id);
  }

  if (!saveOnly) await prisma.quote.update({
    where: { id: q.id },
    data: { status: "SENT", sentAt: new Date(), ...(linkId ? { razorpayLinkId: linkId, paymentUrl } : withPayment ? {} : { razorpayLinkId: null, paymentUrl: null }) },
  });
  /* The lead it answers, even when the quote started from a brief or a client: theirs by email (Genesis, 12 Oct 2026). */
  const leadId = saveOnly ? null : q.leadId ?? (await prisma.lead.findFirst({ where: { email: q.contactEmail, status: { notIn: ["WON", "LOST"] } }, orderBy: { createdAt: "desc" }, select: { id: true } }))?.id ?? null;
  if (leadId && !q.leadId) await prisma.quote.update({ where: { id: q.id }, data: { leadId } });
  if (leadId) {
    await prisma.lead.updateMany({ where: { id: leadId, status: { in: ["NEW", "CONTACTED", "QUALIFIED", "CALL_BOOKED"] } }, data: { status: "PROPOSAL_SENT", ...(q.currency === "INR" ? { valuePaise: t.total } : {}) } });
    await prisma.activity.create({ data: { leadId, kind: "EMAIL", actorId, body: `${view === "proposal" ? "Proposal" : q.kind === "INFLUENCER_PLAN" ? "Influencer plan" : "Quote"} ${ref} sent${view === "proposal" ? "" : `: ${cur(t.total)}`}.` } });
    await queueSheet("leads", leadId);
  }
  /* The briefs it answers move on too (Genesis, 31 Oct 2026): a new brief from this lead or client is now quoted. */
  const briefOf = saveOnly ? [] : [...(leadId ? [{ leadId }] : []), ...(q.accountId ? [{ accountId: q.accountId }] : [])];
  if (briefOf.length) await prisma.brief.updateMany({ where: { status: "NEW", OR: briefOf }, data: { status: "QUOTED" } });

  const plan = q.kind === "INFLUENCER_PLAN";
  const pricing = view === "both" || view === "pricing";
  /* The creator list as the external Google Sheet, when that's how this brand gets it: made if needed, opened to anyone with the link. */
  let sheetLink: string | null = null;
  if (view !== "pricing" && view !== "proposal" && sharesSheet(q.planColumns as PlanColumns) && (await prisma.quoteCreator.count({ where: { quoteId: q.id } })) > 0) {
    try {
      const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { email: true } });
      const own = (q.planColumns as PlanColumns | null)?.sheetUrl?.trim();
      if (own) sheetLink = brandSheetLink(q.planColumns as PlanColumns, null);
      else {
        const fresh = await prisma.quote.findUniqueOrThrow({ where: { id: q.id }, select: { extSheetId: true } });
        if (!fresh.extSheetId) await makePlanSheets(q.id, actor?.email ?? null, actorId);
        await shareExternalSheet(q.id, actorId);
        const ext = (await prisma.quote.findUniqueOrThrow({ where: { id: q.id }, select: { extSheetId: true } })).extSheetId;
        sheetLink = brandSheetLink(null, ext);
      }
    } catch (error) {
      console.error("[crm] plan sheet for the brand failed", error);
    }
  }
  const link = appUrl(`/quote/${q.token}${view === "both" ? "" : `?view=${view}`}`);
  const lines = pricing ? q.lines.map((l) => `• ${l.title}${l.qty > 1 ? ` × ${l.qty}` : ""}: ${cur(l.qty * l.unitPaise)}`) : [];
  if (pricing && t.creators > 0) lines.push(`• ${q.creators.length} creators: ${cur(t.creators)}`);
  const half = Math.round(t.tax / 2);
  const mail = {
    kind: "quote_sent",
    to: [q.contactEmail],
    /* More people copied in (Genesis, 17 Nov 2026). */
    cc: q.ccEmails ?? [],
    subject: `${view === "proposal" || view === "proposal-plan" ? "Proposal" : view === "plan" || plan ? "Influencer plan" : "Quotation"} ${ref} · ${q.title}`,
    text: [
      `Hi ${q.contactName.split(" ")[0]},`,
      "",
      message ?? (view === "proposal" || view === "proposal-plan" ? "Thank you for the brief. Here's our proposal: the platforms, the problems we'll solve, the objectives and the creators." : plan ? "Here's the influencer plan we've put together for you, with the creator list." : "Thank you for the brief. Here's our quotation."),
      "",
      `${q.title}`,
      ...lines,
      pricing && t.discount ? `Discount: −${cur(t.discount)}` : "",
      pricing && q.addGst ? (q.igst ? `IGST ${q.gstPercent}%: ${cur(t.tax)}` : `CGST ${q.gstPercent / 2}%: ${cur(half)}\nSGST ${q.gstPercent / 2}%: ${cur(t.tax - half)}`) : "",
      pricing ? `Total: ${cur(t.total)}` : "",
      "",
      sheetLink ? `Influencer plan (Google Sheet): ${sheetLink}\n` : "",
      `View the full ${view === "proposal" || view === "proposal-plan" ? "proposal" : view === "plan" || plan ? "plan" : "quotation"}${view === "pricing" ? "" : " (scope, notes and terms)"}${plan ? " and approve it" : ""}:`,
      link,
      paymentUrl ? `\nPay securely (card, UPI, net banking): ${paymentUrl}` : "",
      "",
      `Valid until ${date(q.expiresAt)}. Reply to this email with any questions.`,
    ]
      .filter((l, i, all) => l !== "" || all[i - 1] !== "")
      .join("\n"),
    ...agencyEmail(agency),
  };
  /* The designed email (Genesis, 31 Oct 2026: "an embedded email for quotes with a confirm button"): the summary, then View and confirm, and Pay now when there's a link. */
  const what = view === "proposal" || view === "proposal-plan" ? "proposal" : view === "plan" || plan ? "influencer plan" : "quotation";
  const html = emailHtml({
    heading: mail.subject,
    kicker: agency ? undefined : `Genesis Media · ${plan ? "Influencer plan" : "Quotation"} ${ref}`,
    summary: [`**${q.title}**`, ...lines, pricing && t.discount ? `Discount: −${cur(t.discount)}` : "", pricing ? `**Total: ${cur(t.total)}**` : ""].filter(Boolean).join("\n"),
    agency: Boolean(agency),
    paragraphs: [
      `Hi ${q.contactName.split(" ")[0]},`,
      message ?? `Here's our ${what}.`,
      sheetLink ? `The creator list as a Google Sheet: ${sheetLink}` : "",
      `Valid until ${date(q.expiresAt)}.`,
    ],
    buttons: [{ label: plan ? "View and approve the plan" : `View and confirm the ${what}`, url: link, tone: "primary" }, ...(paymentUrl ? [{ label: "Pay now", url: paymentUrl, tone: "secondary" as const }] : [])],
    note: "Reply to this email with any questions.",
    signOff: mail.signOff,
  });
  if (delivery === "email") {
    await queueEmail({ ...mail, html });
    return { paymentUrl };
  }
  /* The very page the client opens, printed (lib/crm/pdf). */
  const pdf = { filename: `${ref.replace(/[^\w.-]+/g, "-")}.pdf`, content: await renderPdf(link) };
  if (delivery === "draft") {
    const draft = await gmailDraft(actorId, { to: mail.to, cc: mail.cc, subject: mail.subject, text: `${mail.text}${mail.signOff ?? SIGN_OFF}`, html, attachments: [pdf] });
    return { paymentUrl, draftUrl: draft.url, draftAccount: draft.account };
  }
  await sendNow(mail.to, mail.subject, mail.text, { replyTo: mail.replyTo, signOff: mail.signOff, attachments: [pdf], html, cc: mail.cc });
  return { paymentUrl };
}

/** The client approves on /quote/<token>: the lead is won and the project opens (payment, if due, follows). */
export async function acceptQuote(token: string, acceptedBy: string) {
  const prisma = getPrisma();
  const q = await prisma.quote.findUnique({ where: { token }, include: { projects: { select: { id: true } } } });
  if (!q || ["ACCEPTED", "PAID", "DECLINED"].includes(q.status) || q.expiresAt < new Date()) return null;
  /* One acceptance, however many clicks or retries (Genesis, 21 Dec 2026): only the request that moves it to ACCEPTED goes on. */
  if (!(await markAccepted(q.id, acceptedBy))) return null;
  const projectId = q.projects[0]?.id ?? (await openFor(q.id));
  /* To super admins, and the people on this deal: the quote's maker and the lead's owner (lead details are confidential). */
  const subject = `Accepted: ${q.kind === "INFLUENCER_PLAN" ? "influencer plan" : "quote"} ${docRef(q)} · ${q.company ?? q.contactName}`;
  const text = `${acceptedBy} accepted "${q.title}" (${moneyIn(q.totalPaise, q.currency)}).${q.paymentUrl ? " Payment link is with the client." : ""}\n\n${appUrl(`/admin/projects/${projectId}`)}`;
  await queueStaffEmail({ kind: "quote_accepted", scope: "owners", subject, text, dedupeKey: `quote-accepted:${q.id}` });
  const lead = q.leadId ? await prisma.lead.findUnique({ where: { id: q.leadId }, select: { ownerId: true } }) : null;
  const people = await prisma.user.findMany({ where: { id: { in: [q.createdById, lead?.ownerId].filter((x): x is string => Boolean(x)) }, email: { not: null } }, select: { email: true } });
  if (people.length) await queueEmail({ kind: "quote_accepted", to: people.map((p) => p.email!), subject, text, dedupeKey: `quote-accepted-team:${q.id}` });
  return { projectId, paymentUrl: q.paymentUrl };
}

/**
 * Moves a quote to ACCEPTED in one statement, only from an open state, so a
 * double click or a retried request can't accept it twice. True for the one
 * call that did it.
 */
export async function markAccepted(quoteId: string, acceptedBy: string) {
  const r = await getPrisma().quote.updateMany({ where: { id: quoteId, status: { in: ["DRAFT", "SENT", "VIEWED"] } }, data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedBy } });
  return r.count === 1;
}

/** Every version of a quote (the first, R1, R2…): ids and the root. */
export async function quoteFamily(q: { id: string; revisionOfId: string | null }) {
  const rootId = q.revisionOfId ?? q.id;
  const rows = await getPrisma().quote.findMany({ where: { OR: [{ id: rootId }, { revisionOfId: rootId }] }, select: { id: true, revision: true, status: true, totalPaise: true, currency: true, acceptedAt: true, number: true, baseNumber: true }, orderBy: { revision: "asc" } });
  return { rootId, rows };
}

/** The quote's account and project: the lead won (or an account made from the quote's contact), creators shortlisted. */
export async function openFor(quoteId: string): Promise<string> {
  const prisma = getPrisma();
  const q = await prisma.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { creators: true, lines: true } });
  const existing = await prisma.project.findFirst({ where: { quoteId }, select: { id: true } });
  if (existing) return existing.id;

  /* A revision of a quote that already has a project: the same project, with the approved change recorded (never a second project). */
  const family = await quoteFamily(q);
  const others = family.rows.filter((r) => r.id !== q.id).map((r) => r.id);
  const familyProject = others.length ? await prisma.project.findFirst({ where: { quoteId: { in: others } }, select: { id: true, quoteId: true } }) : null;
  if (familyProject) {
    const before = family.rows.find((r) => r.id === familyProject.quoteId);
    const delta = approvedDelta(before?.totalPaise ?? 0, q.totalPaise);
    await prisma.project.update({ where: { id: familyProject.id }, data: { quoteId: q.id } });
    await prisma.activity.create({
      data: {
        projectId: familyProject.id,
        kind: "SYSTEM",
        body: `Revision ${docRef(q)} accepted: approved value ${moneyIn(before?.totalPaise ?? 0, q.currency)} → ${moneyIn(q.totalPaise, q.currency)} (${delta >= 0 ? "+" : "−"}${moneyIn(Math.abs(delta), q.currency)}). Invoices already raised are unchanged${delta > 0 ? "; bill the difference" : delta < 0 ? "; raise a credit for the difference if needed" : ""}.`,
      },
    });
    await attachCreators(familyProject.id, q.creators);
    return familyProject.id;
  }

  let accountId = q.accountId;
  /* The lead this quote answers: its own, or the open lead with the same email. */
  const leadId = q.leadId ?? (await prisma.lead.findFirst({ where: { email: q.contactEmail, status: { notIn: ["WON", "LOST"] } }, select: { id: true } }))?.id ?? null;
  if (leadId && !q.leadId) await prisma.quote.update({ where: { id: quoteId }, data: { leadId } });
  if (leadId) {
    const won = await winLead(leadId, q.createdById, `Won on quote ${docRef(q)}.`);
    accountId = accountId ?? won?.accountId ?? null;
    /* winLead opens a generic project only when the lead had none; take it over for this quote instead of opening a second.
       A project already tied to another quote is another deal: leave it alone (Genesis, 21 Dec 2026). */
    const taken = won?.projectId ? await prisma.project.findUnique({ where: { id: won.projectId }, select: { quoteId: true } }) : null;
    if (won?.projectId && !taken?.quoteId) {
      await prisma.project.update({ where: { id: won.projectId }, data: { quoteId, name: q.title } });
      await attachCreators(won.projectId, q.creators);
      return won.projectId;
    }
  }
  if (!accountId) {
    accountId = (await prisma.account.create({ data: { name: q.company ?? q.contactName, email: q.contactEmail, phone: q.contactPhone, status: "ACTIVE" } })).id;
    await prisma.accountInvite.upsert({ where: { accountId_email: { accountId, email: q.contactEmail } }, create: { accountId, email: q.contactEmail, role: "OWNER" }, update: {} });
    await prisma.quote.update({ where: { id: quoteId }, data: { accountId } });
  }
  const project = await openProject({
    accountId,
    name: q.title,
    division: q.division ?? q.lines[0]?.division ?? "INFLUENCE",
    productName: q.kind === "INFLUENCER_PLAN" ? "Influencer campaign" : `${q.title} ${q.lines.map((l) => l.title).join(" ")}`,
    quoteId,
    leadId,
    managerId: q.createdById,
    brief: q.notes,
    why: `Opened from quote ${docRef(q)}.`,
  });
  await attachCreators(project.id, q.creators);
  return project.id;
}

async function attachCreators(projectId: string, creators: { creatorId: string | null; feePaise: number | null; deliverables: string | null }[]) {
  for (const c of creators) {
    if (!c.creatorId) continue;
    await getPrisma().campaignCreator.upsert({
      where: { projectId_creatorId: { projectId, creatorId: c.creatorId } },
      create: { projectId, creatorId: c.creatorId, status: "SHORTLISTED", feePaise: c.feePaise, deliverables: c.deliverables, notes: "Approved by the client on the influencer plan." },
      update: {},
    });
  }
}
