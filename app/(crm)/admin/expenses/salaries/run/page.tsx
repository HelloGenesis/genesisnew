import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Empty, PageHead, Stats, Table } from "@/components/crm/ui";
import { money, todayIst } from "@/lib/crm/catalog";
import { emailConfigured } from "@/lib/crm/notify";
import { monthName, slipFigures } from "@/lib/crm/payroll";
import { getRun, listEmployees, listSlips, payrollSettings } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";
import { Drawer } from "@/components/crm/drawer";
import { listAccounts, listDues, listEntries, syncDues } from "@/lib/crm/finance-store";
import { outstanding } from "@/lib/crm/finance-calc";

import { PayForm } from "../../../finance/forms";

import { approveRun, emailMonthSlips, makeMonthSlips, markRunPaidAction, reopenRun } from "../../../actions/payroll";

export const dynamic = "force-dynamic";
export const metadata = { title: "Run payroll" };

const BASE = "/admin/expenses/salaries";
const RUN = `${BASE}/run`;
const STATUS = { draft: { label: "Draft", tone: "muted" }, approved: { label: "Approved · locked", tone: "info" }, paid: { label: "Paid", tone: "good" } } as const;

/**
 * RUN PAYROLL: one month, step by step as payroll tools do: make the slips,
 * check them, approve (locks them), pay from the bank file, mark paid, email.
 * Finance and owners.
 */
export default async function RunPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const params = await searchParams;
  const today = todayIst();
  const current = today.slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") && params.month! <= current ? params.month! : current;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);

  const [people, allSlips, run, settings] = await Promise.all([listEmployees(), listSlips(), getRun(month), payrollSettings()]);
  const slips = allSlips.filter((s) => s.month === month);
  const rows = slips.map((s) => ({ s, f: slipFigures(s) })).sort((a, b) => a.s.person.name.localeCompare(b.s.person.name));
  const total = (k: "gross" | "totalDeductions" | "net" | "cost" | "reimbursed") => rows.reduce((n, r) => n + r.f[k], 0);
  const active = people.filter((p) => p.active);
  const missing = active.filter((p) => !slips.some((s) => s.employeeId === p.id));
  const unsent = rows.filter((r) => !r.s.sentAt).length;
  const noBank = rows.filter((r) => { const p = people.find((x) => x.id === r.s.employeeId); return !p?.bank?.account && !p?.bank?.upi; }).length;
  const draft = run.status === "draft";
  /* Paid so far per person, from Finance (partial payments allowed; approving never marks anything paid). */
  await syncDues(today);
  const [accounts, dues, entries] = await Promise.all([listAccounts(false), listDues(false), listEntries(false)]);
  const slipDues = new Map(outstanding(dues.filter((d) => d.sourceType === "slip" && d.sourceId.startsWith(`${month}:`)), entries, today).map((d) => [d.sourceId.slice(8), d]));
  const paidTotal = [...slipDues.values()].reduce((n, d) => n + d.paid, 0);


  return (
    <>
      <PageHead kicker="Money" title={`Run payroll · ${monthName(month)}`} sub={<span className="inline-flex flex-wrap items-center gap-2"><Badge tone={STATUS[run.status].tone}>{STATUS[run.status].label}</Badge></span>}>
        <Link href={`${RUN}?month=${shift(-1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">← {monthName(shift(-1))}</Link>
        {month !== current && <Link href={`${RUN}?month=${shift(1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">{monthName(shift(1))} →</Link>}
        <form action={RUN} className="flex items-center gap-1">
          <input type="month" name="month" defaultValue={month} max={current} className="crm-input !w-auto !py-1 text-[0.875rem]" aria-label="Go to month" />
          <button className="crm-btn crm-btn-secondary crm-btn-sm">Go</button>
        </form>
        {slips.length > 0 && <a href={`${BASE}/export?month=${month}`} download className="crm-btn crm-btn-primary crm-btn-sm">Export {monthName(month)} (Excel)</a>}
        {allSlips.length > 0 && <a href={`${BASE}/export?all=1`} download className="crm-btn crm-btn-secondary crm-btn-sm">Export all months</a>}
      </PageHead>
      <Stats
        items={[
          { label: "On the payroll", value: String(active.length), hint: missing.length ? `${missing.length} without a slip this month` : active.length ? "Everyone has a slip" : undefined },
          { label: "Gross", value: money(total("gross")), hint: `${rows.length} slip${rows.length === 1 ? "" : "s"}` },
          { label: "Net pay", value: money(total("net")), hint: `${money(total("totalDeductions"))} deducted${total("reimbursed") ? ` · ${money(total("reimbursed"))} added` : ""}` },
          { label: "Paid · balance", value: money(paidTotal), hint: `${money(Math.max(0, [...slipDues.values()].reduce((n, d) => n + d.left, 0)))} still to pay`, tone: [...slipDues.values()].some((d) => d.left > 0) ? "warn" : undefined, href: "/admin/finance/payables?q=Salary" },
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
            <Empty>{active.length ? <>No slips for {monthName(month)} yet. “Make slips” starts one for everyone from their salary structure.</> : <>Add your people first, with their salary structure: <Link href={`${BASE}/people/new`} className="underline">add a person</Link>.</>}</Empty>
          ) : (
            <Table head={["Name", "Gross", "Loss of pay", "PF · ESI · PT · TDS", "Advance", "Claims · extras", "Net pay", "Paid", "Balance", "Emailed", ""]}>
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
                  {(() => {
                    const d = slipDues.get(s.employeeId);
                    return (
                      <>
                        <td className="whitespace-nowrap">{d?.paid ? money(d.paid) : "—"}</td>
                        <td className="whitespace-nowrap">
                          {d && d.left > 0 ? (
                            <span className="inline-flex items-center gap-2">
                              <span className="font-medium text-bone">{money(d.left)}</span>
                              <Drawer label="Pay" title={`Pay salary · ${s.person.name}`} tone="ghost"><PayForm due={d} left={d.left} accounts={accounts} today={today} /></Drawer>
                            </span>
                          ) : d && d.status === "PAID" ? <Badge tone="good">Paid</Badge> : "—"}
                        </td>
                      </>
                    );
                  })()}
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

    </>
  );
}
