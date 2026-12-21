import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { AddPanel, Badge, Card, Empty, Field, PageHead, Select, Stats, Table } from "@/components/crm/ui";
import { EarningsFields } from "@/components/crm/salary-slip-view";
import { money, todayIst } from "@/lib/crm/catalog";
import { emailConfigured } from "@/lib/crm/notify";
import { PAID_VIA, monthName, slipFigures, sumLines } from "@/lib/crm/payroll";
import { listEmployees, listSlips, payrollSettings } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";
import { sheetUrl } from "@/lib/crm/sheets";

import { emailMonthSlips, makeMonthSlips, saveEmployeeAction, savePayrollCc, syncPayrollNow } from "../../actions/payroll";
import { MoneyTabs } from "../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Salary slips" };

const BASE = "/admin/expenses/salaries";

/** Each person's salary structure and their slip for the month, as Genesis's own sheet. Finance and owners. */
export default async function SalariesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const params = await searchParams;
  const today = todayIst();
  const current = today.slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") && params.month! <= current ? params.month! : current;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);

  const [people, slips, allSlips, settings, sheet] = await Promise.all([listEmployees(), listSlips(month), listSlips(), payrollSettings(), sheetUrl("salaries")]);
  const rows = slips.map((s) => ({ s, f: slipFigures(s) })).sort((a, b) => a.s.person.name.localeCompare(b.s.person.name));
  const gross = rows.reduce((n, r) => n + r.f.gross, 0);
  const cuts = rows.reduce((n, r) => n + r.f.totalDeductions, 0);
  const net = rows.reduce((n, r) => n + r.f.net, 0);
  const active = people.filter((p) => p.active);
  const missing = active.filter((p) => !slips.some((s) => s.employeeId === p.id));
  const unsent = rows.filter((r) => !r.s.sentAt).length;

  return (
    <>
      <PageHead kicker="Money" title="Salary slips" sub={monthName(month)}>
        <Link href={`${BASE}?month=${shift(-1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">← {monthName(shift(-1))}</Link>
        {month !== current && <Link href={`${BASE}?month=${shift(1)}`} className="crm-btn crm-btn-secondary crm-btn-sm">{monthName(shift(1))} →</Link>}
        {slips.length > 0 && <a href={`${BASE}/export?month=${month}`} download className="crm-btn crm-btn-primary crm-btn-sm">Export {monthName(month)} (Excel)</a>}
        {allSlips.length > 0 && <a href={`${BASE}/export?all=1`} download className="crm-btn crm-btn-secondary crm-btn-sm">Export all months</a>}
        {sheet && <a href={sheet} target="_blank" rel="noreferrer" className="crm-btn crm-btn-secondary crm-btn-sm">Google Sheet ↗</a>}
      </PageHead>
      <MoneyTabs active="salaries" />
      <Stats
        items={[
          { label: "People on payroll", value: String(active.length), hint: missing.length ? `${missing.length} without a slip this month` : active.length ? "Everyone has a slip" : undefined },
          { label: "Gross", value: money(gross), hint: `${rows.length} slip${rows.length === 1 ? "" : "s"}` },
          { label: "Deductions", value: money(cuts), hint: "Half days, absences, other" },
          { label: "Net pay", value: money(net), hint: unsent ? `${unsent} not emailed yet` : rows.length ? "All emailed" : undefined },
        ]}
      />

      <Card
        title={`${monthName(month)} slips`}
        fold={false}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {missing.length > 0 && (
              <ActionForm action={makeMonthSlips} submit={`Make ${missing.length} slip${missing.length === 1 ? "" : "s"}`} inline>
                <input type="hidden" name="month" value={month} />
              </ActionForm>
            )}
            {unsent > 0 && emailConfigured() && (
              <ActionForm action={emailMonthSlips} submit={`Email ${unsent} slip${unsent === 1 ? "" : "s"}`} tone="secondary" inline confirm={`Email ${unsent} salary slip${unsent === 1 ? "" : "s"} for ${monthName(month)} to each person${settings.cc?.length ? `, copying ${settings.cc.join(", ")}` : ""}?`}>
                <input type="hidden" name="month" value={month} />
              </ActionForm>
            )}
          </div>
        }
      >
        {rows.length === 0 ? (
          <Empty>{active.length ? `No slips for ${monthName(month)} yet. “Make slips” starts one for everyone from their salary structure.` : "Add your people below first, with their salary structure."}</Empty>
        ) : (
          <Table head={["Name", "Gross", "Half days", "Absences", "Deductions", "Net pay", "Emailed", ""]}>
            {rows.map(({ s, f }) => (
              <tr key={s.employeeId}>
                <td className="text-bone">
                  <Link href={`${BASE}/${month}/${s.employeeId}`} className="hover:underline">{s.person.name}</Link>
                  {s.person.designation && <span className="block text-[0.75rem] text-faint">{s.person.designation}</span>}
                </td>
                <td className="whitespace-nowrap">{money(f.gross)}</td>
                <td>{s.halfDays || "—"}</td>
                <td>{s.absences || "—"}</td>
                <td className="whitespace-nowrap">{f.totalDeductions ? money(f.totalDeductions) : "—"}</td>
                <td className="whitespace-nowrap text-bone">{money(f.net)}</td>
                <td>{s.sentAt ? <Badge tone="good">{s.sentAt.slice(0, 10)}</Badge> : <Badge>Not yet</Badge>}</td>
                <td className="whitespace-nowrap text-right">
                  <Link href={`${BASE}/${month}/${s.employeeId}`} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link>{" "}
                  <a href={`${BASE}/export?month=${month}&person=${s.employeeId}`} download className="crm-btn crm-btn-secondary crm-btn-sm">Excel</a>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <AddPanel label="Add a person to the payroll">
            <ActionForm action={saveEmployeeAction} submit="Add person" reset>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name"><input name="name" required className="crm-input" /></Field>
                <Field label="Designation"><input name="designation" className="crm-input" placeholder="Influencer Marketing Executive" /></Field>
                <Field label="Location"><input name="location" className="crm-input" defaultValue="Mumbai" /></Field>
                <Field label="Joining date"><input name="joiningDate" type="date" className="crm-input" /></Field>
                <Field label="Email" hint="Where their slip is sent."><input name="email" type="email" className="crm-input" /></Field>
                <Field label="Paid via"><Select name="paidVia" required defaultValue="Bank transfer" options={PAID_VIA.map((p) => [p, p] as const)} /></Field>
              </div>
              <EarningsFields lines={[]} />
            </ActionForm>
          </AddPanel>
          <Card title="People and their salary structure">
            {people.length === 0 ? (
              <p className="text-ash">No one yet.</p>
            ) : (
              <Table head={["Name", "Designation", "Gross a month", "Email", ""]}>
                {people.map((p) => (
                  <tr key={p.id} className={p.active ? "" : "opacity-60"}>
                    <td className="text-bone">{p.name}{!p.active && <span className="block text-[0.75rem] text-faint">Left</span>}</td>
                    <td>{p.designation ?? "—"}</td>
                    <td className="whitespace-nowrap">{money(sumLines(p.earnings))}</td>
                    <td>{p.email ?? <span className="text-faint">Add to email slips</span>}</td>
                    <td className="text-right"><Link href={`${BASE}/person/${p.id}`} className="crm-btn crm-btn-secondary crm-btn-sm">Edit</Link></td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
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
