import Link from "next/link";

import { Drawer } from "@/components/crm/drawer";
import { Badge, Empty, PageHead } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { DIVISIONS, type Division, divisionLabel, forDivision, outstanding } from "@/lib/crm/finance-calc";
import { financeViewer } from "@/lib/crm/finance-book";
import { financeSnapshot } from "@/lib/crm/finance-store";

import { CancelDueForm, CreditForm, DueForm, ExpectedForm, PayForm, ReverseCreditForm } from "./forms";
import { AGE_BUCKETS, ageBucket } from "@/lib/crm/schedule";
import { getPrisma } from "@/lib/db";

const KIND: Record<string, string> = { SALARY: "Salary", RENT: "Rent", CREATOR: "Creator", VENDOR: "Vendor", SOFTWARE: "Software", CLIENT: "Client", CLAIM: "Reimbursement", DEPOSIT: "Deposit", COMMISSION: "Commission", TAX: "Tax", OTHER: "Other" };
const SOURCE: Record<string, [string, (id: string) => string | null]> = {
  invoice: ["Invoice", (id) => `/admin/invoices/${id}`],
  "vendor-invoice": ["Vendor bill", () => "/admin/payouts"],
  "partner-bill": ["Creator bill", () => "/admin/creator-bills"],
  commission: ["Commission", () => "/admin/payouts"],
  subscription: ["Subscription", () => "/admin/expenses/subscriptions"],
  recurring: ["Recurring cost", () => "/admin/expenses/rent"],
  slip: ["Salary slip", (id) => `/admin/expenses/salaries/${id.replace(":", "/")}`],
  "payroll-estimate": ["Payroll estimate", (id) => `/admin/expenses/salaries/run?month=${id}`],
  claim: ["Expense claim", () => "/admin/finance/expenses"],
  manual: ["Added here", () => null],
  demo: ["Demo", () => null],
};
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** PAYABLES and RECEIVABLES: every due one way, filterable, each with its payments and a link to the record it came from. */
export async function DuesPage({ direction, sp }: { direction: "IN" | "OUT"; sp: { d?: string; s?: string; q?: string; until?: string; on?: string; overdue?: string; add?: string; age?: string } }) {
  const { demo } = await financeViewer();
  const snap = await financeSnapshot(demo);
  const { today } = snap;
  const div = (DIVISIONS.some((x) => x.key === sp.d) ? sp.d : "ALL") as Division | "ALL";
  const status = sp.overdue ? "overdue" : sp.s === "paid" || sp.s === "all" || sp.s === "cancelled" ? sp.s : "open";
  const term = (sp.q ?? "").trim().toLowerCase();
  const all = outstanding(forDivision(snap.dues, div), snap.entries, today).filter((d) => d.direction === direction);
  const rows = all
    .filter((d) => (status === "open" ? d.left > 0 : status === "overdue" ? d.overdue : status === "paid" ? d.status === "PAID" : status === "cancelled" ? d.status === "CANCELLED" : true))
    .filter((d) => !sp.until || d.dueDate <= sp.until)
    .filter((d) => !sp.on || d.dueDate === sp.on)
    .filter((d) => !sp.age || (d.left > 0 && ageBucket(d.dueDate, today) === sp.age))
    .filter((d) => !term || `${d.title} ${d.counterparty ?? ""}`.toLowerCase().includes(term))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const open = all.filter((d) => d.left > 0);
  const sum = (xs: typeof all) => xs.reduce((n, d) => n + d.left, 0);
  const IN = direction === "IN";
  const base = IN ? "/admin/finance/receivables" : "/admin/finance/payables";
  const link = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ d: div !== "ALL" ? div : undefined, s: status !== "open" && status !== "overdue" ? status : undefined, q: term || undefined, ...o }).filter(([, v]) => v) as [string, string][]);
    return `${base}${p.size ? `?${p}` : ""}`;
  };
  /* Ageing by due date, no overlaps (Genesis, 21 Dec 2026): current, 1–7, 8–15, 16–30, 31–60, 61–90, 90+. Only issued, unpaid amounts; drafts never become dues. */
  const age = (d: (typeof all)[number]) => Math.round((Date.parse(today) - Date.parse(d.dueDate)) / 864e5);
  const buckets = AGE_BUCKETS.map((b) => [b, open.filter((d) => ageBucket(d.dueDate, today) === b.key)] as const);
  const credits = await getPrisma(null).financeCredit.findMany({ where: { dueId: { in: rows.map((d) => d.id) } }, orderBy: { createdAt: "asc" } });
  const byCredits = new Map<string, typeof credits>();
  for (const c of credits) byCredits.set(c.dueId, [...(byCredits.get(c.dueId) ?? []), c]);
  const byEntries = new Map<string, typeof snap.entries>();
  for (const e of snap.entries) if (e.dueId) byEntries.set(e.dueId, [...(byEntries.get(e.dueId) ?? []), e]);
  const accountName = new Map(snap.accounts.map((a) => [a.id, a.name]));

  return (
    <div className="space-y-6">
      <PageHead kicker="Finance" title={IN ? "Receivables" : "Payables"} sub={IN ? "What clients and others owe us, and when they've promised to pay." : "Bills, salaries, rent, creators and renewals still to pay."}>
        <Drawer label={IN ? "Add money to collect" : "Add a bill"} title={IN ? "Add money to collect" : "Add a bill to pay"} tone="primary" open={sp.add === "1"}>
          <DueForm direction={direction} />
        </Drawer>
      </PageHead>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [IN ? "Owed to us" : "Still to pay", money(sum(open)), `${open.length} open`, link({})],
          ["Overdue", money(sum(open.filter((d) => d.overdue))), `${open.filter((d) => d.overdue).length} late`, `${base}?overdue=1`],
          ["Due in 7 days", money(sum(open.filter((d) => !d.overdue && age(d) >= -7))), "", link({ until: new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10) })],
          [IN ? "Promised by clients" : "Paid so far", money(IN ? sum(open.filter((d) => d.expectedDate)) : all.reduce((n, d) => n + d.paid, 0)), IN ? "with a date" : "against these dues", link({ s: IN ? undefined : "paid" })],
        ].map(([l, v, h, href]) => (
          <Link key={l} href={href!} className="crm-card block px-5 py-4 hover:bg-[var(--crm-card-hover)]">
            <dt className="text-[0.8125rem] text-ash">{l}</dt>
            <dd className={`mt-2 text-[1.5rem] tabular-nums ${l === "Overdue" && v !== "₹0" ? "text-[#e5484d]" : "text-bone"}`}>{v}</dd>
            {h && <p className="text-[0.75rem] text-faint">{h}</p>}
          </Link>
        ))}
      </dl>

      <div className="crm-card px-5 py-4">
        <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-faint">{IN ? "Client ageing" : "Bill ageing"} · by due date</p>
        <div className="mt-3 grid grid-cols-2 gap-3 text-[0.8125rem] sm:grid-cols-4 lg:grid-cols-7">
          {buckets.map(([b, xs]) => (
            <Link key={b.key} href={link({ age: b.key })} aria-current={sp.age === b.key ? "true" : undefined} className={`rounded-lg px-2 py-1.5 hover:bg-[var(--hover-wash)] ${sp.age === b.key ? "ring-1 ring-[var(--glass-border)]" : ""}`}>
              <p className="text-ash">{b.label}</p>
              <p className={`mt-1 font-semibold tabular-nums ${b.key !== "current" && xs.length ? "text-[#e5484d]" : "text-bone"}`}>{money(sum([...xs]))}</p>
              <p className="text-[0.6875rem] text-faint">{xs.length} open</p>
            </Link>
          ))}
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-2" action={base}>
        <input name="q" defaultValue={term} placeholder="Search name or title" className="crm-input w-56" aria-label="Search" />
        <select name="s" defaultValue={status === "overdue" ? "open" : status} className="crm-input w-36" aria-label="Status">
          <option value="open">Open</option><option value="paid">Paid</option><option value="cancelled">Cancelled</option><option value="all">All</option>
        </select>
        <select name="d" defaultValue={div === "ALL" ? "" : div} className="crm-input w-48" aria-label="Business">
          <option value="">All businesses</option>
          {DIVISIONS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
        <button className="crm-btn crm-btn-sm crm-btn-secondary">Filter</button>
        {(term || div !== "ALL" || sp.until || sp.on || sp.overdue || sp.age || status !== "open") && <Link href={base} className="text-[0.8125rem] font-semibold text-ash hover:text-bone">Clear</Link>}
      </form>
      {(sp.until || sp.on) && <p className="text-[0.8125rem] text-ash">Showing dues {sp.on ? `on ${fmtDay(sp.on)}` : `on or before ${fmtDay(sp.until!)}`}.</p>}

      {rows.length ? (
        <div className="crm-card overflow-x-auto">
          <table className="crm-table w-full min-w-[52rem] text-[0.875rem]">
            <thead>
              <tr><th>{IN ? "From" : "To"}</th><th>For</th><th>Due</th><th>Business</th><th className="text-right">Amount</th><th className="text-right">{IN ? "Received" : "Paid"}</th><th className="text-right">Credits</th><th className="text-right">Left</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const [srcLabel, srcHref] = SOURCE[d.sourceType] ?? [d.sourceType, () => null];
                const href = srcHref(d.sourceId.split(":").slice(0, d.sourceType === "slip" ? 2 : 1).join(":"));
                const paid = byEntries.get(d.id) ?? [];
                return (
                  <tr key={d.id}>
                    <td className="font-medium text-bone">{d.counterparty || "—"}</td>
                    <td>
                      <span className="text-bone">{d.title}</span>
                      <span className="block text-[0.75rem] text-ash">
                        {KIND[d.kind] ?? d.kind} · {href ? <Link href={href} className="underline-offset-2 hover:underline">{srcLabel}</Link> : srcLabel}
                        {d.refundable ? " · refundable deposit" : ""}
                        {d.note ? ` · ${d.note}` : ""}
                      </span>
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {fmtDay(d.dueDate)}
                      {d.overdue && <span className="block text-[0.75rem] text-[#e5484d]">{age(d)} days late</span>}
                      {IN && d.expectedDate && <span className="block text-[0.75rem] text-[#22a06b]">promised {fmtDay(d.expectedDate)}</span>}
                    </td>
                    <td className="text-ash">{divisionLabel(d.division)}</td>
                    <td className="text-right tabular-nums">{money(d.amountPaise)}</td>
                    <td className="text-right tabular-nums text-ash">{d.paid ? money(d.paid) : "—"}</td>
                    <td className="text-right tabular-nums text-ash">{d.creditPaise ? `−${money(d.creditPaise)}` : "—"}</td>
                    <td className="text-right font-semibold tabular-nums">{d.status === "CANCELLED" ? <Badge tone="muted">Cancelled</Badge> : d.left ? money(d.left) : <Badge tone="good">{IN ? "Received" : "Paid"}</Badge>}</td>
                    <td className="whitespace-nowrap text-right">
                      <Drawer label={d.left ? (IN ? "Receive" : "Pay") : "Details"} title={`${d.title}${d.counterparty ? ` · ${d.counterparty}` : ""}`} tone={d.left ? "secondary" : "ghost"}>
                        <div className="space-y-6">
                          {d.left > 0 && <PayForm due={d} left={d.left} accounts={snap.accounts} today={today} />}
                          {IN && d.left > 0 && <ExpectedForm id={d.id} expectedDate={d.expectedDate} />}
                          <div>
                            <h3 className="text-[0.875rem] font-semibold text-bone">{IN ? "Received" : "Payments"}</h3>
                            <ul className="mt-2 divide-y divide-[var(--glass-border)] text-[0.8125rem]">
                              {paid.map((e) => (
                                <li key={e.id} className="flex justify-between gap-2 py-2">
                                  <span className="text-ash">{fmtDay(e.date)} · {accountName.get(e.accountId) ?? "Account"}{e.method ? ` · ${e.method}` : ""}{e.reference ? ` · ${e.reference}` : ""}{e.reversalOfId ? " · reversal" : ""}</span>
                                  <span className="tabular-nums text-bone">{e.direction === d.direction ? "" : "−"}{money(e.amountPaise)}</span>
                                </li>
                              ))}
                              {!paid.length && <li className="py-2 text-ash">Nothing yet.</li>}
                            </ul>
                            {paid.length > 0 && <p className="mt-2 text-[0.75rem] text-ash">To undo a payment, reverse it from Accounts → Activity.</p>}
                          </div>
                          {(byCredits.get(d.id) ?? []).length > 0 && (
                            <div>
                              <h3 className="text-[0.875rem] font-semibold text-bone">Credits</h3>
                              <ul className="mt-2 divide-y divide-[var(--glass-border)] text-[0.8125rem]">
                                {byCredits.get(d.id)!.map((c) => (
                                  <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                                    <span className={c.reversedAt ? "text-faint line-through" : "text-ash"}>{fmtDay(c.date.toISOString().slice(0, 10))} · {c.reason}{c.reference ? ` · ${c.reference}` : ""}</span>
                                    <span className="flex items-center gap-2 tabular-nums text-bone">−{money(c.amountPaise)}{!c.reversedAt && <ReverseCreditForm id={c.id} />}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {d.left > 0 && <CreditForm dueId={d.id} left={d.left} today={today} />}
                          {d.left > 0 && d.paid === 0 && (d.sourceType === "manual" || d.sourceType === "demo") && <CancelDueForm id={d.id} />}
                        </div>
                      </Drawer>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{status === "open" && !term && div === "ALL" ? (IN ? "Nothing owed to us right now. Sent invoices show here automatically." : "Nothing to pay right now. Approved vendor bills, salaries, rent and renewals show here automatically.") : "Nothing matches these filters."}</Empty>
      )}
    </div>
  );
}
