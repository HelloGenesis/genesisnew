import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge, Card, PageHead, Stats, Table } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { financialYear, monthName, slipFigures } from "@/lib/crm/payroll";
import { listRuns, listSlips } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";


export const dynamic = "force-dynamic";
export const metadata = { title: "Payroll history" };

const BASE = "/admin/expenses/salaries";
const STATUS = { draft: { label: "Draft", tone: "muted" }, approved: { label: "Approved", tone: "info" }, paid: { label: "Paid", tone: "good" } } as const;

/** PAYROLL HISTORY: every month that has slips, by financial year, with totals and status. */
export default async function PayrollHistory({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const { fy: askedFy } = await searchParams;
  const [slips, runs] = await Promise.all([listSlips(), listRuns()]);

  const months = [...new Set(slips.map((s) => s.month))].sort().reverse();
  const years = [...new Map(months.map((m) => [financialYear(m).label, financialYear(m)])).values()];
  const fy = years.find((y) => y.label === askedFy) ?? null;
  const shown = fy ? months.filter((m) => m >= fy.from && m <= fy.to) : months;
  const rows = shown.map((month) => {
    const f = slips.filter((s) => s.month === month).map((s) => slipFigures(s));
    const sum = (k: "gross" | "net" | "cost" | "totalDeductions") => f.reduce((n, x) => n + x[k], 0);
    const run = runs.find((r) => r.month === month) ?? { month, status: "draft" as const, paidOn: undefined };
    return { month, people: f.length, gross: sum("gross"), deducted: sum("totalDeductions"), net: sum("net"), cost: sum("cost"), run };
  });
  const total = (k: "gross" | "net" | "cost") => rows.reduce((n, r) => n + r[k], 0);

  return (
    <>
      <PageHead kicker="Payroll" title="Payroll history" sub={fy ? `Financial year ${fy.label}` : "Every pay run"}>
        <a href={`${BASE}/export?all=1`} download className="crm-btn crm-btn-secondary crm-btn-sm">Export all (Excel)</a>
      </PageHead>

      <nav className="flex flex-wrap gap-2" aria-label="Financial year">
        <Link href={`${BASE}/history`} aria-current={!fy ? "page" : undefined} className={`crm-btn crm-btn-sm ${!fy ? "crm-btn-primary" : "crm-btn-secondary"}`}>All</Link>
        {years.map((y) => (
          <Link key={y.label} href={`${BASE}/history?fy=${encodeURIComponent(y.label)}`} aria-current={fy?.label === y.label ? "page" : undefined} className={`crm-btn crm-btn-sm ${fy?.label === y.label ? "crm-btn-primary" : "crm-btn-secondary"}`}>{y.label}</Link>
        ))}
      </nav>

      <Stats
        items={[
          { label: "Pay runs", value: String(rows.length) },
          { label: "Gross", value: money(total("gross")) },
          { label: "Net paid", value: money(total("net")) },
          { label: "Cost to Genesis", value: money(total("cost")) },
        ]}
      />

      <Card fold={false}>
        {rows.length === 0 ? (
          <p className="text-[0.875rem] text-ash">No pay runs yet. <Link href={`${BASE}/run`} className="underline">Run this month&apos;s payroll</Link> or <Link href={`${BASE}/import`} className="underline">import past salaries</Link>.</p>
        ) : (
          <Table head={["Month", "People", "Gross", "Deducted", "Net pay", "Cost", "Status", ""]}>
            {rows.map((r) => (
              <tr key={r.month}>
                <td className="font-medium text-bone"><Link href={`${BASE}/run?month=${r.month}`} className="hover:underline">{monthName(r.month)}</Link></td>
                <td>{r.people}</td>
                <td className="whitespace-nowrap">{money(r.gross)}</td>
                <td className="whitespace-nowrap">{r.deducted ? money(r.deducted) : "—"}</td>
                <td className="whitespace-nowrap font-medium text-bone">{money(r.net)}</td>
                <td className="whitespace-nowrap">{money(r.cost)}</td>
                <td><Badge tone={STATUS[r.run.status].tone}>{r.run.status === "paid" && r.run.paidOn ? `Paid ${r.run.paidOn}` : STATUS[r.run.status].label}</Badge></td>
                <td className="whitespace-nowrap text-right">
                  <Link href={`${BASE}/run?month=${r.month}`} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link>{" "}
                  <a href={`${BASE}/export?month=${r.month}`} download className="crm-btn crm-btn-secondary crm-btn-sm">Excel</a>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
