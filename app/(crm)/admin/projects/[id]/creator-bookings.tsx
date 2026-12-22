import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Field, Notice, Select } from "@/components/crm/ui";
import { bookCreator, bookFromPlan, moveCreatorBooking, replaceCreator, saveBookingTerms, saveCreatorDeliverable } from "@/app/(crm)/admin/actions/creator-bookings";
import { planRows, projectCost } from "@/lib/crm/bookings";
import { money } from "@/lib/crm/catalog";
import { ENGAGEMENTS, canMove, confirmBlockers, deliverableDone, rightsEnd } from "@/lib/crm/creator-rules";
import { istDay } from "@/lib/crm/schedule";
import { creatorScope } from "@/lib/crm/scope";
import type { Viewer } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

/**
 * Creator bookings on a project (Genesis, 21 Dec 2026, module 12A). Separate
 * from the shortlist above: booking, production and settlement each have
 * their own state. Staff-only: fees, client prices and margins never reach
 * the portal from here.
 */

const TONE: Record<string, "good" | "warn" | "bad" | "info" | "muted"> = { DRAFT: "muted", INVITED: "info", NEGOTIATING: "info", CONFIRMED: "good", DECLINED: "bad", CANCELLED: "bad", REPLACED: "muted" };
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");
const ENG = Object.entries(ENGAGEMENTS).map(([k, v]) => [k, v.label] as const);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const show = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

export async function CreatorBookings({ projectId, quoteId, viewer }: { projectId: string; quoteId: string | null; viewer: Viewer }) {
  const prisma = getPrisma(null);
  const today = istDay(new Date());
  const [bookings, pool, agencies, cost, plan] = await Promise.all([
    prisma.creatorAssignment.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, include: { creator: { select: { name: true, handle: true } }, payee: { select: { name: true } }, deliverables: { orderBy: { createdAt: "asc" } } } }),
    getPrisma().creator.findMany({ where: creatorScope(viewer), orderBy: { name: "asc" }, select: { id: true, name: true, handle: true }, take: 500 }),
    prisma.account.findMany({ where: { kind: "VENDOR" }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 300 }),
    projectCost(projectId),
    quoteId ? planRows(quoteId).catch(() => null) : null,
  ]);
  const drafted = new Set(bookings.map((b) => b.importKey));
  const planOpen = plan && ["ACCEPTED", "PAID"].includes(plan.quote.status) && plan.rows.length > 0;
  const creators = pool.map((c) => [c.id, `${c.name} · @${c.handle}`] as const);
  const margin = cost.creatorClientPrice ? (cost.creatorClientPrice - cost.creators.forecast) / cost.creatorClientPrice : null;

  return (
    <div id="bookings" className="scroll-mt-24">
      <Card title="Creator bookings" action={<span className="text-[0.8125rem] text-ash">{bookings.filter((b) => b.booking === "CONFIRMED").length} confirmed · {money(cost.creators.actual)} actual · {money(cost.creators.committed)} committed</span>}>
        <p className="text-[0.8125rem] text-ash">
          A shortlist isn&apos;t a booking. Bookings start as drafts; nothing is sent to anyone from here.
          {cost.creatorClientPrice ? ` Client price ${money(cost.creatorClientPrice)} · creator margin ${margin === null ? "—" : `${Math.round(margin * 100)}%`} (staff only).` : ""}
        </p>
        {cost.missingFees > 0 && <Notice warn>{cost.missingFees} booking{cost.missingFees > 1 ? "s have" : " has"} no fee yet — the project cost is incomplete, not zero.</Notice>}

        {bookings.length > 0 && (
          <ul className="mt-3 space-y-2">
            {bookings.map((b) => {
              const blockers = ["INVITED", "NEGOTIATING"].includes(b.booking) ? confirmBlockers({ ...b, consentExpiry: iso(b.consentExpiry) || null }, today) : [];
              const end = rightsEnd(iso(b.rightsStart) || null, b.rightsMonths);
              const moves = (["INVITED", "NEGOTIATING", "CONFIRMED", "DECLINED", "CANCELLED"] as const).filter((t) => canMove(b.booking, t));
              return (
                <li key={b.id}>
                  <details className="rounded-xl bg-[var(--hover-wash)] px-3 py-2">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="text-bone">
                        {b.creator.name} <span className="text-[0.8125rem] text-ash">@{b.creator.handle} · {ENGAGEMENTS[b.engagement as keyof typeof ENGAGEMENTS]?.label ?? b.engagement}{b.payee ? ` · via ${b.payee.name}` : ""}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-ash">
                        {b.feePaise === null ? (b.engagement === "BARTER" ? "Barter" : <span className="text-[var(--warn,#f5b84b)]">No fee</span>) : money(b.feePaise)}
                        <Badge tone={TONE[b.booking] ?? "muted"}>{label(b.booking)}</Badge>
                        <Badge tone="muted">{label(b.settlement)}</Badge>
                      </span>
                    </summary>

                    {blockers.length > 0 && <p className="mt-2 text-[0.8125rem] text-ash">Before confirming: {blockers.join(" ")}</p>}
                    {b.endReason && <p className="mt-2 text-[0.8125rem] text-ash">Reason: {b.endReason}{b.earnedPaise ? ` · ${money(b.earnedPaise)} still owed` : ""}</p>}
                    {b.engagement === "AI_AVATAR" && b.consentExpiry && iso(b.consentExpiry) < today && <Notice warn>Likeness consent expired on {show(iso(b.consentExpiry))}. Don&apos;t use or reuse this avatar.</Notice>}

                    {moves.length > 0 && (
                      <ActionForm action={moveCreatorBooking} submit="Update" className="mt-3" inline>
                        <input type="hidden" name="id" value={b.id} />
                        <Select name="to" options={moves.map((t) => [t, label(t)] as const)} placeholder="What happened?" />
                        <input name="note" className="crm-input" placeholder="Note (needed for declined or cancelled)" />
                      </ActionForm>
                    )}

                    <details className="mt-3">
                      <summary className="cursor-pointer text-[0.875rem] text-bone">Terms{end ? ` · rights until ${show(end)}` : ""}</summary>
                      <ActionForm action={saveBookingTerms} submit="Save terms" className="mt-2">
                        <input type="hidden" name="id" value={b.id} />
                        <div className="grid gap-2 sm:grid-cols-3">
                          <Field label="Availability"><Select name="availability" defaultValue={b.availability} options={[["UNKNOWN", "Not checked"], ["AVAILABLE", "Available"], ["UNAVAILABLE", "Not available"]]} /></Field>
                          <Field label="Fee to creator (₹)" hint="Blank means not agreed — never zero."><input name="fee" defaultValue={b.feePaise === null ? "" : b.feePaise / 100} className="crm-input" /></Field>
                          <Field label="Client price (₹)"><input name="price" defaultValue={b.clientPricePaise === null ? "" : b.clientPricePaise / 100} className="crm-input" /></Field>
                          {b.engagement === "BARTER" && <Field label="Exchanged (barter)"><input name="barter" defaultValue={b.barterItem ?? ""} className="crm-input" /></Field>}
                          {b.engagement === "AFFILIATE" && (
                            <>
                              <Field label="Commission %"><input name="commission" defaultValue={b.commissionPercent ?? ""} className="crm-input" /></Field>
                              <Field label="Sales (₹)"><input name="sales" defaultValue={b.salesPaise === null ? "" : b.salesPaise / 100} className="crm-input" /></Field>
                              <Field label="Returns (₹)"><input name="returns" defaultValue={b.returnsPaise === null ? "" : b.returnsPaise / 100} className="crm-input" /></Field>
                            </>
                          )}
                          <Field label="Usage channels" hint="Comma-separated, e.g. Meta ads, Website"><input name="channels" defaultValue={b.rightsChannels.join(", ")} className="crm-input" /></Field>
                          <Field label="Rights start"><input name="rightsStart" type="date" defaultValue={iso(b.rightsStart)} className="crm-input" /></Field>
                          <Field label="Rights (months)"><input name="months" type="number" min={1} defaultValue={b.rightsMonths ?? ""} className="crm-input" /></Field>
                          <Field label="Territory"><input name="territory" defaultValue={b.rightsTerritory ?? ""} className="crm-input" placeholder="India" /></Field>
                          <Field label="Starts when"><input name="trigger" defaultValue={b.rightsTrigger ?? ""} className="crm-input" placeholder="First publish" /></Field>
                          <Field label="Exclusivity"><input name="exclusivity" defaultValue={b.exclusivity ?? ""} className="crm-input" placeholder="No competing skincare, 30 days" /></Field>
                          {b.engagement === "AI_AVATAR" && (
                            <>
                              <Field label="Consent evidence"><input name="consent" defaultValue={b.consentEvidence ?? ""} className="crm-input" placeholder="Link to the signed release" /></Field>
                              <Field label="Consent ends"><input name="consentExpiry" type="date" defaultValue={iso(b.consentExpiry)} className="crm-input" /></Field>
                            </>
                          )}
                          {b.booking === "CONFIRMED" && <Field label="Why the fee changed" hint="Needed only if you change a confirmed fee"><input name="changeNote" className="crm-input" /></Field>}
                        </div>
                        <Field label="Terms"><textarea name="terms" defaultValue={b.terms ?? ""} rows={2} className="crm-input" /></Field>
                        <span className="flex flex-wrap gap-4 text-[0.8125rem] text-ash">
                          <label className="flex items-center gap-2"><input type="checkbox" name="brandApproved" defaultChecked={b.brandApproved} /> Brand approved this creator</label>
                          <label className="flex items-center gap-2"><input type="checkbox" name="conflict" defaultChecked={b.conflict} /> Exclusivity conflict to clear</label>
                        </span>
                      </ActionForm>
                    </details>

                    <div className="mt-3 space-y-2">
                      {b.deliverables.map((d) => {
                        const st = deliverableDone({ ...d, liveVerifiedAt: d.liveVerifiedAt?.toISOString() ?? null, attendedAt: d.attendedAt?.toISOString() ?? null, handedOverAt: d.handedOverAt?.toISOString() ?? null });
                        return (
                          <details key={d.id} className="rounded-lg border border-[var(--glass-border)] px-3 py-2">
                            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-[0.875rem] [&::-webkit-details-marker]:hidden">
                              <span className="text-bone">{d.title}</span>
                              {st.done ? <Badge tone="good">Done</Badge> : <span className="text-[0.75rem] text-ash">Needs {st.missing.join(", ")}</span>}
                            </summary>
                            <ActionForm action={saveCreatorDeliverable} submit="Save" className="mt-2">
                              <input type="hidden" name="id" value={d.id} />
                              <div className="grid gap-2 sm:grid-cols-3">
                                <Field label="Status"><Select name="status" defaultValue={d.status} options={[["TODO", "To do"], ["SUBMITTED", "Submitted"], ["CHANGES", "Changes asked"], ["APPROVED", "Approved"], ["DONE", "Done"]]} /></Field>
                                <Field label="File link"><input name="fileUrl" type="url" defaultValue={d.fileUrl ?? ""} className="crm-input" /></Field>
                                {(d.needsPost || d.needsLiveLink) && <Field label="Live post link"><input name="liveUrl" type="url" defaultValue={d.liveUrl ?? ""} className="crm-input" /></Field>}
                                {d.needsPost && <Field label="Views"><input name="views" defaultValue={(d.metrics as { views?: number } | null)?.views ?? ""} className="crm-input" /></Field>}
                              </div>
                              <span className="flex flex-wrap gap-4 text-[0.8125rem] text-ash">
                                {(d.needsPost || d.needsLiveLink) && <label className="flex items-center gap-2"><input type="checkbox" name="liveVerified" defaultChecked={Boolean(d.liveVerifiedAt)} /> I opened the live link and it&apos;s right</label>}
                                {d.needsTag && <label className="flex items-center gap-2"><input type="checkbox" name="tagVerified" defaultChecked={d.tagVerified} /> Required tag is there</label>}
                                {d.needsAttendance && <label className="flex items-center gap-2"><input type="checkbox" name="attended" defaultChecked={Boolean(d.attendedAt)} /> Attended</label>}
                                {!d.needsPost && !d.needsAttendance && <label className="flex items-center gap-2"><input type="checkbox" name="handedOver" defaultChecked={Boolean(d.handedOverAt)} /> Files handed over</label>}
                              </span>
                            </ActionForm>
                          </details>
                        );
                      })}
                    </div>

                    {canMove(b.booking, "REPLACED") && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-[0.875rem] text-ash">Replace this creator</summary>
                        <ActionForm action={replaceCreator} submit="Replace" confirm="Replace this creator? Their history and any earned fee stay; open work moves to a new draft." className="mt-2">
                          <input type="hidden" name="id" value={b.id} />
                          <div className="grid gap-2 sm:grid-cols-3">
                            <Field label="Replaced by"><Select name="creatorId" required options={creators.filter(([id]) => id !== b.creatorId)} placeholder="Choose a creator" /></Field>
                            <Field label="Earned or cancellation fee (₹)" hint="What we still owe them"><input name="earned" className="crm-input" defaultValue="0" /></Field>
                            <Field label="Why"><input name="reason" required className="crm-input" /></Field>
                          </div>
                        </ActionForm>
                      </details>
                    )}
                  </details>
                </li>
              );
            })}
          </ul>
        )}

        {planOpen && (
          <details className="mt-4 border-t border-[var(--glass-border)] pt-4">
            <summary className="cursor-pointer text-[0.9375rem] text-bone">＋ Draft bookings from the approved plan (R{plan.quote.revision})</summary>
            <ActionForm action={bookFromPlan} submit="Draft selected" className="mt-3">
              <input type="hidden" name="projectId" value={projectId} />
              <input type="hidden" name="quoteId" value={plan.quote.id} />
              <Field label="Engagement"><Select name="engagement" defaultValue="INFLUENCER" options={ENG} /></Field>
              <ul className="max-h-72 space-y-1 overflow-y-auto">
                {plan.rows.map((r) => {
                  const there = drafted.has(`plan:${plan.rootId}:${r.lineId}`);
                  return (
                    <li key={r.lineId}>
                      <label className="flex items-center gap-2 text-[0.875rem] text-ash">
                        <input type="checkbox" name="line" value={r.lineId} disabled={there} defaultChecked={!there} />
                        <span className="text-bone">{r.name}</span> @{r.handle} · {r.feePaise === null ? "no fee" : money(r.feePaise)}
                        {!r.creatorId && <Badge tone="warn">Not in the database</Badge>}
                        {there && <Badge tone="muted">Drafted</Badge>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </ActionForm>
          </details>
        )}

        <details className="mt-4 border-t border-[var(--glass-border)] pt-4">
          <summary className="cursor-pointer text-[0.9375rem] text-bone">＋ Book a creator directly</summary>
          {creators.length === 0 ? (
            <p className="mt-2 text-ash">No creators in the database yet.</p>
          ) : (
            <ActionForm action={bookCreator} submit="Add draft booking" className="mt-3">
              <input type="hidden" name="projectId" value={projectId} />
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Creator"><Select name="creatorId" required options={creators} placeholder="Choose" /></Field>
                <Field label="Engagement"><Select name="engagement" required defaultValue="UGC" options={ENG} /></Field>
                <Field label="Billed by" hint="Leave empty if the creator bills us"><Select name="payeeAccountId" options={agencies.map((a) => [a.id, a.name] as const)} placeholder="The creator" /></Field>
                <Field label="Fee to creator (₹)"><input name="fee" className="crm-input" placeholder="Blank = not agreed" /></Field>
                <Field label="Client price (₹)"><input name="price" className="crm-input" /></Field>
              </div>
            </ActionForm>
          )}
        </details>
      </Card>
    </div>
  );
}
