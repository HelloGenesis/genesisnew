import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { OutreachPanel } from "@/components/crm/outreach-panel";
import { ShareBox } from "@/components/crm/share-box";
import { ShareDialog } from "@/components/crm/share-dialog";
import { Menu } from "@/components/crm/menu";
import { menuItem } from "@/components/crm/menu-item";
import { CheckCircle2, Copy, ExternalLink, GitBranch, History, Mail, Pencil, ReceiptText, Trash2, XCircle } from "lucide-react";
import { DocPreview } from "@/components/crm/doc-preview";
import { MessageBox } from "@/components/crm/rephrase-bar";
import { peopleWithAccess, shareCandidates } from "@/lib/crm/quote-share";
import { workspaces } from "@/lib/crm/workspace";
import { QuoteBuilder, type BuilderQuote, type PlanColumnsState, type ProposalSection } from "@/components/crm/quote-builder";
import { Card, Field, Notice, PageHead, Select, Status } from "@/components/crm/ui";
import { approvedOf } from "@/lib/crm/quotes";
import { getPrisma } from "@/lib/db";
import { QUOTE_STATUS, dateTime, moneyIn, projectRef } from "@/lib/crm/catalog";
import { appUrl } from "@/lib/crm/notify";
import { DEFAULT_DELIVERABLES, DEFAULT_OUTREACH } from "@/lib/crm/outreach";
import { contactVisibility } from "@/lib/crm/creator-privacy";
import { lastReaches } from "@/lib/crm/reachout";
import { pullPlanSheets } from "@/lib/crm/plan-sync";
import { builderData } from "@/lib/crm/quote-data";
import { docRef } from "@/lib/crm/quote-templates";
import { isSuperAdmin, quoteScope, seesCreators, creatorScope, seesQuoteContact } from "@/lib/crm/scope";
import { can, requireStaff } from "@/lib/crm/session";
import { razorpayKeys } from "@/lib/razorpay";

import { invoiceFromQuote } from "../../actions/invoices";
import { DriveButton } from "@/components/crm/drive-card";
import { archivedPdf } from "@/lib/crm/drive";
import { canDraft } from "@/lib/crm/gmail-draft";
import { archiveQuoteNow, deleteQuote, duplicateQuote, reviseQuote, sendQuoteAction, setQuoteStatus } from "../../actions/quotes";

const rupee = (v: number | null | undefined) => (v === null || v === undefined ? null : v / 100);

export const dynamic = "force-dynamic";

/* Sending with the PDF, or putting it in Gmail drafts, renders the PDF first: more time than a page needs. */
export const maxDuration = 120;

export default async function QuotePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; sheets?: string }> }) {
  const viewer = await requireStaff("plans");
  const { id } = await params;
  const { saved, sheets: sheetsNote } = await searchParams;
  /* Edits made in the plan's Google Sheets come in first, so the builder shows them (lib/crm/plan-sync). */
  const allowed = await getPrisma().quote.findFirst({ where: { id, ...quoteScope(viewer) }, select: { id: true } });
  if (allowed) await pullPlanSheets(id, 30_000).catch(() => undefined);
  const q = await getPrisma().quote.findFirst({
    where: { id, ...quoteScope(viewer) },
    include: { lines: { orderBy: { position: "asc" } }, creators: { orderBy: { position: "asc" } }, order: true, projects: true, lead: true, account: true, request: true },
  });
  if (!q) {
    /*
     * IN ANOTHER CRM (Genesis, 2 Nov 2026: "as a super admin, why wasn't I able
     * to see this"): Genesis's owners are switched to the CRM it's in and
     * brought straight back here. Its key present, so lib/db looks everywhere.
     */
    const elsewhere = isSuperAdmin(viewer) && !viewer.workspaceId ? await getPrisma().quote.findFirst({ where: { id, workspaceId: undefined }, select: { workspaceId: true } }) : null;
    if (elsewhere && (elsewhere.workspaceId ?? null) !== (viewer.ws ?? null)) redirect(`/admin/switch?ws=${elsewhere.workspaceId ?? ""}&next=${encodeURIComponent(`/admin/quotes/${id}`)}`);
    notFound();
  }
  const draft = await getPrisma().appSetting.findUnique({ where: { key: `quote-send-draft:${q.id}` } }).then((r) => (r ? (JSON.parse(r.value) as { view: string | null; message: string; deliver: string | null; pdf: boolean; payment: boolean; at: string }) : null)).catch(() => null);
  const [withAccess, candidates, crmName] = await Promise.all([
    peopleWithAccess(q),
    shareCandidates(q.workspaceId),
    q.workspaceId ? workspaces().then((w) => w.find((x) => x.id === q.workspaceId)?.name ?? "this CRM") : "Genesis Media",
  ]);
  /* The client's contact details are confidential: only for the quote's maker, the lead's owner and those given every lead. */
  const showContact = seesQuoteContact(viewer, q);
  /* Creators' numbers and emails, only where this person may see them (lib/crm/creator-privacy). */
  const visible = await contactVisibility(viewer, q, q.creators.map((c) => c.creatorId));
  /* Each creator's latest reach-out from any plan (lib/crm/reachout). */
  const lasts = await lastReaches((q?.creators ?? []).map((c) => c.creatorId));
  const initial: BuilderQuote = {
    id: q.id,
    kind: q.kind,
    title: q.title,
    division: q.division,
    accountId: q.accountId,
    leadId: q.leadId,
    requestId: q.requestId,
    contactName: showContact ? q.contactName : "",
    contactEmail: showContact ? q.contactEmail : "",
    contactPhone: showContact ? q.contactPhone : null,
    ccEmails: showContact ? q.ccEmails : [],
    company: q.company,
    /* The day in India: a UTC date moved "valid until" back a day on save for quotes made early in the morning. */
    expiresAt: q.expiresAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
    notes: q.notes,
    terms: q.terms,
    addGst: q.addGst,
    gstPercent: q.gstPercent,
    igst: q.igst,
    currency: q.currency,
    proposalPlatforms: q.proposalPlatforms,
    proposalProblems: q.proposalProblems,
    proposalObjectives: q.proposalObjectives,
    proposalInfluencers: q.proposalInfluencers,
    proposalTg: q.proposalTg,
    parts: q.parts as BuilderQuote["parts"],
    proposalSections: (Array.isArray(q.proposalSections) ? q.proposalSections : []) as ProposalSection[],
    planColumns: (q.planColumns ?? {}) as PlanColumnsState,
    discount: q.discountPaise / 100,
    lines: q.lines.map((l) => ({ kind: l.kind, productId: l.productId, division: l.division, title: l.title, subtitle: l.subtitle, details: l.details, note: l.note, qty: l.qty, unit: l.unitPaise / 100 })),
    markupPercent: q.markupPercent,
    planBudget: q.planBudget,
    creators: q.creators.map((c) => ({
      creatorId: c.creatorId, name: c.name, handle: c.handle, platform: c.platform, profileUrl: c.profileUrl, followers: c.followers, avgViews: c.avgViews, niches: c.niches, city: c.city, deliverables: c.deliverables,
      fee: rupee(c.feePaise), er: c.engagementRate, reelCost: rupee(c.reelCostPaise), storyCost: rupee(c.storyCostPaise), dlCost: rupee(c.dlCostPaise),
      reelPrice: rupee(c.reelPricePaise), storyPrice: rupee(c.storyPricePaise), dlPrice: rupee(c.dlPricePaise), reachout: c.reachout, phone: visible(c) ? c.phone : null, email: visible(c) ? c.email : null, tier: c.tier, remarks: c.remarks, extra: (c.extra ?? {}) as Record<string, string>, last: c.creatorId ? (lasts[c.creatorId] ?? null) : null,
    })),
  };
  const data = await builderData(seesCreators(viewer) ? creatorScope(viewer) : null, viewer);
  const invoices = await getPrisma().invoice.findMany({ where: { quoteId: q.id, status: { not: "CANCELLED" } }, select: { id: true, number: true }, orderBy: { createdAt: "asc" } });
  const plan = q.kind === "INFLUENCER_PLAN";
  /* Outreach for the plan's creators: their numbers and emails from the influencer database (or the plan's contact line). */
  const hasCreators = q.creators.length > 0;
  const linked = hasCreators ? await getPrisma().creator.findMany({ where: { id: { in: q.creators.map((c) => c.creatorId).filter((x): x is string => Boolean(x)) } }, select: { id: true, phone: true, email: true } }) : [];
  const outreachRows = q.creators.map((c) => {
    const d = linked.find((x) => x.id === c.creatorId);
    const open = visible(c);
    /* The plan row's numbers and emails, else the database's (lib/crm/reachout keeps them the same). */
    return { id: c.id, name: c.name, handle: c.handle, phone: open ? (c.phone || d?.phone || null) : null, email: open ? (c.email || d?.email || null) : null, reachout: c.reachout, last: c.creatorId ? (lasts[c.creatorId] ?? null) : null, canEdit: open };
  });
  const template = hasCreators ? ((await getPrisma().appSetting.findUnique({ where: { key: "outreach-template" } }))?.value ?? DEFAULT_OUTREACH) : "";
  const cities = [...new Set(q.creators.map((c) => c.city).filter(Boolean))] as string[];
  const clientLink = appUrl(`/quote/${q.token}`);
  const drafts = await canDraft(viewer.id);
  /* Every version of this quote: the first, and its revisions R1, R2… */
  const rootId = q.revisionOfId ?? q.id;
  const versions = await getPrisma().quote.findMany({ where: { OR: [{ id: rootId }, { revisionOfId: rootId }], ...quoteScope(viewer) }, orderBy: { revision: "asc" }, select: { id: true, number: true, baseNumber: true, revision: true, status: true, totalPaise: true, createdAt: true, acceptedAt: true } });
  /* What the client has actually approved in this family; a newer draft doesn't change it until accepted (Genesis, 21 Dec 2026). */
  const approved = approvedOf(versions);

  return (
    <>
      <PageHead
        kicker={`${plan ? "Influencer plan" : "Price quote"} ${docRef(q)}`}
        title={q.title}
        sub={<>{q.account ? <Link href={`/admin/accounts/${q.account.id}`} className="crm-link">{q.account.name}</Link> : (q.company ?? (showContact ? q.contactName : "Client"))} · {moneyIn(q.totalPaise, q.currency)}{q.currency !== "INR" ? " · no GST (export)" : ""}{q.lead && showContact && <> · lead <Link href={`/admin/leads/${q.lead.id}`} className="crm-link">{q.lead.name}</Link></>}{q.request && <> · request <Link href={`/admin/requests/${q.request.id}`} className="crm-link">{q.request.title}</Link></>}</>}
      >
        <Status value={QUOTE_STATUS[q.status]} />
        {/* History and the quote's actions, as an icon and a dropdown (Genesis, 3 Nov 2026). */}
        <Menu title="History" icon={<History className="size-4" aria-hidden />} width="w-80">
          <p className="px-3 pt-2 text-[0.75rem] font-semibold uppercase tracking-[0.12em] text-faint">History</p>
          <ul className="space-y-1.5 px-3 py-2 text-[0.875rem]">
            <li className="text-ash">Created {dateTime(q.createdAt)}</li>
            {q.sentAt && <li className="text-bone">Sent {dateTime(q.sentAt)}</li>}
            {q.viewedAt && <li className="text-bone">Opened by the client {dateTime(q.viewedAt)}</li>}
            {q.acceptedAt && <li className="text-bone">Accepted {dateTime(q.acceptedAt)} · {q.acceptedBy}</li>}
            {q.order && <li className="text-bone">Order <Link className="crm-link" href={`/admin/billing/${q.order.id}`}>{q.order.reference}</Link> · {q.order.status.toLowerCase()}</li>}
            {q.projects.map((p) => <li key={p.id} className="text-bone">Project <Link className="crm-link" href={`/admin/projects/${p.id}`}>{projectRef(p.number)} · {p.name}</Link></li>)}
          </ul>
          <Link href={`/admin/quotes/${q.id}/history`} className={menuItem}><History className="size-4 text-ash" aria-hidden /> Every change, field by field →</Link>
        </Menu>
        {/* Like the invoice (Genesis, 17 Nov 2026): Share on its own, More actions, then Send via email. */}
        <ShareDialog quoteId={q.id} title={q.title} viewerId={viewer.id} link={appUrl(`/admin/quotes/${q.id}`)} crm={crmName} people={withAccess} candidates={candidates} />
        <Menu label="More actions" width="w-72">
            {q.status !== "PAID" && <a href="#edit" className={menuItem}><Pencil className="size-4 text-ash" aria-hidden /> Edit</a>}
            <a href={`/quote/${q.token}`} target="_blank" rel="noopener noreferrer" className={menuItem}><ExternalLink className="size-4 text-ash" aria-hidden /> Client view / PDF</a>

            {/* The invoice from this quote: open it, or make it with the quote's client and lines (Genesis, 22 Oct 2026). */}
            {invoices.length > 0
              ? invoices.map((inv) => <Link key={inv.id} href={`/admin/invoices/${inv.id}`} className={menuItem}><ReceiptText className="size-4 text-ash" aria-hidden /> Invoice {inv.number}</Link>)
              /* CRM invoices are GST tax invoices in rupees: not for a quote in another currency. */
              : (can(viewer, "sales") || can(viewer, "finance")) && q.currency === "INR" && (
                  <form action={invoiceFromQuote}><input type="hidden" name="quoteId" value={q.id} /><button className={menuItem}><ReceiptText className="size-4 text-ash" aria-hidden /> Make the invoice</button></form>
                )}
            {!["ACCEPTED", "PAID"].includes(q.status) && (
              <form action={setQuoteStatus}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="status" value="ACCEPTED" /><button className={menuItem}><CheckCircle2 className="size-4 text-[#16a34a]" aria-hidden /> Client accepted (start project)</button></form>
            )}
            {!["DECLINED", "PAID", "ACCEPTED"].includes(q.status) && (
              <form action={setQuoteStatus}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="status" value="DECLINED" /><button className={menuItem}><XCircle className="size-4 text-ash" aria-hidden /> Client declined</button></form>
            )}
            {/* A revised copy (R1, R2…), saved apart; this version stays as it is. */}
            <form action={reviseQuote}><input type="hidden" name="id" value={q.id} /><button className={menuItem}><GitBranch className="size-4 text-ash" aria-hidden /> {plan ? "Revise plan" : "Revise quote"} (R{(versions.at(-1)?.revision ?? 0) + 1})</button></form>
            <form action={duplicateQuote}><input type="hidden" name="id" value={q.id} /><button className={menuItem}><Copy className="size-4 text-ash" aria-hidden /> Duplicate</button></form>
            {!["ACCEPTED", "PAID"].includes(q.status) && (
              <form action={deleteQuote}><input type="hidden" name="id" value={q.id} /><button className={`${menuItem} !text-[#dc2626]`}><Trash2 className="size-4" aria-hidden /> Delete</button></form>
            )}
        </Menu>
        <a href="#send" className="crm-btn crm-btn-primary crm-btn-sm"><Mail className="size-4" aria-hidden /> Send via email</a>
      </PageHead>
      {approved && approved.id !== q.id && !["ACCEPTED", "PAID"].includes(q.status) && (
        <Notice warn>
          The client approved {docRef(approved)} at {moneyIn(approved.totalPaise, q.currency)}. That stays the approved value until this version is accepted{q.totalPaise !== approved.totalPaise ? ` (it would change by ${q.totalPaise > approved.totalPaise ? "+" : "−"}${moneyIn(Math.abs(q.totalPaise - approved.totalPaise), q.currency)})` : ""}. Invoices already raised won&apos;t change.
        </Notice>
      )}
      {saved && <Notice>Saved as a draft. Check the client view, then send it.{sheetsNote ? ` ${sheetsNote}` : ""}</Notice>}
      {/* The quote first, as the client sees it; the editor opens in a pop-up (Genesis, 17 Nov 2026). */}
      <DocPreview tabs={[{ key: "quote", label: "Client view", src: `/quote/${q.token}`, editLabel: plan ? "Edit plan" : "Edit quote", editor: q.status === "PAID" ? undefined : <QuoteBuilder contactHidden={!showContact} version={q.updatedAt.toISOString()} initial={initial} catalog={data.catalog} terms={data.terms} pool={data.pool} clients={data.clients} sheets={{ ext: q.extSheetId, int: q.intSheetId }} /> }]} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <div id="send" className="scroll-mt-24 min-w-0"><Card title={q.status === "DRAFT" ? "Send to the client" : "Send again"} action={!q.workspaceId ? <DriveButton id={q.id} saved={await archivedPdf(`quote:${q.id}`).catch(() => null)} save={archiveQuoteNow} /> : undefined}>
          <ActionForm action={sendQuoteAction} submit={q.status === "DRAFT" ? "Send quotation email" : "Re-send with the latest changes"} extra={<button name="intent" value="save" data-no-confirm className="crm-btn crm-btn-secondary">Save draft</button>} confirm={showContact ? `Email this ${plan ? "plan" : "quote"} to ${q.contactEmail}?` : `Email this ${plan ? "plan" : "quote"} to the client?`}>
            <input type="hidden" name="id" value={q.id} />
            <Field label="Send" hint="Together, or each part on its own: proposal (platforms, problems, objectives), pricing (lines, totals, terms), influencer plan (the creator list).">
              <Select name="view" required defaultValue={draft?.view ?? "both"} options={[["both", "Everything together (proposal, pricing, influencer plan)"], ["proposal", "Proposal only (no prices)"], ["proposal-plan", "Proposal + influencer list (no prices)"], ["plan", "Influencer plan only (with its prices)"], ["pricing", "Pricing only"]]} />
            </Field>
            <Field label={showContact && q.contactName.trim() ? `Message to ${q.contactName}` : "Message to the client"} hint="Goes above the summary in the email."><MessageBox name="message" defaultValue={draft ? draft.message : plan ? "Here's the influencer plan we've put together, with the creator list and fees. Approve it on the link and we'll start booking." : "Thank you for the brief. Here's our quotation for the scope we discussed."} fill={{ name: showContact ? q.contactName : null, title: q.title }} /></Field>
            {/* By the CRM's email (with the PDF if wanted), or as a draft in the sender's own Gmail (Genesis, 31 Oct 2026). */}
            <Field label="How" hint={drafts ? "A draft goes into your Gmail with the PDF attached; edit it there and send it yourself." : "For Gmail drafts, reconnect Google in My settings once."}>
              <Select name="deliver" required defaultValue={draft?.deliver ?? "email"} options={[["email", "Email it from the CRM"], ["draft", drafts ? "Put a draft in my Gmail to edit and send (PDF attached)" : "Put a draft in my Gmail (reconnect Google first)"]]} />
            </Field>
            <label className="flex items-center gap-2 text-[0.875rem] text-ash">
              <input type="checkbox" name="pdf" defaultChecked={draft?.pdf ?? true} /> Attach the PDF
            </label>
            {/* An agency CRM's quotes have no pay link: it would collect into Genesis's Razorpay. */}
            {!q.workspaceId && (
            <label className="flex items-center gap-2 text-[0.875rem] text-ash">
              <input type="checkbox" name="payment" defaultChecked={Boolean(razorpayKeys()) && (draft?.payment ?? true)} disabled={!razorpayKeys()} /> Include a Razorpay payment link for {moneyIn(q.totalPaise, q.currency)}{q.currency !== "INR" ? " (international cards must be on in Razorpay)" : ""}
              {!razorpayKeys() && <span className="text-faint">(Razorpay keys not set)</span>}
            </label>
            )}
          </ActionForm>
          <p className="mt-3 break-all text-[0.8125rem] text-faint">Client link: {clientLink} · <a className="crm-link" href={`${clientLink}?view=proposal`} target="_blank" rel="noreferrer">proposal only</a> · <a className="crm-link" href={`${clientLink}?view=plan`} target="_blank" rel="noreferrer">influencer plan only</a> · <a className="crm-link" href={`${clientLink}?view=pricing`} target="_blank" rel="noreferrer">pricing only</a></p>
          {q.paymentUrl && <p className="break-all text-[0.8125rem] text-faint">Payment link: {q.paymentUrl}</p>}
          {draft && <p className="mt-2 text-[0.8125rem] text-faint">Draft saved {dateTime(new Date(draft.at))}.</p>}
        </Card></div>
        {/* WhatsApp or your own email, beside the send card (Genesis, 3 Nov 2026: "can fit into this section"). */}
        <Card title="Or share it on WhatsApp / email">
            <ShareBox
              subject={`${plan ? "Influencer plan" : "Quotation"} ${docRef(q)} · ${q.title}`}
              phone={showContact ? q.contactPhone : null}
              text={`Hi${showContact && q.contactName ? ` ${q.contactName.split(" ")[0]}` : ""},\n\nHere's our ${plan ? "influencer plan" : "quotation"} for ${q.title}:\n${clientLink}${q.paymentUrl ? `\n\nPay securely: ${q.paymentUrl}` : ""}\n\nBest,\n${viewer.name ?? "Genesis Media"}${viewer.title ? `\n${viewer.title}` : ""}${q.workspaceId ? "" : "\ngenesismedia.co"}`}
            />
        </Card>
        {versions.length > 1 && (
          <Card title="Versions">
            <ul className="space-y-1.5 text-[0.9375rem]">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {v.id === q.id ? <span className="font-medium text-bone">{docRef(v)} · this one</span> : <Link href={`/admin/quotes/${v.id}`} className="crm-link">{docRef(v)}</Link>}
                  <span className="text-ash">{v.revision ? `Revision ${v.revision}` : "First version"} · {moneyIn(v.totalPaise, q.currency)} · {dateTime(v.createdAt)}</span>
                  <Status value={QUOTE_STATUS[v.status]} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {/*
        GET COSTING, full width. It sat in a grid beside a Google Sheets card that
        repeated the builder's Export menu, and its table pushed a phone's page to
        820px wide (Genesis, 13 Oct 2026: "fix the UI/UX problems").
      */}
      {hasCreators && (
        <Card title="Get costing from the creators" className="min-w-0">
          <OutreachPanel
            rows={outreachRows}
            template={template}
            fields={{
              campaign: `${q.company ?? "brand"} campaign`,
              audience: "",
              cities: cities.length > 1 ? `${cities.slice(0, -1).join(", ")} and ${cities.at(-1)}` : (cities[0] ?? ""),
              deliverables: DEFAULT_DELIVERABLES,
              sender: viewer.name ?? "Genesis Media",
              senderTitle: viewer.title ?? "",
            }}
          />
        </Card>
      )}

      {q.status === "PAID" && <Notice>This quote is paid, so it can&apos;t change. Duplicate it to quote again.</Notice>}
    </>
  );
}
