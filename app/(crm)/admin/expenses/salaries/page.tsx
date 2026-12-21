import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Field, PageHead, Stats, Table } from "@/components/crm/ui";
import { money, todayIst } from "@/lib/crm/catalog";
import { financialYear, monthName, slipFigures, sumLines } from "@/lib/crm/payroll";
import { advanceBalance, listAdvances, listClaims, listEmployees, listRuns, listSlips, payrollSettings } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";

import { savePayrollCc } from "../../actions/payroll";


export const dynamic = "force-dynamic";
export const metadata = { title: "Payroll" };

const BASE = "/admin/expenses/salaries";
const STATUS = { draft: { label: "Draft", tone: "muted" }, approved: { label: "Approved · locked", tone: "info" }, paid: { label: "Paid", tone: "good" } } as const;
const short = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));

/**
 * PAYROLL OVERVIEW (Genesis, 21 Dec 2026, after Zoho Payroll): a setup
 * checklist until everything's in place, this month's payroll with the next
 * step, what needs a look, the last 12 months and recent pay runs. The work
 * itself is on the pages in the payroll menu.
 */
export default async function PayrollOverview({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const { month: asked } = await searchParams;
  /* Old links to a month (/salaries?month=2026-10) open that month's run. */
  if (asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) redirect(`${BASE}/run?month=${asked}`);

  const today = todayIst();
  const month = today.slice(0, 7);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  const [people, allSlips, runs, claims, advances, settings] = await Promise.all([listEmployees(), listSlips(), listRuns(), listClaims({ status: ["pending"] }), listAdvances(), payrollSettings()]);

  const active = people.filter((p) => p.active);
  const runOf = (key: string) => runs.find((r) => r.month === key) ?? { month: key, status: "draft" as const };
  const run = runOf(month);
  const slips = allSlips.filter((s) => s.month === month);
  const figures = slips.map((s) => slipFigures(s));
  const net = figures.reduce((n, f) => n + f.net, 0);
  const missing = active.filter((p) => !slips.some((s) => s.employeeId === p.id));
  const unsent = slips.filter((s) => !s.sentAt).length;
  const fy = financialYear(month);
  const fyCost = allSlips.filter((s) => s.month >= fy.from && s.month <= fy.to).reduce((n, s) => n + slipFigures(s).cost, 0);
  const lastMonth = allSlips.filter((s) => s.month === shift(-1)).reduce((n, s) => n + slipFigures(s).net, 0);
  const noBank = active.filter((p) => !p.bank?.account && !p.bank?.upi);
  const noEmail = active.filter((p) => !p.email);
  const noPay = active.filter((p) => sumLines(p.earnings) === 0);
  const owing = people.map((p) => advanceBalance(advances, allSlips, p.id)).filter((a) => a.balance > 0);
  const lastUnpaid = runOf(shift(-1));
  const hadSlipsLastMonth = allSlips.some((s) => s.month === shift(-1));

  /* Setup, as Zoho's "Get started": each step done or a link to do it. */
  const setup = [
    { label: "Add your people", hint: "Name, role, joining date.", done: active.length > 0, href: `${BASE}/people/new`, cta: "Add a person" },
    { label: "Salary structure for everyone", hint: "Basic, HRA and the rest, a month.", done: active.length > 0 && noPay.length === 0, href: `${BASE}/people`, cta: noPay.length ? `${noPay.length} to fill` : "Open people" },
    { label: "Bank account or UPI", hint: "For the bank transfer file.", done: active.length > 0 && noBank.length === 0, href: `${BASE}/people?missing=bank`, cta: noBank.length ? `${noBank.length} missing` : "Open people" },
    { label: "Email for each payslip", hint: "Slips go straight to each person.", done: active.length > 0 && noEmail.length === 0, href: `${BASE}/people?missing=email`, cta: noEmail.length ? `${noEmail.length} missing` : "Open people" },
    { label: "Who gets a copy of every slip", hint: "Your accountant or HR (optional).", done: Boolean(settings.cc?.length), href: "#copies", cta: "Set it" },
    { label: "Run your first payroll", hint: "Make, approve, pay, email.", done: runs.some((r) => r.status !== "draft"), href: `${BASE}/run`, cta: "Run payroll" },
  ];
  const doneSteps = setup.filter((s) => s.done).length;

  /* This month's next step. */
  const next =
    active.length === 0 ? { label: "Add your first person", href: `${BASE}/people/new` }
    : run.status === "draft" && missing.length ? { label: `Make ${missing.length} slip${missing.length === 1 ? "" : "s"}`, href: `${BASE}/run?month=${month}` }
    : run.status === "draft" ? { label: "Check & approve", href: `${BASE}/run?month=${month}` }
    : run.status === "approved" ? { label: "Pay & mark paid", href: `${BASE}/run?month=${month}` }
    : unsent ? { label: `Email ${unsent} slip${unsent === 1 ? "" : "s"}`, href: `${BASE}/run?month=${month}` }
    : { label: "Open this month", href: `${BASE}/run?month=${month}` };

  const attention = [
    claims.length && { text: `${claims.length} reimbursement claim${claims.length === 1 ? "" : "s"} to approve`, href: "/admin/finance/expenses?view=approvals", tone: "warn" as const },
    hadSlipsLastMonth && lastUnpaid.status !== "paid" && { text: `${monthName(shift(-1))} payroll isn't marked paid`, href: `${BASE}/run?month=${shift(-1)}`, tone: "warn" as const },
    noBank.length && { text: `${noBank.length} ${noBank.length === 1 ? "person has" : "people have"} no bank account or UPI`, href: `${BASE}/people?missing=bank`, tone: "muted" as const },
    noEmail.length && { text: `${noEmail.length} ${noEmail.length === 1 ? "person has" : "people have"} no email for slips`, href: `${BASE}/people?missing=email`, tone: "muted" as const },
    owing.length && { text: `${owing.length} advance${owing.length === 1 ? "" : "s"} being recovered (${money(owing.reduce((n, a) => n + a.balance, 0))} left)`, href: `${BASE}/people`, tone: "info" as const },
  ].filter((a): a is { text: string; href: string; tone: "warn" | "muted" | "info" } => Boolean(a));

  const trend = Array.from({ length: 12 }, (_, i) => {
    const key = shift(i - 11);
    const of = allSlips.filter((s) => s.month === key).map((s) => slipFigures(s));
    return { key, net: of.reduce((n, f) => n + f.net, 0), cost: of.reduce((n, f) => n + f.cost, 0), people: of.length };
  });
  const top = Math.max(1, ...trend.map((t) => t.cost));
  const recent = [...new Set(allSlips.map((s) => s.month))].sort().reverse().slice(0, 6);

  return (
    <>
      <PageHead kicker="Money" title="Payroll" sub="Salaries, slips, claims and advances for Genesis's own team.">
        <Link href={next.href} className="crm-btn crm-btn-primary crm-btn-sm">{next.label}</Link>
        <Link href={`${BASE}/people/new`} className="crm-btn crm-btn-secondary crm-btn-sm">Add a person</Link>
      </PageHead>

      {doneSteps < setup.length && (
        <section className="crm-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--brand-ink)]/15 px-5 py-4">
            <div>
              <h2 className="text-[1.0625rem] font-semibold text-bone">Get payroll ready</h2>
              <p className="text-[0.8125rem] text-ash">Finish these once and every month is a few clicks.</p>
            </div>
            <div className="flex items-center gap-3 text-[0.875rem] text-bone">
              <span className="block h-1.5 w-32 overflow-hidden rounded-full bg-[var(--hover-wash)]"><span className="block h-full rounded-full bg-[#16a34a]" style={{ width: `${(doneSteps / setup.length) * 100}%` }} /></span>
              {doneSteps}/{setup.length} done
            </div>
          </div>
          <ol className="divide-y divide-[var(--glass-border)]">
            {setup.map((s, i) => (
              <li key={s.label} className="flex items-center gap-4 px-5 py-3">
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[0.8125rem] font-semibold ${s.done ? "bg-[#16a34a] text-white" : "border border-[var(--glass-border)] text-ash"}`}>{s.done ? "✓" : i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[0.9375rem] ${s.done ? "text-ash" : "font-medium text-bone"}`}>{s.label}</span>
                  <span className="block text-[0.75rem] text-faint">{s.hint}</span>
                </span>
                {s.done ? <span className="text-[0.75rem] font-semibold tracking-wide text-[#16a34a]">DONE</span> : <Link href={s.href} className="crm-btn crm-btn-secondary crm-btn-sm">{s.cta}</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <Stats
        items={[
          { label: "On the payroll", value: String(active.length), hint: `${people.length - active.length} past`, href: `${BASE}/people` },
          { label: `${monthName(month)} net pay`, value: money(net), hint: `${slips.length} slip${slips.length === 1 ? "" : "s"} · ${STATUS[run.status].label}`, href: `${BASE}/run?month=${month}` },
          { label: `${monthName(shift(-1))} net pay`, value: money(lastMonth), hint: lastUnpaid.status === "paid" ? `Paid ${lastUnpaid.paidOn ?? ""}` : STATUS[lastUnpaid.status].label, href: `${BASE}/run?month=${shift(-1)}` },
          { label: `Cost · ${fy.label}`, value: money(fyCost), hint: "Gross earned, employer PF/ESI, claims", href: "/admin/finance/reports?r=payroll" },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card title={`${monthName(month)} payroll`} fold={false} action={<Badge tone={STATUS[run.status].tone}>{STATUS[run.status].label}</Badge>}>
          <ol className="grid gap-3 text-[0.875rem] sm:grid-cols-4">
            {[
              ["Make slips", slips.length > 0 && !missing.length, slips.length ? `${slips.length} made${missing.length ? `, ${missing.length} to go` : ""}` : "Not started"],
              ["Approve", run.status !== "draft", run.status !== "draft" ? "Locked" : "Waiting"],
              ["Pay", run.status === "paid", run.status === "paid" ? `Paid ${run.paidOn ?? ""}` : "Not yet"],
              ["Email slips", slips.length > 0 && !unsent, slips.length ? (unsent ? `${unsent} to send` : "All sent") : "—"],
            ].map(([label, ok, hint], i) => (
              <li key={String(label)} className={`rounded-lg border p-3 ${ok ? "border-[#16a34a]/40" : "border-[var(--glass-border)]"}`}>
                <span className="text-faint">{ok ? "✓" : i + 1}</span> <span className="font-medium text-bone">{label}</span>
                <span className="mt-1 block text-[0.75rem] text-ash">{hint}</span>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Link href={next.href} className="crm-btn crm-btn-primary crm-btn-sm">{next.label} →</Link>
            <span className="text-[0.8125rem] text-ash">Net so far {money(net)}</span>
          </div>
        </Card>

        <Card title="Needs a look" fold={false}>
          {attention.length === 0 ? (
            <p className="text-[0.875rem] text-ash">Nothing waiting. ✓</p>
          ) : (
            <ul className="space-y-2">
              {attention.map((a) => (
                <li key={a.text}>
                  <Link href={a.href} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--glass-border)] px-3 py-2 text-[0.875rem] text-bone hover:bg-[var(--hover-wash)]">
                    <span className="flex items-center gap-2"><Badge tone={a.tone}>●</Badge>{a.text}</span>
                    <span aria-hidden className="text-faint">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Salaries over the last 12 months">
        <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Cost to Genesis each month">
          {trend.map((t) => (
            <Link key={t.key} href={`${BASE}/run?month=${t.key}`} className="group flex h-full flex-1 flex-col justify-end" title={`${monthName(t.key)}: net ${money(t.net)}, cost ${money(t.cost)}, ${t.people} slips`}>
              <span className={`block rounded-t ${t.key === month ? "bg-[var(--brand-ink)]" : "bg-[var(--hover-wash)] group-hover:bg-[var(--brand-ink)]/60"}`} style={{ height: `${t.cost ? Math.max(3, (t.cost / top) * 100) : 0}%` }} />
              <span className="mt-1 text-center text-[0.6875rem] text-faint">{short(t.key)}</span>
            </Link>
          ))}
        </div>
        <p className="mt-2 text-[0.75rem] text-faint">Cost to Genesis each month (gross earned, employer PF and ESI, claims). Click a month to open it.</p>
      </Card>

      <Card title="Recent pay runs" action={<Link href={`${BASE}/history`} className="crm-btn crm-btn-secondary crm-btn-sm">All pay runs</Link>}>
        {recent.length === 0 ? (
          <p className="text-[0.875rem] text-ash">No pay runs yet.</p>
        ) : (
          <Table head={["Month", "People", "Net pay", "Status", ""]}>
            {recent.map((key) => {
              const of = allSlips.filter((s) => s.month === key);
              const r = runOf(key);
              return (
                <tr key={key}>
                  <td className="text-bone"><Link href={`${BASE}/run?month=${key}`} className="hover:underline">{monthName(key)}</Link></td>
                  <td>{of.length}</td>
                  <td>{money(of.reduce((n, s) => n + slipFigures(s).net, 0))}</td>
                  <td><Badge tone={STATUS[r.status].tone}>{r.status === "paid" && r.paidOn ? `Paid ${r.paidOn}` : STATUS[r.status].label}</Badge></td>
                  <td className="text-right"><Link href={`${BASE}/run?month=${key}`} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link></td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <div id="copies">
        <Card title="Who gets a copy of every slip">
          <ActionForm action={savePayrollCc} submit="Save" tone="secondary">
            <Field label="Emails, comma separated" hint="Copied on every slip email (your accountant, HR). Leave empty for none.">
              <input name="cc" defaultValue={(settings.cc ?? []).join(", ")} className="crm-input" />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
