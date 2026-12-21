import Link from "next/link";

import { ActionForm } from "@/components/crm/action-form";
import { AddPanel, Card, Empty, Field, PageHead, Select, Stats, Table } from "@/components/crm/ui";
import { getPrisma } from "@/lib/db";
import { date, money, todayIst } from "@/lib/crm/catalog";
import { RENTAL_KINDS } from "@/lib/crm/company";
import { requireStaff } from "@/lib/crm/session";

import { addExpense, deleteExpense, repeatOfficeRent } from "../../actions/company";
import { MoneyTabs } from "../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Office rent & rentals" };

const PAID_VIA: [string, string][] = [["Bank transfer", "Bank transfer"], ["UPI", "UPI"], ["Company card", "Company card"], ["Cash", "Cash"], ["Cheque", "Cheque"]];
const kindOf = (description: string) => RENTAL_KINDS.find((k) => description.startsWith(k)) ?? "Other rental";

/** Office rent and everything Genesis rents (kit, venues, vehicles), month by month. Rent expenses, finance and owners. */
export default async function RentPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireStaff("finance");
  const params = await searchParams;
  const today = todayIst();
  const current = today.slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") && params.month! <= current ? params.month! : current;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  const yearFrom = new Date(Date.UTC(y, m - 12, 1));
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  const label = (d: Date) => new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(d);
  const prisma = getPrisma();

  const [rows, year] = await Promise.all([
    prisma.expense.findMany({ where: { category: "RENT", date: { gte: from, lt: to } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 300 }),
    prisma.expense.findMany({ where: { category: "RENT", date: { gte: yearFrom, lt: to } }, select: { date: true, amountPaise: true, gstPaise: true, description: true } }),
  ]);
  const sum = (list: { amountPaise: number }[]) => list.reduce((n, r) => n + r.amountPaise, 0);
  const office = rows.filter((r) => kindOf(r.description) === "Office rent");
  const byMonth = Array.from({ length: 12 }, (_, i) => {
    const start = new Date(Date.UTC(y, m - 12 + i, 1));
    const end = new Date(Date.UTC(y, m - 11 + i, 1));
    const of = year.filter((r) => r.date >= start && r.date < end);
    return { start, office: sum(of.filter((r) => kindOf(r.description) === "Office rent")), rentals: sum(of.filter((r) => kindOf(r.description) !== "Office rent")) };
  }).reverse();

  return (
    <>
      <PageHead kicker="Money" title="Office rent & rentals" sub={label(from)}>
        <Link href={`/admin/expenses/rent?month=${shift(-1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">← {shift(-1)}</Link>
        {month !== current && <Link href={`/admin/expenses/rent?month=${shift(1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">{shift(1)} →</Link>}
      </PageHead>
      <MoneyTabs active="rent" />
      <Stats
        items={[
          { label: `Office rent · ${label(from)}`, value: money(sum(office)), hint: office.length ? undefined : "Not added yet" },
          { label: "Other rentals", value: money(sum(rows) - sum(office)), hint: `${rows.length - office.length} this month` },
          { label: "GST in it", value: money(rows.reduce((n, r) => n + r.gstPaise, 0)), hint: "Claimable input credit", href: "/admin/expenses/gst" },
          { label: "Last 12 months", value: money(sum(year)) },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <AddPanel label="Add rent or a rental" open={rows.length === 0}>
          <ActionForm action={addExpense} submit="Add" reset>
            <input type="hidden" name="category" value="RENT" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Kind"><Select name="kind" required defaultValue="Office rent" options={RENTAL_KINDS.map((k) => [k, k] as const)} /></Field>
              <Field label="Date"><input name="date" type="date" defaultValue={month === current ? today : `${month}-01`} className="crm-input" /></Field>
              <Field label="What for" className="sm:col-span-2"><input name="description" className="crm-input" placeholder="Andheri office, December · or Sony FX6 for 2 days" /></Field>
              <Field label="Paid to"><input name="payee" className="crm-input" placeholder="Landlord or rental house" /></Field>
              <Field label="Paid via"><Select name="paidVia" options={PAID_VIA} defaultValue="Bank transfer" /></Field>
              <Field label="Amount (₹, total paid)"><input name="amount" required inputMode="decimal" className="crm-input" /></Field>
              <Field label="GST in it (₹)" hint="From the bill, if any."><input name="gst" inputMode="decimal" className="crm-input" /></Field>
              <Field label="Invoice / agreement no."><input name="reference" className="crm-input" /></Field>
            </div>
          </ActionForm>
        </AddPanel>
        <Card title="Same office rent as last month?">
          <p className="mb-3 text-[0.875rem] text-ash">Adds last month’s office rent again for {label(from)}: same landlord, amount and GST.</p>
          <ActionForm action={repeatOfficeRent} submit={`Add ${label(from)} office rent`} tone="secondary" inline>
            <input type="hidden" name="month" value={month} />
          </ActionForm>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        {rows.length === 0 ? (
          <Empty>No rent or rentals recorded for {label(from)}.</Empty>
        ) : (
          <Table head={["Date", "Kind", "What", "Paid to", "Amount", "GST", ""]}>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap">{date(e.date)}</td>
                <td>{kindOf(e.description)}</td>
                <td className="text-bone">{e.description.replace(/^[^·]+· /, "")}{e.reference && <span className="block text-[0.75rem] text-faint">{e.reference}</span>}</td>
                <td>{e.payee ?? "—"}</td>
                <td className="whitespace-nowrap text-bone">{money(e.amountPaise)}</td>
                <td className="whitespace-nowrap">{e.gstPaise ? money(e.gstPaise) : "—"}</td>
                <td>
                  <form action={deleteExpense}>
                    <input type="hidden" name="id" value={e.id} />
                    <button className="text-[0.75rem] text-faint hover:text-[#dc2626]" aria-label="Delete">Delete</button>
                  </form>
                </td>
              </tr>
            ))}
          </Table>
        )}
        <Card title="Month by month">
          <Table head={["Month", "Office", "Rentals"]}>
            {byMonth.map((r) => (
              <tr key={r.start.toISOString()}>
                <td><Link href={`/admin/expenses/rent?month=${r.start.toISOString().slice(0, 7)}`} className="hover:underline">{label(r.start)}</Link></td>
                <td className="whitespace-nowrap">{r.office ? money(r.office) : "—"}</td>
                <td className="whitespace-nowrap">{r.rentals ? money(r.rentals) : "—"}</td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
