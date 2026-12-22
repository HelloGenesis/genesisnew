import Link from "next/link";

import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Empty, Field, PageHead, Select, Stats } from "@/components/crm/ui";
import { decideCreatorBill, recordCreatorBill } from "@/app/(crm)/admin/actions/creator-bookings";
import { money } from "@/lib/crm/catalog";
import { requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Creator bills" };

const TONE: Record<string, "good" | "warn" | "bad" | "info" | "muted"> = { RECEIVED: "info", VERIFIED: "good", SCHEDULED: "good", PAID: "good", DISPUTED: "warn", REJECTED: "bad" };
const NEXT: Record<string, [string, string][]> = { RECEIVED: [["VERIFIED", "Verify"], ["DISPUTED", "Dispute"], ["REJECTED", "Reject"]], DISPUTED: [["VERIFIED", "Verify"], ["REJECTED", "Reject"]], VERIFIED: [["SCHEDULED", "Schedule"], ["DISPUTED", "Dispute"]], SCHEDULED: [["DISPUTED", "Dispute"]] };
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/**
 * Bills from creators and talent agencies (Genesis, 21 Dec 2026). One bill
 * can cover several bookings; each booking can be billed once, by whoever it
 * is paid to. Verified bills go to Finance payables, where payments are
 * recorded. Nothing here moves money.
 */
export default async function CreatorBillsPage({ searchParams }: { searchParams: Promise<{ payee?: string }> }) {
  await requireStaff("finance");
  const { payee } = await searchParams;
  const prisma = getPrisma(null);
  const [bills, open] = await Promise.all([
    prisma.partnerBill.findMany({ orderBy: [{ createdAt: "desc" }], take: 200, include: { creator: { select: { name: true } }, account: { select: { name: true } }, allocations: { include: { assignment: { select: { project: { select: { id: true, name: true, number: true } }, creator: { select: { name: true } } } } } } } }),
    prisma.creatorAssignment.findMany({
      where: { OR: [{ booking: "CONFIRMED", feePaise: { gt: 0 } }, { booking: { in: ["CANCELLED", "REPLACED"] }, earnedPaise: { gt: 0 } }] },
      include: { creator: { select: { id: true, name: true } }, payee: { select: { id: true, name: true } }, project: { select: { name: true, number: true } }, allocations: { where: { bill: { status: { not: "REJECTED" } } }, select: { amountPaise: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const left = open
    .map((a) => {
      const owed = a.booking === "CONFIRMED" ? (a.feePaise ?? 0) : a.earnedPaise;
      return { ...a, owed, left: owed - a.allocations.reduce((n, x) => n + x.amountPaise, 0), key: a.payee ? `AGENCY:${a.payee.id}` : `CREATOR:${a.creator.id}`, payeeName: a.payee?.name ?? a.creator.name };
    })
    .filter((a) => a.left > 0);
  const payees = [...new Map(left.map((a) => [a.key, a.payeeName])).entries()];
  const forPayee = payee ? left.filter((a) => a.key === payee) : [];
  const waiting = bills.filter((b) => b.status === "RECEIVED" || b.status === "DISPUTED");

  return (
    <div className="space-y-6">
      <PageHead kicker="Finance" title="Creator bills" sub="Bills from creators and their agencies, split across the bookings they cover. Verify a bill to send it to payables; payments are recorded in Finance." />
      <Stats
        items={[
          { label: "Waiting to verify", value: String(waiting.length), tone: waiting.length ? "warn" : undefined },
          { label: "Not billed yet", value: money(left.reduce((n, a) => n + a.left, 0)), hint: `${left.length} booking${left.length === 1 ? "" : "s"}` },
          { label: "Verified, unpaid", value: money(bills.filter((b) => ["VERIFIED", "SCHEDULED"].includes(b.status)).reduce((n, b) => n + b.amountPaise + b.taxPaise, 0)), href: "/admin/finance/payables" },
        ]}
      />

      <Card title="Record a bill">
        <form className="flex flex-wrap items-end gap-2">
          <Field label="Who sent it" className="min-w-64 flex-1">
            <Select name="payee" defaultValue={payee} options={payees.map(([k, n]) => [k, `${n} · ${k.startsWith("AGENCY") ? "agency" : "creator"}`] as const)} placeholder={payees.length ? "Choose" : "No confirmed bookings to bill"} />
          </Field>
          <button className="crm-btn crm-btn-secondary">Show their bookings</button>
        </form>
        {payee && (forPayee.length === 0 ? (
          <p className="mt-3 text-ash">Nothing left to bill for them.</p>
        ) : (
          <ActionForm action={recordCreatorBill} submit="Record bill" className="mt-4" reset>
            <input type="hidden" name="payee" value={payee} />
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Bill number"><input name="number" required className="crm-input" /></Field>
              <Field label="Amount before tax (₹)"><input name="amount" required className="crm-input" /></Field>
              <Field label="Tax (₹)"><input name="tax" className="crm-input" defaultValue="0" /></Field>
              <Field label="Due"><input name="due" type="date" className="crm-input" /></Field>
              <Field label="Bill file link"><input name="fileUrl" type="url" className="crm-input" /></Field>
              <Field label="Note"><input name="note" className="crm-input" /></Field>
            </div>
            <p className="text-[0.8125rem] text-ash">Split it across the bookings it covers. The lines must add up to the amount before tax.</p>
            <ul className="space-y-1">
              {forPayee.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 text-[0.875rem]">
                  <input type="checkbox" name="line" value={a.id} defaultChecked />
                  <span className="min-w-56 flex-1 text-bone">{a.creator.name} <span className="text-ash">· P-{String(a.project.number).padStart(4, "0")} {a.project.name} · {money(a.left)} left{a.booking !== "CONFIRMED" ? ` (${a.booking.toLowerCase()}, earned)` : ""}</span></span>
                  <input name={`amt.${a.id}`} defaultValue={a.left / 100} className="crm-input w-32" aria-label={`Amount for ${a.creator.name}`} />
                </li>
              ))}
            </ul>
          </ActionForm>
        ))}
      </Card>

      <Card title="Bills">
        {bills.length === 0 ? (
          <Empty>No creator bills yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="crm-table w-full">
              <thead>
                <tr><th>Bill</th><th>From</th><th>Covers</th><th className="text-right">Amount</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id}>
                    <td className="text-bone">{b.number}{b.fileUrl && <> · <a href={b.fileUrl} target="_blank" rel="noreferrer" className="crm-link">file</a></>}</td>
                    <td>{b.account?.name ?? b.creator?.name} <span className="text-faint">{b.payeeKind === "AGENCY" ? "agency" : "creator"}</span></td>
                    <td className="text-[0.8125rem]">
                      {b.allocations.map((x) => (
                        <div key={x.id}><Link href={`/admin/projects/${x.assignment.project.id}#bookings`} className="crm-link">{x.assignment.creator.name}</Link> · {money(x.amountPaise)}</div>
                      ))}
                    </td>
                    <td className="text-right">{money(b.amountPaise)}{b.taxPaise ? <div className="text-[0.75rem] text-faint">+ {money(b.taxPaise)} tax</div> : null}</td>
                    <td><Badge tone={TONE[b.status] ?? "muted"}>{label(b.status)}</Badge></td>
                    <td>
                      <span className="flex gap-2">
                        {(NEXT[b.status] ?? []).map(([to, l]) => (
                          <ActionForm key={to} action={decideCreatorBill} submit={l} inline confirm={to === "REJECTED" ? "Reject this bill? Its bookings go back to unbilled." : undefined}>
                            <input type="hidden" name="id" value={b.id} />
                            <input type="hidden" name="to" value={to} />
                          </ActionForm>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
