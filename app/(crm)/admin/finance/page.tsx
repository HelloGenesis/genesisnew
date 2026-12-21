import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CalendarDays, CheckCircle2, Info, Landmark, Plus } from "lucide-react";
import Link from "next/link";

import { CashChart } from "@/components/crm/cash-chart";
import { Drawer } from "@/components/crm/drawer";
import { Menu } from "@/components/crm/menu";
import { menuItem } from "@/components/crm/menu-item";
import { money } from "@/lib/crm/catalog";
import { financeViewer } from "@/lib/crm/finance-book";
import { DIVISIONS, type Division, addDays, balances, dayInMonth, divisionLabel, forDivision, groupDues, history, outstanding, project } from "@/lib/crm/finance-calc";
import { financeSnapshot } from "@/lib/crm/finance-store";
import { listClaims, listRuns, payrollSettings } from "@/lib/crm/payroll-store";
import { getPrisma } from "@/lib/db";

import { DueForm, MoneyForm, PayForm } from "./forms";

export const metadata = { title: "Finance" };

const KIND: Record<string, string> = { SALARY: "Salary", RENT: "Rent", CREATOR: "Creator", VENDOR: "Vendor", SOFTWARE: "Software", CLIENT: "Client", CLAIM: "Reimbursement", DEPOSIT: "Deposit", COMMISSION: "Commission", TAX: "Tax", TRANSFER: "Transfer", OTHER: "Other" };
const fmtDay = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
const rupees = (p: number) => (p < 0 ? `−${money(-p)}` : money(p));

/**
 * FINANCE OVERVIEW (Genesis, 21 Dec 2026: "understand the company's entire
 * financial position within five seconds"). Cash now, what's owed before the
 * chosen day, what's left if nobody pays, and what needs a decision. Every
 * figure opens the records behind it.
 */
export default async function FinanceOverview({ searchParams }: { searchParams: Promise<{ d?: string; w?: string; c?: string }> }) {
  const { viewer, demo } = await financeViewer();
  const sp = await searchParams;
  const div = (DIVISIONS.some((x) => x.key === sp.d) ? sp.d : "ALL") as Division | "ALL";
  const snap = await financeSnapshot(demo);
  const { today } = snap;
  const settings = await payrollSettings();
  const payday = (() => {
    const p = dayInMonth(today.slice(0, 7), settings.payday ?? 7);
    return p >= today ? p : dayInMonth(addDays(`${today.slice(0, 7)}-28`, 7).slice(0, 7), settings.payday ?? 7);
  })();
  const w = sp.w === "30" ? "30" : sp.w === "payday" ? "payday" : "7";
  const until = w === "30" ? addDays(today, 30) : w === "payday" ? payday : addDays(today, 7);
  const withCollections = sp.c === "1";

  const accounts = forDivision(snap.accounts, div);
  const entries = div === "ALL" ? snap.entries : snap.entries.filter((e) => accounts.some((a) => a.id === e.accountId));
  const dues = forDivision(snap.dues, div);
  const p = project({ accounts, entries, dues, today, until, withCollections });
  const rows = outstanding(dues, snap.entries, today);
  const pay = groupDues(rows.filter((d) => d.direction === "OUT"), today);
  const receivables = rows.filter((d) => d.direction === "IN" && d.left > 0);
  const overdueIn = receivables.filter((d) => d.overdue);
  const bal = balances(accounts, entries, today);
  const opened = accounts.reduce((m, a) => (a.openingDate < m ? a.openingDate : m), today);
  const past = history(accounts, entries, today, 30).filter((x) => x.day >= opened);
  const lastEntry = entries[0];
  const shared = div === "ALL" ? snap.accounts.filter((a) => a.division === "SHARED") : [];

  /* Waiting on someone (the real book only: the demo has no claims or bills). */
  const [claims, runs, bills] = demo ? [[], [], 0] : await Promise.all([listClaims({ status: ["pending"] }), listRuns(), getPrisma(null).vendorInvoice.count({ where: { status: "SUBMITTED" } })]);
  const draftRuns = runs.filter((r) => r.status === "draft");
  const approvals = [
    ...(claims.length ? [{ label: `${claims.length} expense claim${claims.length > 1 ? "s" : ""} to review`, href: "/admin/finance/expenses?view=approvals" }] : []),
    ...draftRuns.slice(0, 2).map((r) => ({ label: `Payroll ${r.month} is still a draft`, href: `/admin/expenses/salaries/run?month=${r.month}` })),
    ...(bills ? [{ label: `${bills} vendor bill${bills > 1 ? "s" : ""} to approve`, href: "/admin/payouts" }] : []),
  ];

  const q = (o: Record<string, string | undefined>) => {
    const next = new URLSearchParams({ ...(div !== "ALL" ? { d: div } : {}), w, ...(withCollections ? { c: "1" } : {}) });
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) next.delete(k);
      else next.set(k, v);
    }
    return `/admin/finance?${next}`;
  };
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = (viewer.name ?? "").split(" ")[0];
  const noData = !snap.accounts.length;
  const windowLabel = w === "payday" ? `by payday, ${fmtDay(payday)}` : `in the next ${w} days`;

  /* The month grid for the calendar card. */
  const month = today.slice(0, 7);
  const firstDow = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const daysIn = Number(dayInMonth(month, 31).slice(8));
  const byDay = new Map<string, number>();
  for (const d of rows) if (d.direction === "OUT" && d.left > 0 && d.dueDate.startsWith(month)) byDay.set(d.dueDate, (byDay.get(d.dueDate) ?? 0) + 1);
  const monthPaid = rows.filter((d) => d.direction === "OUT" && d.dueDate.startsWith(month)).reduce((n, d) => n + d.paid, 0);
  const monthLeft = rows.filter((d) => d.direction === "OUT" && d.dueDate.startsWith(month)).reduce((n, d) => n + d.left, 0);

  const dueLine = (d: (typeof rows)[number]) => (
    <li key={d.id} className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-[0.875rem] font-medium text-bone">{d.counterparty || d.title}</p>
        <p className="truncate text-[0.75rem] text-ash">{KIND[d.kind] ?? d.kind} · {fmtDay(d.dueDate)}{d.paid > 0 ? ` · ${money(d.paid)} paid` : ""}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className={`text-[0.875rem] font-semibold tabular-nums ${d.overdue ? "text-[#e5484d]" : "text-bone"}`}>{money(d.left)}</span>
        <Drawer label="Pay" title={`Pay · ${d.counterparty || d.title}`} tone="ghost">
          <PayForm due={d} left={d.left} accounts={snap.accounts} today={today} />
        </Drawer>
      </div>
    </li>
  );
  const group = (title: string, list: typeof rows, tone?: "bad") =>
    list.length ? (
      <div>
        <p className={`flex items-center justify-between text-[0.6875rem] font-semibold uppercase tracking-wider ${tone === "bad" ? "text-[#e5484d]" : "text-faint"}`}>
          <span>{title}</span>
          <span className="tabular-nums">{money(list.reduce((n, d) => n + d.left, 0))}</span>
        </p>
        <ul className="divide-y divide-[var(--glass-border)]">{list.slice(0, 5).map(dueLine)}</ul>
        {list.length > 5 && <Link href="/admin/finance/payables" className="text-[0.75rem] font-semibold text-ash hover:text-bone">+{list.length - 5} more</Link>}
      </div>
    ) : null;

  return (
    <div className="@container space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="micro-label !font-semibold !text-ash">{greet}{first ? `, ${first}` : ""}</p>
          <h1 className="mt-1.5 text-[1.5rem] font-semibold tracking-tight text-bone sm:text-[1.75rem]">It&apos;s {fmtDay(today, { weekday: "long", day: "numeric", month: "long" })}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Menu label={div === "ALL" ? "All businesses" : divisionLabel(div)} width="w-56">
            <Link href={q({ d: undefined })} className={menuItem}>All businesses</Link>
            {DIVISIONS.map((x) => <Link key={x.key} href={q({ d: x.key })} className={menuItem}>{x.label}</Link>)}
          </Menu>
          <Menu label={<span className="inline-flex items-center gap-1.5"><Plus className="size-4" aria-hidden /> Add</span>} tone="primary" width="w-60">
            <Link href="/admin/finance/expenses?add=1" className={menuItem}>Expense claim</Link>
            <Link href="/admin/finance/payables?add=1" className={menuItem}>Bill to pay</Link>
            <Link href="/admin/finance/receivables?add=1" className={menuItem}>Money to collect</Link>
            <Link href="/admin/finance/accounts?add=in" className={menuItem}>Receipt (money in)</Link>
            <Link href="/admin/finance/accounts?add=out" className={menuItem}>Payment (money out)</Link>
          </Menu>
        </div>
      </header>

      {noData ? (
        <section className="crm-card px-6 py-10 text-center">
          <Landmark className="mx-auto size-8 text-ash" aria-hidden />
          <h2 className="mt-3 text-[1.25rem] font-semibold text-bone">Add your bank accounts to see cash</h2>
          <p className="mx-auto mt-2 max-w-md text-[0.9375rem] text-ash">Give each account its balance on a date. From then on, cash is that balance plus what you record coming in and going out. Bills, salaries and invoices already in the CRM are listed below as dues.</p>
          <div className="mt-5 flex justify-center gap-2">
            <Link href="/admin/finance/accounts?add=account" className="crm-btn crm-btn-primary">Add an account</Link>
          </div>
        </section>
      ) : null}

      <div className="grid items-start gap-5 @[48rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @[60rem]:grid-cols-[minmax(0,25fr)_minmax(0,48fr)_minmax(0,27fr)]">
        {/* CENTRE first on a phone: cash leads. */}
        <section className="space-y-5 @[48rem]:col-start-2 @[48rem]:row-span-2 @[48rem]:row-start-1 @[60rem]:row-span-1">
          <div className="crm-card overflow-hidden px-5 py-5 sm:px-6">
            <div className="@container/cash">
            <div className="flex flex-col-reverse gap-6 @[34rem]/cash:flex-row">
              <div className="@[34rem]/cash:w-48 @[34rem]/cash:shrink-0">
                <p className="flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-faint"><Landmark className="size-3.5" aria-hidden /> Accounts</p>
                <ul className="mt-3 space-y-2">
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <Link href="/admin/finance/accounts" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--hover-wash)] px-3 py-2 text-[0.8125rem] hover:bg-[var(--crm-card-hover)]">
                        <span className="truncate text-ash">{a.name}{a.division === "SHARED" && div === "ALL" ? " · shared" : ""}</span>
                        <span className="tabular-nums font-semibold text-bone">{rupees(bal.find((b) => b.id === a.id)?.paise ?? 0)}</span>
                      </Link>
                    </li>
                  ))}
                  {!accounts.length && <li className="text-[0.8125rem] text-ash">{div === "ALL" ? "No accounts yet." : `No accounts tagged ${divisionLabel(div)}.`}</li>}
                </ul>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-faint">Cash on hand{div !== "ALL" ? ` · ${divisionLabel(div)}` : ""}</p>
                <Link href="/admin/finance/accounts" className="mt-1 block text-[2.5rem] font-semibold leading-none tracking-tight text-bone tabular-nums sm:text-[2.75rem]">{rupees(p.cash)}</Link>
                <p className="mt-2 text-[0.75rem] text-ash">{lastEntry ? `Last entry ${fmtDay(lastEntry.date)} · ${lastEntry.counterparty ?? KIND[lastEntry.kind] ?? ""}` : "No entries since the opening balances."}</p>
                <div className="mt-4"><CashChart actual={past} forecast={p.series.slice(1)} label={`Cash over the last 30 days and the forecast ${windowLabel}`} /></div>
              </div>
            </div>
            </div>
          </div>

          <div className="crm-card px-5 py-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[1.125rem] font-semibold text-bone">If nobody pays {windowLabel}</h2>
              <div className="flex rounded-full border border-[var(--glass-border)] p-0.5 text-[0.75rem] font-semibold" role="group" aria-label="Forecast window">
                {([["7", "7 days"], ["30", "30 days"], ["payday", "Next payday"]] as const).map(([k, l]) => (
                  <Link key={k} href={q({ w: k })} aria-current={w === k ? "true" : undefined} className={`rounded-full px-3 py-1 ${w === k ? "bg-bone text-[var(--crm-bg)]" : "text-ash hover:text-bone"}`}>{l}</Link>
                ))}
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-[0.8125rem]">
              <div><dt className="text-ash">Cash now</dt><dd className="mt-1 text-[1.125rem] font-semibold tabular-nums text-bone">{rupees(p.cash)}</dd></div>
              <Link href={`/admin/finance/payables?until=${until}`} className="block rounded-lg hover:bg-[var(--hover-wash)]"><dt className="text-ash">To pay</dt><dd className="mt-1 text-[1.125rem] font-semibold tabular-nums text-bone">−{money(p.commitments)}</dd></Link>
              <div><dt className="text-ash">Left after</dt><dd className={`mt-1 text-[1.125rem] font-semibold tabular-nums ${p.projected < 0 ? "text-[#e5484d]" : "text-[#22a06b]"}`}>{rupees(p.projected)}</dd></div>
            </dl>
            {withCollections && <p className="mt-2 text-[0.8125rem] text-ash">Includes <strong className="text-bone">{money(p.expected)}</strong> clients have promised by then.</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2 text-[0.75rem] font-semibold">
              <Link href={q({ c: undefined })} aria-current={!withCollections ? "true" : undefined} className={`rounded-full border px-3 py-1 ${!withCollections ? "border-bone text-bone" : "border-[var(--glass-border)] text-ash"}`}>No new collections</Link>
              <Link href={q({ c: "1" })} aria-current={withCollections ? "true" : undefined} className={`rounded-full border px-3 py-1 ${withCollections ? "border-bone text-bone" : "border-[var(--glass-border)] text-ash"}`}>Include expected collections</Link>
            </div>
            {p.firstShortfall && (
              <p className="mt-4 flex gap-2 rounded-xl bg-[#e5484d]/10 px-4 py-3 text-[0.875rem] text-bone" role="alert">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#e5484d]" aria-hidden />
                <span>Cash runs short on <strong>{fmtDay(p.firstShortfall.day, { weekday: "short", day: "numeric", month: "short" })}</strong>, by up to <strong>{money(p.firstShortfall.paise)}</strong>{p.gap ? `; ${money(p.gap)} short by ${fmtDay(until)}` : ", recovering by the end"}. Collect early, move money in, or move a payment.</span>
              </p>
            )}
            <details className="mt-4 text-[0.8125rem] text-ash">
              <summary className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-bone"><Info className="size-3.5" aria-hidden /> How is this calculated?</summary>
              <ul className="mt-3 space-y-1.5 tabular-nums">
                <li className="flex justify-between"><span>Opening balances</span><span>{money(accounts.reduce((n, a) => n + a.openingPaise, 0))}</span></li>
                <li className="flex justify-between"><span>+ Money in since (settled)</span><span>{money(entries.filter((e) => e.direction === "IN" && e.date <= today).reduce((n, e) => n + e.amountPaise, 0))}</span></li>
                <li className="flex justify-between"><span>− Money out since (settled)</span><span>{money(entries.filter((e) => e.direction === "OUT" && e.date <= today).reduce((n, e) => n + e.amountPaise, 0))}</span></li>
                <li className="flex justify-between border-t border-[var(--glass-border)] pt-1.5 font-semibold text-bone"><span>= Cash now</span><span>{rupees(p.cash)}</span></li>
                <li className="flex justify-between"><span>− Unpaid dues on or before {fmtDay(until)} ({p.causes.length}, overdue included, part payments taken off)</span><span>{money(p.commitments)}</span></li>
                {withCollections && <li className="flex justify-between"><span>+ Client payments promised by then</span><span>{money(p.expected)}</span></li>}
                <li className="flex justify-between border-t border-[var(--glass-border)] pt-1.5 font-semibold text-bone"><span>= Left after</span><span>{rupees(p.projected)}</span></li>
              </ul>
              <p className="mt-3">Not counted as cash: quotes, unpaid invoices, scheduled payments, cancelled or reversed entries. Moves between your own accounts cancel out. Salaries count their unpaid net pay once.{shared.length ? " Shared accounts are counted once, as shared." : ""}</p>
            </details>
          </div>

          <div className="crm-card px-5 py-5 sm:px-6">
            <div className="flex items-center justify-between"><h2 className="text-[1.125rem] font-semibold text-bone">Client collections</h2><Link href="/admin/finance/receivables" className="text-[0.8125rem] font-semibold text-ash hover:text-bone">All</Link></div>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-[0.8125rem]">
              <Link href="/admin/finance/receivables" className="block"><dt className="text-ash">Owed to us</dt><dd className="mt-1 text-[1.125rem] font-semibold tabular-nums text-bone">{money(receivables.reduce((n, d) => n + d.left, 0))}</dd></Link>
              <Link href="/admin/finance/receivables?overdue=1" className="block"><dt className="text-ash">Overdue</dt><dd className={`mt-1 text-[1.125rem] font-semibold tabular-nums ${overdueIn.length ? "text-[#e5484d]" : "text-bone"}`}>{money(overdueIn.reduce((n, d) => n + d.left, 0))}</dd></Link>
              <div><dt className="text-ash">Promised {windowLabel.replace("in the ", "")}</dt><dd className="mt-1 text-[1.125rem] font-semibold tabular-nums text-[#22a06b]">{money(receivables.filter((d) => d.expectedDate && d.expectedDate <= until).reduce((n, d) => n + d.left, 0))}</dd></div>
            </dl>
            <ul className="mt-3 divide-y divide-[var(--glass-border)]">
              {[...receivables].sort((a, b) => b.left - a.left).slice(0, 4).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-[0.875rem]">
                  <span className="min-w-0 truncate text-bone">{d.counterparty || d.title} <span className="text-ash">· {d.overdue ? <span className="text-[#e5484d]">{Math.max(1, Math.round((Date.parse(today) - Date.parse(d.dueDate)) / 864e5))} days late</span> : d.expectedDate ? `expected ${fmtDay(d.expectedDate)}` : `due ${fmtDay(d.dueDate)}`}</span></span>
                  <span className="flex shrink-0 items-center gap-2"><span className="font-semibold tabular-nums">{money(d.left)}</span><Drawer label="Receive" title={`Receive · ${d.counterparty || d.title}`} tone="ghost"><PayForm due={d} left={d.left} accounts={snap.accounts} today={today} /></Drawer></span>
                </li>
              ))}
              {!receivables.length && <li className="py-3 text-[0.875rem] text-ash">Nothing outstanding from clients.</li>}
            </ul>
          </div>
        </section>

        {/* LEFT: what's coming up. */}
        <aside className="space-y-5 @[48rem]:col-start-1 @[48rem]:row-start-1">
          <div className="overflow-hidden rounded-2xl bg-[#20294B] text-white">
            <div className="px-5 pb-4 pt-5">
              <div className="flex items-center justify-between text-[0.75rem] font-semibold uppercase tracking-wider text-white/80">
                <span className="inline-flex items-center gap-2"><CalendarDays className="size-4" aria-hidden /> Payments due</span>
                <Drawer label={<Plus className="size-4 text-white" aria-label="Add a bill" />} title="Add a bill to pay" tone="ghost"><div className="normal-case tracking-normal"><DueForm direction="OUT" /></div></Drawer>
              </div>
              <p className="mt-3 text-[0.875rem] font-semibold">{fmtDay(`${month}-01`, { month: "long", year: "numeric" })}</p>
              <div className="mt-2 grid grid-cols-7 gap-y-1 text-center text-[0.6875rem]">
                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d} className="py-1 text-white/50">{d}</span>)}
                {Array.from({ length: firstDow }, (_, i) => <span key={`b${i}`} />)}
                {Array.from({ length: daysIn }, (_, i) => {
                  const dd = `${month}-${String(i + 1).padStart(2, "0")}`;
                  const n = byDay.get(dd);
                  const isToday = dd === today;
                  return (
                    <Link key={dd} href={n ? `/admin/finance/payables?on=${dd}` : "#"} aria-label={n ? `${n} due on ${fmtDay(dd)}` : undefined} className={`relative mx-auto grid size-8 place-items-center rounded-lg tabular-nums ${isToday ? "bg-white font-bold text-[#20294B]" : n ? (dd < today ? "bg-[#e5484d]/30 font-semibold" : "bg-white/15 font-semibold") : "text-white/70"}`}>
                      {i + 1}
                      {n ? <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-[#ffc516] text-[0.5625rem] font-bold text-black">{n}</span> : null}
                    </Link>
                  );
                })}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-px bg-white/10 text-[0.8125rem]">
              <div className="bg-[#20294B] px-5 py-3"><dt className="text-white/60">Paid this month</dt><dd className="mt-0.5 font-semibold tabular-nums">{money(monthPaid)}</dd></div>
              <div className="bg-[#20294B] px-5 py-3"><dt className="text-white/60">Still to pay</dt><dd className="mt-0.5 font-semibold tabular-nums">{money(monthLeft)}</dd></div>
            </dl>
          </div>
          <div className="crm-card space-y-4 px-5 py-4">
            {group("Overdue", pay.overdue, "bad")}
            {group("Today", pay.today)}
            {group("Next 7 days", pay.week)}
            {group("Later", pay.later)}
            {!pay.overdue.length && !pay.today.length && !pay.week.length && !pay.later.length && <p className="py-2 text-[0.875rem] text-ash">Nothing to pay. Bills, salaries and renewals show here as they come due.</p>}
          </div>
        </aside>

        {/* RIGHT: decisions and what just happened. */}
        <aside className="space-y-5 @[48rem]:col-start-1 @[48rem]:row-start-2 @[60rem]:col-start-3 @[60rem]:row-start-1">
          <div className="crm-card px-5 py-4">
            <h2 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-faint">Needs your approval</h2>
            <ul className="mt-2 divide-y divide-[var(--glass-border)]">
              {approvals.map((a) => (
                <li key={a.href + a.label}><Link href={a.href} className="flex items-center justify-between gap-2 py-2.5 text-[0.875rem] text-bone hover:underline">{a.label}<span aria-hidden>→</span></Link></li>
              ))}
              {!approvals.length && <li className="flex items-center gap-2 py-2.5 text-[0.875rem] text-ash"><CheckCircle2 className="size-4 text-[#22a06b]" aria-hidden /> Nothing waiting on you.</li>}
            </ul>
          </div>
          <div className="crm-card px-5 py-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-faint">Recent activity</h2>
              <Link href="/admin/finance/accounts" className="text-[0.75rem] font-semibold text-ash hover:text-bone">See all</Link>
            </div>
            <ul className="mt-2 space-y-2">
              {entries.slice(0, 6).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--hover-wash)] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[0.8125rem] font-medium text-bone">{e.counterparty || KIND[e.kind] || e.kind}</p>
                    <p className="text-[0.6875rem] text-ash">{fmtDay(e.date)} · {KIND[e.kind] ?? e.kind}{e.reversalOfId ? " · reversal" : ""}</p>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-[0.875rem] font-semibold tabular-nums ${e.direction === "IN" ? "text-[#22a06b]" : "text-bone"}`}>
                    {e.direction === "IN" ? <ArrowDownLeft className="size-3.5" aria-hidden /> : <ArrowUpRight className="size-3.5" aria-hidden />}
                    {money(e.amountPaise)}
                  </span>
                </li>
              ))}
              {!entries.length && <li className="text-[0.8125rem] text-ash">Nothing recorded yet. Pay a due or record money in, and it shows here.</li>}
            </ul>
          </div>
          <div className="crm-card space-y-2 px-5 py-4">
            <h2 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-faint">Quick record</h2>
            <div className="flex flex-wrap gap-2">
              <Drawer label="Money in" title="Record money in"><MoneyForm direction="IN" accounts={snap.accounts} today={today} /></Drawer>
              <Drawer label="Money out" title="Record money out"><MoneyForm direction="OUT" accounts={snap.accounts} today={today} /></Drawer>
              <Drawer label="Money to collect" title="Add money to collect"><DueForm direction="IN" /></Drawer>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
