import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, PageHead, Stats, Table } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { monthName } from "@/lib/crm/payroll";
import { checkImport, expenseReference } from "@/lib/crm/payroll-import";
import { existingExpenseKeys, existingSlips, importDraft, lastImport, matchPeople } from "@/lib/crm/payroll-import-store";
import { requireStaff } from "@/lib/crm/session";

import { confirmPayrollImport, discardPayrollImport, uploadPayrollImport } from "../../../actions/payroll-import";
import { MoneyTabs } from "../../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import past salaries" };

const BASE = "/admin/expenses/salaries";
const CATEGORY: Record<string, string> = { SALARY: "Salary", FREELANCER: "Freelancer", RENT: "Office rent & rentals", OTHER: "Other", MARKETING: "Marketing" };
const fmtDay = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/**
 * IMPORT (Genesis, 21 Dec 2026: "load everything" from the old salary
 * workbook): upload the prepared file, see exactly what will go in (people,
 * each month's slips with their net checked against what was paid, other
 * spend), then import. Safe to repeat: what's already here is skipped.
 */
export default async function ImportPage() {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const [draft, last] = await Promise.all([importDraft(), lastImport()]);
  const check = draft ? checkImport(draft.raw) : null;
  const matched = check ? await matchPeople(check.file) : new Map();
  const [taken, knownExpenses] = check ? await Promise.all([existingSlips(check.file, matched), existingExpenseKeys(check.file)]) : [new Set<string>(), new Set<string>()];

  const months = check ? [...new Set(check.slips.map((s) => s.slip.month))].sort() : [];
  const slipTotal = check?.slips.reduce((n, s) => n + s.net, 0) ?? 0;
  const expenseTotal = check?.file.expenses.reduce((n, e) => n + e.amount, 0) ?? 0;

  return (
    <>
      <PageHead kicker="Money" title="Import past salaries" sub="People, their slips month by month and other spend, from a prepared file.">
        <Link href={BASE} className="crm-btn crm-btn-secondary crm-btn-sm">← Salary slips</Link>
      </PageHead>
      <MoneyTabs active="salaries" />

      {!draft && (
        <Card title="Upload the file" fold={false}>
          <p className="mb-4 text-sm text-ash">A .json import file. Nothing is saved until you&apos;ve seen the preview and pressed Import.</p>
          <ActionForm action={uploadPayrollImport} submit="Upload and preview">
            <input name="file" type="file" accept=".json,application/json" required className="crm-input" />
          </ActionForm>
        </Card>
      )}

      {draft && check && (
        <>
          <Stats
            items={[
              { label: "People", value: String(check.file.people.length), hint: `${[...matched.values()].filter(Boolean).length} already on the payroll` },
              { label: "Slips", value: String(check.slips.length), hint: months.length ? `${monthName(months[0]!)} to ${monthName(months.at(-1)!)}` : undefined },
              { label: "Net pay on the slips", value: money(slipTotal) },
              { label: "Other expenses", value: String(check.file.expenses.length), hint: money(expenseTotal) },
            ]}
          />

          {check.problems.length > 0 && (
            <Card title={`Problems (${check.problems.length})`} fold={false}>
              <ul className="list-disc space-y-1 pl-5 text-sm text-[color:var(--crm-bad,#f87171)]">
                {check.problems.slice(0, 50).map((p, i) => <li key={i}>{p}</li>)}
              </ul>
              <p className="mt-3 text-sm text-ash">Fix the file and upload it again. Nothing can be imported while there are problems.</p>
            </Card>
          )}

          <Card
            title={`Ready to import · ${draft.fileName}`}
            fold={false}
            action={
              <div className="flex flex-wrap gap-2">
                {check.problems.length === 0 && (
                  <ActionForm action={confirmPayrollImport} submit="Import" inline confirm={`Import ${check.slips.length - taken.size} slips and ${check.file.expenses.length - knownExpenses.size} expenses into the books? Past months are marked paid.`} />
                )}
                <ActionForm action={discardPayrollImport} submit="Discard" tone="secondary" inline />
              </div>
            }
          >
            <p className="text-sm text-ash">
              People with the same name as someone already on the payroll are kept as they are and get the slips. A month that already has a slip for that person is skipped, and so is an expense that was imported before. Months that were still drafts are marked paid on their last day.
            </p>
            {check.file.source && <p className="mt-2 text-sm text-ash">Source: {check.file.source}</p>}
          </Card>

          <Card title={`People (${check.file.people.length})`}>
            <Table head={["Name", "Role", "Joined", "Monthly gross", "Status", ""]}>
              {check.file.people.map((p) => {
                const found = matched.get(p.key);
                return (
                  <tr key={p.key}>
                    <td className="font-medium text-bone">{p.name}</td>
                    <td>{p.designation ?? "—"}</td>
                    <td>{p.joiningDate ? fmtDay(p.joiningDate) : "—"}</td>
                    <td>{money(p.earnings.reduce((n, l) => n + l.amount, 0))}</td>
                    <td>{p.active ? <Badge tone="good">Active</Badge> : <Badge>Left / past</Badge>}</td>
                    <td>{found ? <Badge tone="info">Already here</Badge> : <Badge tone="good">New</Badge>}</td>
                  </tr>
                );
              })}
            </Table>
          </Card>

          {months.map((month) => {
            const rows = check.slips.filter((s) => s.slip.month === month);
            return (
              <Card key={month} title={`${monthName(month)} · ${rows.length} slip${rows.length === 1 ? "" : "s"} · ${money(rows.reduce((n, s) => n + s.net, 0))}`}>
                <Table head={["Person", "Gross", "Taken off", "Added", "Net paid", ""]}>
                  {rows.map(({ slip, name, net, gross, ok }) => (
                    <tr key={slip.person}>
                      <td className="font-medium text-bone">
                        {name}
                        {slip.workingDays !== undefined && <span className="block text-xs text-ash">{slip.workingDays} working days</span>}
                      </td>
                      <td>{money(gross)}</td>
                      <td className="text-sm">{slip.deductions.length ? slip.deductions.map((d) => <span key={d.head} className="block">{d.head}: {money(d.amount)}</span>) : "—"}</td>
                      <td className="text-sm">{slip.additions.length ? slip.additions.map((d) => <span key={d.head} className="block">{d.head}: {money(d.amount)}</span>) : "—"}</td>
                      <td className="font-medium">{money(net)}</td>
                      <td>{!ok ? <Badge tone="bad">Doesn&apos;t add up</Badge> : taken.has(`${slip.month}:${slip.person}`) ? <Badge tone="warn">Already here · skipped</Badge> : <Badge tone="good">✓</Badge>}</td>
                    </tr>
                  ))}
                </Table>
              </Card>
            );
          })}

          {check.file.expenses.length > 0 && (
            <Card title={`Other expenses (${check.file.expenses.length}) · ${money(expenseTotal)}`}>
              <Table head={["Date", "Category", "What", "Paid to", "Amount", ""]}>
                {check.file.expenses.map((e) => (
                  <tr key={e.key}>
                    <td>{fmtDay(e.date)}</td>
                    <td>{CATEGORY[e.category] ?? e.category}</td>
                    <td>
                      {e.description}
                      {e.notes && <span className="block text-xs text-ash">{e.notes}</span>}
                    </td>
                    <td>{e.payee ?? "—"}</td>
                    <td>{money(e.amount)}</td>
                    <td>{knownExpenses.has(expenseReference(e.key)) ? <Badge tone="warn">Already here · skipped</Badge> : <Badge tone="good">✓</Badge>}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </>
      )}

      {last && (
        <Card title="Last import">
          <p className="text-sm text-ash">
            {fmtDay(last.at.slice(0, 10))} · {last.fileName}: {last.people.added} people added ({last.people.matched} already here), {last.slips.added} slips, {last.expenses.added} expenses
            {last.monthsMarkedPaid.length > 0 && `; ${last.monthsMarkedPaid.length} months marked paid`}.
            {last.slips.skipped.length > 0 && ` Skipped: ${last.slips.skipped.join(", ")}.`}
          </p>
        </Card>
      )}
    </>
  );
}
