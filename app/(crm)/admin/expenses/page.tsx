import Link from "next/link";

import { ActionForm } from "@/components/crm/action-form";
import { AddPanel, Badge, Card, Empty, Field, PageHead, Select, Stats, Table } from "@/components/crm/ui";
import { getPrisma } from "@/lib/db";
import { date, money, todayIst } from "@/lib/crm/catalog";
import { EXPENSE_CATEGORY, perMonth } from "@/lib/crm/company";
import { budgets as loadBudgets, listRecurring } from "@/lib/crm/expense-plans";
import { expensesWithReceipts } from "@/lib/crm/receipts";
import { requireStaff } from "@/lib/crm/session";

import { addExpense, addPayroll } from "../actions/company";
import { addRecurringNow, removeRecurring, saveBudgetsAction, saveRecurringAction } from "../actions/expenses";
import { MoneyTabs } from "./tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Expenses & salaries" };

const PAID_VIA: [string, string][] = [["Bank transfer", "Bank transfer"], ["UPI", "UPI"], ["Company card", "Company card"], ["Cash", "Cash"], ["Cheque", "Cheque"]];
const short = (d: Date) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(d);

/**
 * What Genesis spends, month by month: salaries, vendors, rent, software and
 * the rest. Search, receipts, recurring expenses that show as due, budgets
 * per category and the last six months. Finance and owners.
 */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ month?: string; category?: string; q?: string; note?: string }> }) {
  await requireStaff("finance");
  const params = await searchParams;
  const today = todayIst();
  const current = today.slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") ? params.month! : current;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 1));
  const prevFrom = new Date(Date.UTC(y, m - 2, 1));
  const sixFrom = new Date(Date.UTC(y, m - 6, 1));
  const prisma = getPrisma();
  const category = params.category && params.category in EXPENSE_CATEGORY ? params.category : undefined;
  const q = (params.q ?? "").trim().slice(0, 80);
  const search = q ? { OR: [{ description: { contains: q, mode: "insensitive" as const } }, { payee: { contains: q, mode: "insensitive" as const } }, { reference: { contains: q, mode: "insensitive" as const } }] } : {};

  const [rows, byCategory, previous, subs, salaryPeople, six, recurring, budgetMap] = await Promise.all([
    prisma.expense.findMany({ where: { date: { gte: from, lt: to }, ...(category ? { category: category as never } : {}), ...search }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 500 }),
    prisma.expense.groupBy({ by: ["category"], where: { date: { gte: from, lt: to } }, _sum: { amountPaise: true, gstPaise: true } }),
    prisma.expense.aggregate({ where: { date: { gte: prevFrom, lt: from } }, _sum: { amountPaise: true } }),
    prisma.companySubscription.findMany({ where: { active: true }, select: { amountPaise: true, cycle: true } }),
    prisma.expense.groupBy({ by: ["payee"], where: { category: "SALARY", date: { gte: from, lt: to } }, _sum: { amountPaise: true } }),
    prisma.expense.findMany({ where: { date: { gte: sixFrom, lt: to } }, select: { date: true, amountPaise: true } }),
    listRecurring(),
    loadBudgets(),
  ]);
  const receipts = await expensesWithReceipts(rows.map((r) => r.id));
  const total = byCategory.reduce((s, c) => s + (c._sum.amountPaise ?? 0), 0);
  const salaries = byCategory.find((c) => c.category === "SALARY")?._sum.amountPaise ?? 0;
  const inputGst = byCategory.reduce((s, c) => s + (c._sum.gstPaise ?? 0), 0);
  const runRate = subs.reduce((s, x) => s + perMonth(x.amountPaise, x.cycle), 0);
  const label = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(from);
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  const change = previous._sum.amountPaise ? Math.round(((total - previous._sum.amountPaise) / previous._sum.amountPaise) * 100) : null;
  const budgetTotal = Object.values(budgetMap).reduce((n, v) => n + v, 0);
  const spentOf = (key: string) => byCategory.find((c) => c.category === key)?._sum.amountPaise ?? 0;
  const over = Object.entries(budgetMap).filter(([k, v]) => spentOf(k) > v);
  const due = recurring.filter((r) => r.active && !r.added?.[month]);
  const trend = Array.from({ length: 6 }, (_, i) => {
    const start = new Date(Date.UTC(y, m - 6 + i, 1));
    const end = new Date(Date.UTC(y, m - 5 + i, 1));
    return { start, sum: six.filter((r) => r.date >= start && r.date < end).reduce((n, r) => n + r.amountPaise, 0) };
  });
  const top = Math.max(1, ...trend.map((t) => t.sum));
  const filtered = Boolean(category || q);
  const shown = rows.reduce((n, r) => n + r.amountPaise, 0);
  const link = (extra: Record<string, string | undefined>) => {
    const sp = new URLSearchParams(Object.entries({ month, category, q: q || undefined, ...extra }).filter(([, v]) => v) as [string, string][]);
    return `/admin/expenses?${sp}`;
  };

  return (
    <>
      <PageHead kicker="Money" title="Expenses & salaries" sub={label} exportKind="expenses">
        <Link href={link({ month: shift(-1) })} className="crm-btn crm-btn-secondary crm-btn-sm">← {shift(-1)}</Link>
        {month !== current && <Link href={link({ month: shift(1) })} className="crm-btn crm-btn-secondary crm-btn-sm">{shift(1)} →</Link>}
      </PageHead>
      <MoneyTabs active="expenses" />
      {params.note && <p className="rounded-lg border border-[var(--glass-border)] px-4 py-2 text-[0.875rem] text-bone">{params.note}</p>}
      <Stats
        items={[
          { label: `Spent in ${label}`, value: money(total), hint: change === null ? undefined : `${change >= 0 ? "+" : ""}${change}% on last month`, tone: budgetTotal && total > budgetTotal ? "bad" : undefined },
          { label: "Salaries", value: money(salaries), hint: `${salaryPeople.length} people paid`, href: `/admin/expenses/salaries?month=${month}` },
          { label: "Subscriptions (a month)", value: money(runRate), hint: `${subs.length} active`, href: "/admin/expenses/subscriptions" },
          { label: "Input GST to claim", value: money(inputGst), href: "/admin/expenses/gst" },
        ]}
      />

      {(due.length > 0 || over.length > 0) && (
        <Card title="Needs a look" fold={false}>
          <div className="grid gap-4 md:grid-cols-2">
            {due.length > 0 && (
              <div>
                <p className="mb-2 text-[0.875rem] text-bone">{due.length} recurring expense{due.length === 1 ? "" : "s"} not added for {label} yet</p>
                <ul className="mb-3 space-y-1.5 text-[0.875rem]">
                  {due.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2">
                      <span>{r.description} <span className="text-faint">· on the {r.day}{r.day === 1 ? "st" : r.day === 2 ? "nd" : r.day === 3 ? "rd" : "th"}</span></span>
                      <span className="flex items-center gap-2">{money(r.amount)}
                        <ActionForm action={addRecurringNow} submit="Add" tone="secondary" inline><input type="hidden" name="month" value={month} /><input type="hidden" name="id" value={r.id} /></ActionForm>
                      </span>
                    </li>
                  ))}
                </ul>
                {due.length > 1 && <ActionForm action={addRecurringNow} submit={`Add all ${due.length} (${money(due.reduce((n, r) => n + r.amount, 0))})`} inline><input type="hidden" name="month" value={month} /></ActionForm>}
              </div>
            )}
            {over.length > 0 && (
              <div>
                <p className="mb-2 text-[0.875rem] text-bone">Over budget in {label}</p>
                <ul className="space-y-1.5 text-[0.875rem]">
                  {over.map(([k, v]) => <li key={k} className="flex justify-between"><span>{EXPENSE_CATEGORY[k]}</span><span className="text-[#dc2626]">{money(spentOf(k))} of {money(v)}</span></li>)}
                </ul>
              </div>
            )}
          </div>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <AddPanel label="Add an expense">
          <ActionForm action={addExpense} submit="Add expense" reset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date"><input name="date" type="date" defaultValue={month === current ? today : `${month}-01`} className="crm-input" /></Field>
              <Field label="Category"><Select name="category" required defaultValue="OTHER" options={EXPENSE_CATEGORY} /></Field>
              <Field label="What for" className="sm:col-span-2"><input name="description" required className="crm-input" placeholder="Camera rental for the Mahindra shoot" /></Field>
              <Field label="Paid to"><input name="payee" className="crm-input" placeholder="Vendor or person" /></Field>
              <Field label="Paid via"><Select name="paidVia" options={PAID_VIA} /></Field>
              <Field label="Amount (₹, total paid)"><input name="amount" required inputMode="decimal" className="crm-input" /></Field>
              <Field label="GST in it (₹)" hint="From the bill; claimable as input credit."><input name="gst" inputMode="decimal" className="crm-input" /></Field>
              <Field label="Invoice / reference"><input name="reference" className="crm-input" /></Field>
              <label className="flex items-center gap-2 self-end pb-2 text-[0.875rem] text-bone"><input type="checkbox" name="repeat" /> Every month (show as due)</label>
            </div>
            <Field label="Notes"><textarea name="notes" className="crm-input !min-h-16" /></Field>
            <p className="text-[0.75rem] text-faint">Attach the bill after adding: open the expense from the list.</p>
          </ActionForm>
        </AddPanel>
        <AddPanel label="Quick-add this month's salaries">
          <ActionForm action={addPayroll} submit="Record salaries" reset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Paid on"><input name="date" type="date" defaultValue={today} className="crm-input" /></Field>
              <Field label="Paid via"><Select name="paidVia" options={PAID_VIA} defaultValue="Bank transfer" /></Field>
            </div>
            <Field label="One person a line" hint="Name: amount. Each becomes its own salary row."><textarea name="lines" required className="crm-input !min-h-28" placeholder={"Tanvi: 85000\nGaurav: 70000"} /></Field>
          </ActionForm>
          <p className="mt-4 border-t border-[var(--glass-border)] pt-4 text-[0.875rem] text-ash">
            For proper slips (salary structure, PF, ESI, half days, advances, claims, emailing), use{" "}
            <Link href="/admin/expenses/salaries" className="text-bone underline">Salary slips</Link>. Each slip adds its net pay here by itself.
          </p>
        </AddPanel>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-3">
          <form className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="month" value={month} />
            <input name="q" defaultValue={q} placeholder="Search what, who, reference" className="crm-input max-w-[16rem]" aria-label="Search expenses" />
            <Select name="category" defaultValue={category} options={EXPENSE_CATEGORY} placeholder="All categories" className="max-w-[14rem]" />
            <button className="crm-btn crm-btn-secondary crm-btn-sm">Filter</button>
            {filtered && <Link href={`/admin/expenses?month=${month}`} className="crm-btn crm-btn-secondary crm-btn-sm">Clear</Link>}
            {filtered && <span className="text-[0.8125rem] text-ash">{rows.length} found · {money(shown)}</span>}
          </form>
          {rows.length === 0 ? (
            <Empty>{filtered ? "Nothing matches." : `No expenses recorded for ${label}.`}</Empty>
          ) : (
            <Table head={["Date", "What", "Category", "Paid to", "Amount", "GST", ""]}>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{date(e.date)}</td>
                  <td className="text-bone">
                    <Link href={`/admin/expenses/item/${e.id}`} className="hover:underline">{e.description}</Link>
                    <span className="block text-[0.75rem] text-faint">{[e.reference, receipts.has(e.id) ? "📎 receipt" : null, e.notes === "Recurring expense" ? "↻ recurring" : null].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td>{EXPENSE_CATEGORY[e.category]}</td>
                  <td>{e.payee ?? "—"}{e.paidVia && <span className="block text-[0.75rem] text-faint">{e.paidVia}</span>}</td>
                  <td className="whitespace-nowrap text-bone">{money(e.amountPaise)}</td>
                  <td className="whitespace-nowrap">{e.gstPaise ? money(e.gstPaise) : "—"}</td>
                  <td className="text-right"><Link href={`/admin/expenses/item/${e.id}`} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link></td>
                </tr>
              ))}
            </Table>
          )}
        </div>
        <div className="space-y-6">
          <Card title="By category">
            {byCategory.length === 0 && !budgetTotal ? (
              <p className="text-ash">Nothing yet.</p>
            ) : (
              <ul className="space-y-3">
                {Object.keys(EXPENSE_CATEGORY)
                  .map((k) => ({ k, spent: spentOf(k), budget: budgetMap[k] ?? 0 }))
                  .filter((c) => c.spent || c.budget)
                  .sort((a, b) => b.spent - a.spent)
                  .map((c) => {
                    const of = c.budget || total;
                    const pct = of ? (c.spent / of) * 100 : 0;
                    const bad = c.budget > 0 && c.spent > c.budget;
                    return (
                      <li key={c.k}>
                        <Link href={link({ category: c.k })} className="flex justify-between text-[0.875rem] hover:underline">
                          <span className="text-bone">{EXPENSE_CATEGORY[c.k]}</span>
                          <span className={bad ? "text-[#dc2626]" : ""}>{money(c.spent)}{c.budget ? <span className="text-faint"> / {money(c.budget)}</span> : null}</span>
                        </Link>
                        <span className="mt-1 block h-1.5 rounded-full bg-[var(--hover-wash)]"><span className={`block h-full rounded-full ${bad ? "bg-[#dc2626]" : "bg-[var(--brand-ink)]"}`} style={{ width: `${Math.min(100, Math.max(c.spent ? 2 : 0, pct))}%` }} /></span>
                      </li>
                    );
                  })}
              </ul>
            )}
            {budgetTotal > 0 && <p className="mt-3 text-[0.75rem] text-faint">Budget {money(budgetTotal)} a month · {money(Math.max(0, budgetTotal - total))} left</p>}
          </Card>
          <Card title="Last 6 months">
            <div className="flex h-28 items-end gap-2" role="img" aria-label="Spend each month">
              {trend.map((t) => (
                <Link key={t.start.toISOString()} href={`/admin/expenses?month=${t.start.toISOString().slice(0, 7)}`} className="group flex h-full flex-1 flex-col justify-end" title={`${short(t.start)}: ${money(t.sum)}`}>
                  <span className={`block rounded-t ${t.start.getTime() === from.getTime() ? "bg-[var(--brand-ink)]" : "bg-[var(--hover-wash)] group-hover:bg-[var(--brand-ink)]/60"}`} style={{ height: `${t.sum ? Math.max(3, (t.sum / top) * 100) : 0}%` }} />
                  <span className="mt-1 text-center text-[0.6875rem] text-faint">{short(t.start)}</span>
                </Link>
              ))}
            </div>
          </Card>
          <Card title="Salaries this month">
            {salaryPeople.length === 0 ? (
              <p className="text-ash">None recorded yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--glass-border)]">
                {salaryPeople.map((p) => (
                  <li key={p.payee ?? "—"} className="flex justify-between py-2 text-[0.875rem]"><span className="text-bone">{p.payee ?? "—"}</span><span>{money(p._sum.amountPaise)}</span></li>
                ))}
              </ul>
            )}
          </Card>
          <AddPanel label={`Monthly budgets${budgetTotal ? ` · ${money(budgetTotal)}` : ""}`}>
            <ActionForm action={saveBudgetsAction} submit="Save budgets" tone="secondary">
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(EXPENSE_CATEGORY).map(([k, v]) => (
                  <Field key={k} label={v}><input name={`budget.${k}`} defaultValue={budgetMap[k] ? String(budgetMap[k] / 100) : ""} inputMode="decimal" className="crm-input" placeholder="—" /></Field>
                ))}
              </div>
            </ActionForm>
          </AddPanel>
          <AddPanel label={`Recurring expenses (${recurring.length})`}>
            {recurring.length > 0 && (
              <ul className="mb-4 divide-y divide-[var(--glass-border)] text-[0.875rem]">
                {recurring.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">{r.description}<span className="block text-[0.75rem] text-faint">{EXPENSE_CATEGORY[r.category]} · day {r.day}{r.added?.[month] ? " · added this month" : ""}</span></span>
                    <span className="flex items-center gap-2">{money(r.amount)}<ActionForm action={removeRecurring} submit="Stop" tone="secondary" inline confirm={`Stop “${r.description}” repeating? Past expenses stay.`}><input type="hidden" name="id" value={r.id} /></ActionForm></span>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={saveRecurringAction} submit="Add recurring" tone="secondary" reset>
              <div className="grid grid-cols-2 gap-2">
                <Field label="What" className="col-span-2"><input name="description" required className="crm-input" placeholder="Office internet" /></Field>
                <Field label="Category"><Select name="category" required defaultValue="UTILITIES" options={EXPENSE_CATEGORY} /></Field>
                <Field label="Day of month"><input name="day" defaultValue="1" inputMode="numeric" className="crm-input" /></Field>
                <Field label="Amount (₹)"><input name="amount" required inputMode="decimal" className="crm-input" /></Field>
                <Field label="GST in it (₹)"><input name="gst" inputMode="decimal" className="crm-input" /></Field>
                <Field label="Paid to"><input name="payee" className="crm-input" /></Field>
                <Field label="Paid via"><Select name="paidVia" options={PAID_VIA} /></Field>
              </div>
            </ActionForm>
          </AddPanel>
        </div>
      </div>
    </>
  );
}
