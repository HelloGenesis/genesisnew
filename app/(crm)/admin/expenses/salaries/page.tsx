import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { AddPanel, Badge, Card, Empty, Field, PageHead, Select, Stats, Table } from "@/components/crm/ui";
import { EarningsFields, StatutoryFields } from "@/components/crm/salary-slip-view";
import { money, todayIst } from "@/lib/crm/catalog";
import { emailConfigured } from "@/lib/crm/notify";
import { PAID_VIA, monthName, slipFigures, sumLines } from "@/lib/crm/payroll";
import { advanceBalance, getRun, listAdvances, listClaims, listEmployees, listSlips, payrollSettings } from "@/lib/crm/payroll-store";
import { receiptUrl } from "@/lib/crm/receipts";
import { requireStaff } from "@/lib/crm/session";
import { sheetUrl } from "@/lib/crm/sheets";

import { approveRun, decideClaim, emailMonthSlips, makeMonthSlips, markRunPaidAction, reopenRun, saveEmployeeAction, savePayrollCc, syncPayrollNow } from "../../actions/payroll";
import { MoneyTabs } from "../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Salary slips" };

const BASE = "/admin/expenses/salaries";
const STATUS = { draft: { label: "Draft", tone: "muted" }, approved: { label: "Approved · locked", tone: "info" }, paid: { label: "Paid", tone: "good" } } as const;
const short = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));

/**
 * PAYROLL (Genesis, 21 Dec 2026): the month's slips as Genesis's own sheet,
 * run as payroll tools do: make the slips, check them, approve (locks them),
 * pay from the bank file, mark paid, email. Plus claims to approve, advances
 * being recovered, and what salaries cost month by month. Finance and owners.
 */
export default async function SalariesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const params = await searchParams;
  const today = todayIst();
  const current = today.slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") && params.month! <= current ? params.month! : current;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);

  const [people, allSlips, run, claims, advances, settings, sheet] = await Promise.all([listEmployees(), listSlips(), getRun(month), listClaims({ status: ["pending", "approved"] }), listAdvances(), payrollSettings(), sheetUrl("salaries")]);
  const slips = allSlips.filter((s) => s.month === month);
  const rows = slips.map((s) => ({ s, f: slipFigures(s) })).sort((a, b) => a.s.person.name.localeCompare(b.s.person.name));
  const total = (k: "gross" | "totalDeductions" | "net" | "cost" | "reimbursed") => rows.reduce((n, r) => n + r.f[k], 0);
  const active = people.filter((p) => p.active);
  const missing = active.filter((p) => !slips.some((s) => s.employeeId === p.id));
  const unsent = rows.filter((r) => !r.s.sentAt).length;
  const noBank = rows.filter((r) => { const p = people.find((x) => x.id === r.s.employeeId); return !p?.bank?.account && !p?.bank?.upi; }).length;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "—";
  const owing = people.map((p) => ({ p, ...advanceBalance(advances, allSlips, p.id) })).filter((a) => a.balance > 0);
  const pending = claims.filter((c) => c.status === "pending");
  const approved = claims.filter((c) => c.status === "approved");
  const draft = run.status === "draft";

  /* The last 12 months: net pay and what it cost. */
  const trend = Array.from({ length: 12 }, (_, i) => {
    const key = shift(i - 11);
    const of = allSlips.filter((s) => s.month === key).map((s) => slipFigures(s));
    return { key, net: of.reduce((n, f) => n + f.net, 0), cost: of.reduce((n, f) => n + f.cost, 0), people: of.length };
  });
  const top = Math.max(1, ...trend.map((t) => t.cost));

  return (
    <>
      <PageHead kicker="Money" title="Salary slips" sub={<span className="inline-flex flex-wrap items-center gap-2">{monthName(month)} <Badge tone={STATUS[run.status].tone}>{STATUS[run.status].label}</Badge></span>}>
        <Link href={`${BASE}?month=${shift(-1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">← {monthName(shift(-1))}</Link>
        {month !== current && <Link href={`${BASE}?month=${shift(1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">{monthName(shift(1))} →</Link>}
        {slips.length > 0 && <a href={`${BASE}/export?month=${month}`} download className="crm-btn crm-btn-primary crm-btn-sm">Export {monthName(month)} (Excel)</a>}
        {allSlips.length > 0 && <a href={`${BASE}/export?all=1`} download className="crm-btn crm-btn-secondary crm-btn-sm">Export all months</a>}
        {sheet && <a href={sheet} target="_blank" rel="noreferrer" className="crm-btn crm-btn-secondary crm-btn-sm">Google Sheet ↗</a>}
        <Link href={`${BASE}/import`} className="crm-btn crm-btn-secondary crm-btn-sm">Import past salaries</Link>
      </PageHead>
      <MoneyTabs active="salaries" />
      <Stats
        items={[
          { label: "On the payroll", value: String(active.length), hint: missing.length ? `${missing.length} without a slip this month` : active.length ? "Everyone has a slip" : undefined },
          { label: "Gross", value: money(total("gross")), hint: `${rows.length} slip${rows.length === 1 ? "" : "s"}` },
          { label: "Net pay", value: money(total("net")), hint: `${money(total("totalDeductions"))} deducted${total("reimbursed") ? ` · ${money(total("reimbursed"))} claims` : ""}` },
          { label: "Cost to Genesis", value: money(total("cost")), hint: "With employer PF and ESI" },
        ]}
      />

      {/* The run, step by step. */}
      <Card title={`${monthName(month)} payroll`} fold={false}>
        <ol className="grid gap-3 text-[0.875rem] md:grid-cols-4">
          {[
            ["1", "Make slips", slips.length ? `${slips.length} made${missing.length ? `, ${missing.length} to go` : ""}` : "From each person’s structure", slips.length > 0 && !missing.length],
            ["2", "Check & approve", draft ? "Half days, absences, claims; approving locks the slips" : `Approved ${run.approvedAt?.slice(0, 10) ?? ""}`, !draft],
            ["3", "Pay & mark paid", run.status === "paid" ? `Paid on ${run.paidOn}` : "Bank transfer file, then the date paid", run.status === "paid"],
            ["4", "Email slips", rows.length ? (unsent ? `${unsent} not sent yet` : "All sent") : "To each person", rows.length > 0 && !unsent],
          ].map(([n, title, hint, ok]) => (
            <li key={String(n)} className={`rounded-lg border p-3 ${ok ? "border-[#16a34a]/40" : "border-[var(--glass-border)]"}`}>
              <span className="text-faint">{ok ? "✓" : n}</span> <span className="font-medium text-bone">{title}</span>
              <span className="mt-1 block text-[0.75rem] text-ash">{hint}</span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {draft && missing.length > 0 && (
            <ActionForm action={makeMonthSlips} submit={`Make ${missing.length} slip${missing.length === 1 ? "" : "s"}`} inline>
              <input type="hidden" name="month" value={month} />
            </ActionForm>
          )}
          {draft && slips.length > 0 && (
            <ActionForm action={approveRun} submit="Approve payroll" tone={missing.length ? "secondary" : "primary"} inline confirm={`Approve ${monthName(month)}'s ${slips.length} slip${slips.length === 1 ? "" : "s"} (net ${money(total("net"))})? They lock until reopened.`}>
              <input type="hidden" name="month" value={month} />
            </ActionForm>
          )}
          {!draft && slips.length > 0 && (
            <a href={`${BASE}/export?month=${month}&format=bank`} download className="crm-btn crm-btn-secondary crm-btn-sm">Bank transfer file (CSV)</a>
          )}
          {run.status === "approved" && (
            <ActionForm action={markRunPaidAction} submit="Mark paid" inline>
              <input type="hidden" name="month" value={month} />
              <input name="paidOn" type="date" required defaultValue={today} className="crm-input !w-auto" aria-label="Paid on" />
            </ActionForm>
          )}
          {unsent > 0 && emailConfigured() && (
            <ActionForm action={emailMonthSlips} submit={`Email ${unsent} slip${unsent === 1 ? "" : "s"}`} tone="secondary" inline confirm={`Email ${unsent} salary slip${unsent === 1 ? "" : "s"} for ${monthName(month)} to each person${settings.cc?.length ? `, copying ${settings.cc.join(", ")}` : ""}?`}>
              <input type="hidden" name="month" value={month} />
            </ActionForm>
          )}
          {!draft && (
            <ActionForm action={reopenRun} submit="Reopen" tone="secondary" inline confirm={`Reopen ${monthName(month)}? Slips can be changed again${run.status === "paid" ? "; it stays recorded as paid in Expenses" : ""}.`}>
              <input type="hidden" name="month" value={month} />
            </ActionForm>
          )}
        </div>
        {!draft && noBank > 0 && <p className="mt-2 text-[0.75rem] text-faint">{noBank} {noBank === 1 ? "person has" : "people have"} no bank account or UPI saved; add it on their page for the bank file.</p>}

        <div className="mt-5">
          {rows.length === 0 ? (
            <Empty>{active.length ? `No slips for ${monthName(month)} yet. “Make slips” starts one for everyone from their salary structure.` : "Add your people below first, with their salary structure."}</Empty>
          ) : (
            <Table head={["Name", "Gross", "Loss of pay", "PF · ESI · PT · TDS", "Advance", "Claims", "Net pay", "Emailed", ""]}>
              {rows.map(({ s, f }) => (
                <tr key={s.employeeId}>
                  <td className="text-bone">
                    <Link href={`${BASE}/${month}/${s.employeeId}`} className="hover:underline">{s.person.name}</Link>
                    {s.person.designation && <span className="block text-[0.75rem] text-faint">{s.person.designation}</span>}
                  </td>
                  <td className="whitespace-nowrap">{money(f.gross)}</td>
                  <td className="whitespace-nowrap">{f.halfDayCut + f.absenceCut ? <>{money(f.halfDayCut + f.absenceCut)}<span className="block text-[0.75rem] text-faint">{[s.halfDays && `${s.halfDays} half`, s.absences && `${s.absences} absent`].filter(Boolean).join(", ")}</span></> : "—"}</td>
                  <td className="whitespace-nowrap">{f.pf + f.esi + f.pt + f.tds ? money(f.pf + f.esi + f.pt + f.tds) : "—"}</td>
                  <td className="whitespace-nowrap">{f.advance ? money(f.advance) : "—"}</td>
                  <td className="whitespace-nowrap">{f.reimbursed ? `+${money(f.reimbursed)}` : "—"}</td>
                  <td className="whitespace-nowrap font-medium text-bone">{money(f.net)}</td>
                  <td>{s.sentAt ? <Badge tone="good">{s.sentAt.slice(0, 10)}</Badge> : <Badge>Not yet</Badge>}</td>
                  <td className="whitespace-nowrap text-right">
                    <Link href={`${BASE}/${month}/${s.employeeId}`} className="crm-btn crm-btn-secondary crm-btn-sm">{draft ? "Edit" : "Open"}</Link>{" "}
                    <a href={`${BASE}/export?month=${month}&person=${s.employeeId}`} download className="crm-btn crm-btn-secondary crm-btn-sm">Excel</a>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={`Claims to approve${pending.length ? ` (${pending.length})` : ""}`}>
          {pending.length === 0 && approved.length === 0 ? (
            <p className="text-[0.875rem] text-ash">No claims waiting. Add one from a person’s page: travel, a shoot expense, anything they paid for Genesis.</p>
          ) : (
            <ul className="divide-y divide-[var(--glass-border)]">
              {[...pending, ...approved].map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[0.875rem]">
                  <span className="min-w-0">
                    <Link href={`${BASE}/person/${c.employeeId}`} className="text-bone hover:underline">{nameOf(c.employeeId)}</Link> · {c.what}
                    <span className="block text-[0.75rem] text-faint">{c.date}{c.receipt && <> · <a href={receiptUrl(c.receipt.id)} target="_blank" rel="noreferrer" className="underline">receipt</a></>}{c.status === "approved" && " · approved, goes on the next slip"}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-bone">{money(c.amount)}</span>
                    {c.status === "pending" && (
                      <>
                        <ActionForm action={decideClaim} submit="Approve" inline><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="approved" /></ActionForm>
                        <ActionForm action={decideClaim} submit="Reject" tone="secondary" inline confirm={`Reject ${nameOf(c.employeeId)}'s claim for ${c.what}?`}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="rejected" /></ActionForm>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Advances being recovered">
          {owing.length === 0 ? (
            <p className="text-[0.875rem] text-ash">No advances outstanding. Give one from a person’s page; it comes off their slips each month.</p>
          ) : (
            <Table head={["Person", "Given", "Recovered", "Left", "Next slip"]}>
              {owing.map((a) => (
                <tr key={a.p.id}>
                  <td><Link href={`${BASE}/person/${a.p.id}`} className="text-bone hover:underline">{a.p.name}</Link></td>
                  <td>{money(a.given)}</td>
                  <td>{money(a.recovered)}</td>
                  <td className="text-bone">{money(a.balance)}</td>
                  <td>{money(a.suggested)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <Card title="Salaries over the last 12 months">
        <div className="flex h-40 items-end gap-1.5" role="img" aria-label="Cost to Genesis each month">
          {trend.map((t) => (
            <Link key={t.key} href={`${BASE}?month=${t.key}`} className="group flex h-full flex-1 flex-col justify-end" title={`${monthName(t.key)}: net ${money(t.net)}, cost ${money(t.cost)}, ${t.people} slips`}>
              <span className={`block rounded-t ${t.key === month ? "bg-[var(--brand-ink)]" : "bg-[var(--hover-wash)] group-hover:bg-[var(--brand-ink)]/60"}`} style={{ height: `${t.cost ? Math.max(3, (t.cost / top) * 100) : 0}%` }} />
              <span className="mt-1 text-center text-[0.6875rem] text-faint">{short(t.key)}</span>
            </Link>
          ))}
        </div>
        <p className="mt-2 text-[0.75rem] text-faint">Cost to Genesis each month (gross earned, employer PF and ESI, claims). Click a month to open it.</p>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card title={`People (${active.length})`}>
            {people.length === 0 ? (
              <p className="text-ash">No one yet. Add your first person below.</p>
            ) : (
              <Table head={["Name", "Designation", "Gross a month", "Statutory", "Email · bank", ""]}>
                {people.map((p) => (
                  <tr key={p.id} className={p.active ? "" : "opacity-60"}>
                    <td className="text-bone">{p.name}{!p.active && <span className="block text-[0.75rem] text-faint">Left{p.exitDate ? ` ${p.exitDate}` : ""}</span>}{p.department && <span className="block text-[0.75rem] text-faint">{p.department}</span>}</td>
                    <td>{p.designation ?? "—"}</td>
                    <td className="whitespace-nowrap">{money(sumLines(p.earnings))}</td>
                    <td className="text-[0.75rem]">{[p.statutory?.pf && "PF", p.statutory?.esi && "ESI", p.statutory?.pt && "PT", p.statutory?.tds && "TDS"].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="text-[0.75rem]">{p.email ? "✓ email" : <span className="text-faint">no email</span>} · {p.bank?.account || p.bank?.upi ? "✓ bank" : <span className="text-faint">no bank</span>}</td>
                    <td className="text-right"><Link href={`${BASE}/person/${p.id}`} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link></td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <AddPanel label="Add a person to the payroll" open={people.length === 0}>
            <ActionForm action={saveEmployeeAction} submit="Add person">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Name"><input name="name" required className="crm-input" /></Field>
                <Field label="Designation"><input name="designation" className="crm-input" placeholder="Influencer Marketing Executive" /></Field>
                <Field label="Department"><input name="department" className="crm-input" placeholder="Influence" /></Field>
                <Field label="Location"><input name="location" className="crm-input" defaultValue="Mumbai" /></Field>
                <Field label="Joining date"><input name="joiningDate" type="date" className="crm-input" /></Field>
                <Field label="Email" hint="Where their slip is sent."><input name="email" type="email" className="crm-input" /></Field>
                <Field label="Paid via"><Select name="paidVia" required defaultValue="Bank transfer" options={PAID_VIA.map((p) => [p, p] as const)} /></Field>
                <Field label="Sex" hint="For the professional tax slab."><Select name="sex" defaultValue="" options={[["M", "Male"], ["F", "Female"]]} placeholder="—" /></Field>
              </div>
              <EarningsFields lines={[]} />
              <StatutoryFields />
              <input type="hidden" name="leavePaid" value="12" />
              <input type="hidden" name="leaveSick" value="6" />
              <p className="text-[0.75rem] text-faint">Bank details, PAN, UAN and leave are on their page, which opens next.</p>
            </ActionForm>
          </AddPanel>
        </div>
        <div className="space-y-6">
          <Card title="Google Sheet">
            <p className="text-[0.875rem] text-ash">“Genesis CRM · Salaries” in the company Drive: a Summary of every month, then a tab per month with each person’s slip. It updates itself within a minute of any change. The per-day working is never in it.</p>
            <div className="mt-3"><ActionForm action={syncPayrollNow} submit={sheet ? "Update sheet now" : "Make the Google Sheet"} tone="secondary" inline /></div>
          </Card>
          <Card title="Also send each slip to">
            <ActionForm action={savePayrollCc} submit="Save" tone="secondary">
              <Field label="Emails, comma separated" hint="Copied on every slip email (your accountant, HR). Leave empty for none.">
                <input name="cc" defaultValue={(settings.cc ?? []).join(", ")} className="crm-input" />
              </Field>
            </ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
