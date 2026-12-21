import { ActionForm } from "@/components/crm/action-form";
import { Drawer } from "@/components/crm/drawer";
import { Badge, PageHead } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { financeViewer } from "@/lib/crm/finance-book";
import { balances, divisionLabel } from "@/lib/crm/finance-calc";
import { listAccounts, listEntries, todayFor } from "@/lib/crm/finance-store";

import { resetDemo } from "../../actions/finance-book";
import { AccountForm, MoneyForm, ReverseForm, TransferForm } from "../forms";

export const metadata = { title: "Accounts" };

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const rupees = (p: number) => (p < 0 ? `−${money(-p)}` : money(p));

/** ACCOUNTS: where the money sits, every entry in and out, transfers and reversals. */
export default async function Accounts({ searchParams }: { searchParams: Promise<{ add?: string; a?: string }> }) {
  const { demo } = await financeViewer();
  const sp = await searchParams;
  const today = todayFor(demo);
  const [accounts, all, entries] = await Promise.all([listAccounts(demo), listAccounts(demo, true), listEntries(demo)]);
  const bal = new Map(balances(accounts, entries, today).map((b) => [b.id, b.paise]));
  const total = [...bal.values()].reduce((n, v) => n + v, 0);
  const name = new Map(all.map((a) => [a.id, a.name]));
  const reversed = new Set(entries.filter((e) => e.reversalOfId).map((e) => e.reversalOfId));
  const shown = sp.a ? entries.filter((e) => e.accountId === sp.a) : entries;

  return (
    <div className="space-y-6">
      <PageHead kicker="Finance" title="Accounts" sub={`Cash across ${accounts.length} account${accounts.length === 1 ? "" : "s"}: ${rupees(total)}. Each starts from its opening balance; only settled money in and out changes it.`}>
        <Drawer label="Add account" title="Add an account" tone="primary" open={sp.add === "account"}><AccountForm today={today} /></Drawer>
        <Drawer label="Move money" title="Move between accounts"><TransferForm accounts={accounts} today={today} /></Drawer>
        <Drawer label="Money in" title="Record money in" open={sp.add === "in"}><MoneyForm direction="IN" accounts={accounts} today={today} /></Drawer>
        <Drawer label="Money out" title="Record money out" open={sp.add === "out"}><MoneyForm direction="OUT" accounts={accounts} today={today} /></Drawer>
      </PageHead>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {all.map((a) => (
          <li key={a.id} className={`crm-card px-5 py-4 ${a.archived ? "opacity-60" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-bone">{a.name}{a.last4 ? <span className="text-ash"> ··{a.last4}</span> : null}</p>
                <p className="text-[0.75rem] text-ash">{a.kind.toLowerCase()} · {divisionLabel(a.division)}{a.archived ? " · closed" : ""}</p>
              </div>
              <Drawer label="Edit" title={`Edit · ${a.name}`} tone="ghost"><AccountForm account={a} today={today} /></Drawer>
            </div>
            <a href={`?a=${a.id}`} className="mt-3 block text-[1.75rem] font-semibold tabular-nums text-bone">{rupees(bal.get(a.id) ?? 0)}</a>
            <p className="text-[0.75rem] text-faint">Opening {money(a.openingPaise)} on {fmtDay(a.openingDate)}</p>
          </li>
        ))}
        {!all.length && <li className="crm-card px-5 py-8 text-center text-ash sm:col-span-2 lg:col-span-3">No accounts yet. Add your bank and cash accounts with their balance on a date.</li>}
      </ul>

      <section className="crm-card overflow-x-auto">
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="text-[1.125rem] font-semibold text-bone">Activity{sp.a ? ` · ${name.get(sp.a)}` : ""}</h2>
          {sp.a && <a href="?" className="text-[0.8125rem] font-semibold text-ash hover:text-bone">All accounts</a>}
        </div>
        <table className="crm-table mt-2 w-full min-w-[44rem] text-[0.875rem]">
          <thead><tr><th>Date</th><th>Who</th><th>What</th><th>Account</th><th className="text-right">In</th><th className="text-right">Out</th><th /></tr></thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id} className={reversed.has(e.id) ? "text-faint line-through decoration-1" : ""}>
                <td className="whitespace-nowrap tabular-nums">{fmtDay(e.date)}</td>
                <td className="text-bone">{e.counterparty ?? "—"}</td>
                <td className="text-ash">{e.kind.toLowerCase()}{e.method ? ` · ${e.method}` : ""}{e.reference ? ` · ${e.reference}` : ""}{e.reversalOfId ? <> · <Badge tone="warn">reversal</Badge></> : null}{e.note ? <span className="block text-[0.75rem]">{e.note}</span> : null}</td>
                <td className="text-ash">{name.get(e.accountId)}</td>
                <td className="text-right tabular-nums text-[#22a06b]">{e.direction === "IN" ? money(e.amountPaise) : ""}</td>
                <td className="text-right tabular-nums">{e.direction === "OUT" ? money(e.amountPaise) : ""}</td>
                <td className="text-right">
                  {!e.reversalOfId && !reversed.has(e.id) && !e.transferId && (
                    <Drawer label="Reverse" title="Reverse this entry" tone="ghost">
                      <p className="mb-4 text-[0.875rem] text-ash">{fmtDay(e.date)} · {e.counterparty ?? e.kind} · {money(e.amountPaise)} {e.direction === "IN" ? "in" : "out"}</p>
                      <ReverseForm id={e.id} />
                    </Drawer>
                  )}
                </td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={7} className="py-8 text-center text-ash">Nothing recorded yet.</td></tr>}
          </tbody>
        </table>
      </section>

      {demo && (
        <section className="crm-card px-5 py-4">
          <h2 className="font-semibold text-bone">Demo book</h2>
          <p className="mt-1 text-[0.875rem] text-ash">Starts at ₹2,00,000 with ₹2,05,000 due this week and an ₹80,000 invoice expected. Reset puts it back.</p>
          <div className="mt-3"><ActionForm action={resetDemo} submit="Reset the demo" tone="secondary" confirm="Wipe the demo book and start again? Real books are untouched." /></div>
        </section>
      )}
    </div>
  );
}
