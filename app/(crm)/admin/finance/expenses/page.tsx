import { AlertTriangle, Paperclip } from "lucide-react";
import Link from "next/link";

import { ActionForm } from "@/components/crm/action-form";
import { Drawer } from "@/components/crm/drawer";
import { Badge, Empty, Field, PageHead, Select, type Tone } from "@/components/crm/ui";
import { money, todayIst } from "@/lib/crm/catalog";
import { CLAIM_CATEGORIES, STAGES, duplicatesOf, employeeFor, settleDirectClaims, statusLabel } from "@/lib/crm/claims";
import { DIVISIONS, divisionLabel } from "@/lib/crm/finance-calc";
import { type Claim, listClaims, listEmployees } from "@/lib/crm/payroll-store";
import { receiptUrl } from "@/lib/crm/receipts";
import { can, requireStaff } from "@/lib/crm/session";

import { approveClaims, commentOnClaim, reviewClaim, saveClaimForm, withdrawClaim } from "../../actions/claims";

export const metadata = { title: "Expenses" };

const TONE: Record<string, Tone> = { draft: "muted", pending: "warn", changes: "warn", approved: "info", posted: "info", rejected: "bad", paid: "good" };
const CAT = Object.fromEntries(CLAIM_CATEGORIES) as Record<string, string>;
const fmtDay = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtAt = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const ACTION: Record<string, string> = { created: "Drafted", submitted: "Submitted", resubmitted: "Resubmitted", edited: "Edited", changes: "Asked for changes", approved: "Approved", rejected: "Rejected", posted: "Posted", paid: "Paid", comment: "Comment", receipt: "Attached a receipt", reopened: "Reopened" };

function ClaimForm({ claim, people, finance, defaultPerson }: { claim?: Claim; people: { id: string; name: string }[]; finance: boolean; defaultPerson?: string }) {
  return (
    <ActionForm action={saveClaimForm} submit="Submit for approval" reset={!claim} extra={<button name="intent" value="draft" data-no-confirm className="crm-btn crm-btn-secondary">Save draft</button>}>
      <input type="hidden" name="intent" value="submit" />
      {claim && <input type="hidden" name="id" value={claim.id} />}
      {finance && <Field label="Whose claim"><Select name="employeeId" options={people.map((p) => [p.id, p.name] as const)} defaultValue={claim?.employeeId ?? defaultPerson} required /></Field>}
      <Field label="What for"><input name="what" required defaultValue={claim?.what} className="crm-input w-full" placeholder="Cab to the client shoot" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (₹)"><input name="amount" inputMode="decimal" required defaultValue={claim ? String(claim.amount / 100) : ""} className="crm-input w-full" /></Field>
        <Field label="Date"><input type="date" name="date" required max={todayIst()} defaultValue={claim?.date ?? todayIst()} className="crm-input w-full" /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category"><Select name="category" options={CLAIM_CATEGORIES} defaultValue={claim?.category ?? "TRAVEL"} /></Field>
        <Field label="Business"><Select name="division" options={DIVISIONS.filter((d) => d.key !== "SHARED").map((d) => [d.key, d.label] as const)} defaultValue={claim?.division ?? "MEDIA"} /></Field>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="crm-label">Paid by</legend>
        <label className="flex items-center gap-2 text-[0.875rem]"><input type="radio" name="paidBy" value="employee" defaultChecked={claim?.paidBy !== "company"} /> Me (pay me back)</label>
        <label className="flex items-center gap-2 text-[0.875rem]"><input type="radio" name="paidBy" value="company" defaultChecked={claim?.paidBy === "company"} /> Company card or account (nothing to pay back)</label>
      </fieldset>
      <Field label="Pay me back" hint="Ignored when the company paid."><Select name="via" options={[["payroll", "With my next salary"], ["direct", "Directly, before payday"]]} defaultValue={claim?.via ?? "payroll"} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Client (optional)"><input name="client" defaultValue={claim?.client} className="crm-input w-full" /></Field>
        <label className="mt-7 flex items-center gap-2 text-[0.875rem] text-ash"><input type="checkbox" name="billable" defaultChecked={claim?.billable} /> Bill it to the client</label>
      </div>
      <Field label="Note"><textarea name="note" rows={2} defaultValue={claim?.note} className="crm-input w-full" /></Field>
      <p className="text-[0.75rem] text-faint">Attach the receipt photo or PDF once it&apos;s saved.</p>
    </ActionForm>
  );
}

/**
 * EXPENSES (Genesis, 21 Dec 2026, the Odoo way): your claims, and for finance
 * the ones waiting on a decision, with the receipt beside the claim.
 */
export default async function Expenses({ searchParams }: { searchParams: Promise<{ view?: string; id?: string; s?: string; p?: string; m?: string; add?: string; note?: string }> }) {
  const viewer = await requireStaff();
  const finance = can(viewer, "finance");
  const sp = await searchParams;
  await settleDirectClaims();
  const [claims, people, me] = await Promise.all([listClaims(), listEmployees(), employeeFor(viewer.email)]);
  const mine = (c: Claim) => c.byUserId === viewer.id || (me ? c.employeeId === me.id : false);
  const view = finance ? (sp.view === "mine" ? "mine" : sp.view === "all" ? "all" : "approvals") : "mine";
  const visible = finance ? claims : claims.filter(mine);
  const name = new Map(people.map((p) => [p.id, p.name]));
  let rows = view === "mine" ? visible.filter(mine) : view === "approvals" ? visible.filter((c) => c.status === "pending") : visible;
  if (sp.s) rows = rows.filter((c) => c.status === sp.s);
  if (sp.p) rows = rows.filter((c) => c.employeeId === sp.p);
  if (sp.m) rows = rows.filter((c) => c.date.startsWith(sp.m!));
  rows = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const selected = sp.id ? visible.find((c) => c.id === sp.id) : undefined;
  const waiting = claims.filter((c) => c.status === "pending");
  const sum = (xs: Claim[]) => xs.reduce((n, c) => n + c.amount, 0);
  const link = (o: Record<string, string | undefined>) => `/admin/finance/expenses?${new URLSearchParams(Object.entries({ view, s: sp.s, p: sp.p, m: sp.m, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const activePeople = people.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }));

  return (
    <div className="space-y-6">
      <PageHead kicker="Finance" title="Expenses" sub={finance ? "Claims to review, and anything spent on the company's behalf." : "What you've spent for work, and where each claim is."}>
        <Drawer label="New claim" title="New expense claim" tone="primary" open={sp.add === "1"}>
          {finance || me ? <ClaimForm people={activePeople} finance={finance} defaultPerson={me?.id} /> : <p className="text-[0.875rem] text-ash">You&apos;re not in People yet. Ask finance to add you with your work email, then you can file claims here.</p>}
        </Drawer>
      </PageHead>
      {sp.note && <p className="rounded-xl bg-[var(--hover-wash)] px-4 py-2.5 text-[0.875rem] text-bone" role="status">{sp.note}</p>}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["To review", money(sum(waiting)), `${waiting.length} submitted`, link({ view: "approvals", s: undefined })],
          ["On next payroll", money(sum(visible.filter((c) => c.status === "approved" && c.via !== "direct" && c.paidBy !== "company"))), "approved", link({ view: "all", s: "approved" })],
          ["Awaiting payment", money(sum(visible.filter((c) => c.status === "posted"))), "direct reimbursements", link({ view: "all", s: "posted" })],
          ["Paid this month", money(sum(visible.filter((c) => c.status === "paid" && (c.log?.at(-1)?.at ?? c.at).slice(0, 7) === todayIst().slice(0, 7)))), "", link({ view: "all", s: "paid" })],
        ].filter((_, i) => finance || i > 0).map(([l, v, h, href]) => (
          <Link key={l} href={href!} className="crm-card block px-5 py-4 hover:bg-[var(--crm-card-hover)]">
            <dt className="text-[0.8125rem] text-ash">{l}</dt>
            <dd className="mt-2 text-[1.5rem] tabular-nums text-bone">{v}</dd>
            {h && <p className="text-[0.75rem] text-faint">{h}</p>}
          </Link>
        ))}
      </dl>

      {finance && (
        <nav className="flex flex-wrap gap-2" aria-label="Claim views">
          {([["approvals", `To review (${waiting.filter((c) => c.byUserId !== viewer.id).length})`], ["mine", "My expenses"], ["all", "All claims"]] as const).map(([k, l]) => (
            <Link key={k} href={`/admin/finance/expenses?view=${k}`} aria-current={view === k ? "page" : undefined} className={`crm-btn crm-btn-sm ${view === k ? "crm-btn-primary" : "crm-btn-secondary"}`}>{l}</Link>
          ))}
        </nav>
      )}

      <form className="flex flex-wrap items-end gap-2" action="/admin/finance/expenses">
        <input type="hidden" name="view" value={view} />
        {view !== "approvals" && (
          <select name="s" defaultValue={sp.s ?? ""} className="crm-input w-44" aria-label="Status">
            <option value="">Any status</option>
            {[["draft", "Draft"], ["pending", "Submitted"], ["changes", "Changes asked"], ["approved", "Approved"], ["posted", "Awaiting payment"], ["paid", "Paid"], ["rejected", "Rejected"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        )}
        {finance && (
          <select name="p" defaultValue={sp.p ?? ""} className="crm-input w-48" aria-label="Person">
            <option value="">Everyone</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <input type="month" name="m" defaultValue={sp.m} className="crm-input w-40" aria-label="Month" />
        <button className="crm-btn crm-btn-sm crm-btn-secondary">Filter</button>
      </form>

      <div className={`grid gap-5 ${selected ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" : ""}`}>
        <section>
          {rows.length ? (
            <ActionForm action={approveClaims} submit={view === "approvals" ? "Approve ticked" : ""} className={view === "approvals" ? "" : "[&>div:last-child]:hidden"} confirm="Approve the ticked claims?">
              <ul className="crm-card divide-y divide-[var(--glass-border)]">
                {rows.map((c) => {
                  const dup = duplicatesOf(c, claims);
                  const own = c.byUserId === viewer.id;
                  return (
                    <li key={c.id} className={`flex items-center gap-3 px-4 py-3 ${selected?.id === c.id ? "bg-[var(--hover-wash)]" : ""}`}>
                      {view === "approvals" && <input type="checkbox" name="ids" value={c.id} disabled={own} aria-label={`Select ${c.what}`} title={own ? "Your own claim: someone else approves it" : undefined} />}
                      <Link href={link({ id: c.id })} className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-bone">{c.what}</span>
                          <span className="block truncate text-[0.75rem] text-ash">
                            {finance ? `${name.get(c.employeeId) ?? "—"} · ` : ""}{fmtDay(c.date)} · {CAT[c.category ?? ""] ?? c.category ?? "Other"}{c.paidBy === "company" ? " · company paid" : ""}
                            {c.receipt ? <Paperclip className="ml-1 inline size-3" aria-label="Has a receipt" /> : null}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className="font-semibold tabular-nums text-bone">{money(c.amount)}</span>
                          <span className="flex items-center gap-1">{dup.length > 0 && <Badge tone="bad">Possible duplicate</Badge>}<Badge tone={TONE[c.status] ?? "muted"}>{statusLabel(c)}</Badge></span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </ActionForm>
          ) : (
            <Empty>{view === "approvals" ? "Nothing waiting for approval." : "No claims yet. Spent money for work? Add a claim with its receipt."}</Empty>
          )}
        </section>

        {selected && (
          <section className="crm-card space-y-5 px-5 py-5" aria-label="Claim">
            {/* The claim's road, as in Odoo. */}
            <ol className="flex flex-wrap gap-1 text-[0.75rem] font-semibold">
              {(selected.status === "rejected" ? [["rejected", "Rejected"]] : selected.status === "changes" ? [["draft", "Draft"], ["changes", "Changes asked"], ["pending", "Submitted"], ["approved", "Approved"], ["paid", "Paid"]] : STAGES.filter(([k]) => !(k === "posted" && (selected.via !== "direct" || selected.paidBy === "company")))).map(([k, l], i, all) => {
                const order = all.map(([x]) => x);
                const at = order.indexOf(selected.status === "approved" && selected.via !== "direct" ? "approved" : selected.status);
                const reached = i <= at;
                return <li key={k} className={`rounded-full px-3 py-1 ${i === at ? "bg-bone text-[var(--crm-bg)]" : reached ? "bg-[var(--hover-wash)] text-bone" : "text-faint"}`}>{l}</li>;
              })}
            </ol>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-faint">{finance ? name.get(selected.employeeId) : "Your claim"}</p>
                <h2 className="mt-1 text-[1.375rem] font-semibold text-bone">{selected.what}</h2>
              </div>
              <p className="text-[1.75rem] font-semibold tabular-nums text-bone">{money(selected.amount)}</p>
            </div>
            {duplicatesOf(selected, claims).length > 0 && (
              <p className="flex gap-2 rounded-xl bg-[#e5484d]/10 px-4 py-2.5 text-[0.8125rem] text-bone"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#e5484d]" aria-hidden /> Same person, same amount within 3 days: {duplicatesOf(selected, claims).map((d) => <Link key={d.id} href={link({ id: d.id })} className="underline">{d.what} ({fmtDay(d.date)})</Link>)}</p>
            )}
            <div className="grid gap-5 md:grid-cols-2">
              <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2 text-[0.875rem]">
                <dt className="text-ash">Date</dt><dd className="text-bone">{fmtDay(selected.date)}</dd>
                <dt className="text-ash">Category</dt><dd className="text-bone">{CAT[selected.category ?? ""] ?? selected.category ?? "Other"}</dd>
                <dt className="text-ash">Paid by</dt><dd className="text-bone">{selected.paidBy === "company" ? "Company (no reimbursement)" : "Employee"}</dd>
                {selected.paidBy !== "company" && <><dt className="text-ash">Paid back</dt><dd className="text-bone">{selected.via === "direct" ? "Directly" : "With salary"}{selected.month ? ` · ${selected.month} slip` : ""}</dd></>}
                <dt className="text-ash">Business</dt><dd className="text-bone">{selected.division ? divisionLabel(selected.division) : "—"}</dd>
                <dt className="text-ash">Client</dt><dd className="text-bone">{selected.client ?? "—"}{selected.billable ? " · billable" : ""}</dd>
                {selected.note && <><dt className="text-ash">Note</dt><dd className="text-bone">{selected.note}</dd></>}
                <dt className="text-ash">Status</dt><dd><Badge tone={TONE[selected.status] ?? "muted"}>{statusLabel(selected)}</Badge></dd>
              </dl>
              <div>
                {selected.receipt ? (
                  finance ? (
                    selected.receipt.mimeType.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a href={receiptUrl(selected.receipt.id)} target="_blank" rel="noreferrer"><img src={receiptUrl(selected.receipt.id)} alt={`Receipt: ${selected.receipt.name}`} className="max-h-80 w-full rounded-xl border border-[var(--glass-border)] object-contain" /></a>
                    ) : (
                      <iframe src={receiptUrl(selected.receipt.id)} title="Receipt" className="h-80 w-full rounded-xl border border-[var(--glass-border)]" />
                    )
                  ) : <p className="text-[0.875rem] text-ash"><Paperclip className="inline size-4" aria-hidden /> Receipt attached: {selected.receipt.name}</p>
                ) : (
                  <div className="grid h-40 place-items-center rounded-xl border border-dashed border-[var(--glass-border)] text-[0.8125rem] text-ash">No receipt yet</div>
                )}
                {(finance || (selected.byUserId === viewer.id && ["draft", "changes", "pending"].includes(selected.status))) && (
                  <form action="/api/crm/receipts" method="post" encType="multipart/form-data" className="mt-2 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="claimId" value={selected.id} />
                    <input type="hidden" name="back" value={link({ id: selected.id })} />
                    <input type="file" name="file" accept="image/*,application/pdf" capture="environment" required className="max-w-[14rem] text-[0.75rem]" aria-label="Receipt photo or PDF" />
                    <button className="crm-btn crm-btn-sm crm-btn-secondary">{selected.receipt ? "Replace receipt" : "Attach receipt"}</button>
                  </form>
                )}
              </div>
            </div>

            {finance && selected.status === "pending" && (
              selected.byUserId === viewer.id ? (
                <p className="rounded-xl bg-[var(--hover-wash)] px-4 py-2.5 text-[0.8125rem] text-ash">This is your own claim. Someone else in finance approves it.</p>
              ) : (
                <div className="flex flex-wrap items-start gap-2 border-t border-[var(--glass-border)] pt-4">
                  <ActionForm action={reviewClaim} submit="Approve" inline>
                    <input type="hidden" name="id" value={selected.id} />
                    <input type="hidden" name="decision" value="approve" />
                  </ActionForm>
                  <Drawer label="Ask for changes" title="Ask for changes">
                    <ActionForm action={reviewClaim} submit="Send back">
                      <input type="hidden" name="id" value={selected.id} />
                      <input type="hidden" name="decision" value="changes" />
                      <Field label="What needs changing"><textarea name="reason" required rows={3} className="crm-input w-full" placeholder="Please attach the receipt." /></Field>
                    </ActionForm>
                  </Drawer>
                  <Drawer label="Reject" title="Reject this claim">
                    <ActionForm action={reviewClaim} submit="Reject" tone="danger">
                      <input type="hidden" name="id" value={selected.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <Field label="Why"><textarea name="reason" required rows={3} className="crm-input w-full" /></Field>
                    </ActionForm>
                  </Drawer>
                </div>
              )
            )}
            {selected.status === "posted" && finance && <p className="text-[0.875rem] text-ash">Approved for direct payment. <Link href="/admin/finance/payables" className="font-semibold text-bone underline">Pay it from Payables</Link>; it can&apos;t go on a salary slip as well.</p>}
            {selected.status === "approved" && selected.via !== "direct" && selected.paidBy !== "company" && <p className="text-[0.875rem] text-ash">Approved. It&apos;s added when the next salary slip is made, and can&apos;t be paid separately.</p>}

            {(["draft", "changes"].includes(selected.status) && (selected.byUserId === viewer.id || finance)) && (
              <details className="border-t border-[var(--glass-border)] pt-4">
                <summary className="cursor-pointer font-semibold text-bone">{selected.status === "changes" ? "Make the changes and resubmit" : "Edit and submit"}</summary>
                <div className="mt-3"><ClaimForm claim={selected} people={activePeople} finance={finance} /></div>
              </details>
            )}
            {selected.byUserId === viewer.id && ["draft", "changes", "pending"].includes(selected.status) && (
              <ActionForm action={withdrawClaim} submit="Withdraw claim" tone="secondary" confirm="Withdraw and delete this claim?" inline><input type="hidden" name="id" value={selected.id} /></ActionForm>
            )}

            <div className="border-t border-[var(--glass-border)] pt-4">
              <h3 className="text-[0.875rem] font-semibold text-bone">History & comments</h3>
              <ol className="mt-2 space-y-2 text-[0.8125rem]">
                {(selected.log ?? []).map((e, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 text-faint tabular-nums">{fmtAt(e.at)}</span>
                    <span className="text-ash"><strong className="text-bone">{e.byName ?? (e.by === "system" ? "Finance" : "Someone")}</strong> · {ACTION[e.action] ?? e.action}{e.text ? <span className="block text-bone">“{e.text}”</span> : null}</span>
                  </li>
                ))}
                {!selected.log?.length && <li className="text-ash">Filed {fmtAt(selected.at)}.</li>}
              </ol>
              <ActionForm action={commentOnClaim} submit="Comment" reset inline className="mt-3">
                <input type="hidden" name="id" value={selected.id} />
                <input name="text" required placeholder="Add a comment" className="crm-input min-w-0 flex-1" aria-label="Comment" />
              </ActionForm>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
