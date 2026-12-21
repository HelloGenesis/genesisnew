import { Download } from "lucide-react";

import { PrintButton } from "@/components/crm/print-button";
import { PageHead } from "@/components/crm/ui";
import { financeViewer } from "@/lib/crm/finance-book";
import { financeReports } from "@/lib/crm/finance-reports";

export const metadata = { title: "Finance reports" };

const inr = (v: number) => `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** REPORTS: the tables a founder or accountant asks for, each downloadable as CSV, the page printable. */
export default async function FinanceReports({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const { demo } = await financeViewer();
  const { r } = await searchParams;
  const reports = await financeReports(demo);
  const shown = r ? reports.filter((x) => x.key === r) : reports;
  return (
    <div className="space-y-6">
      <PageHead kicker="Finance" title="Reports" sub={demo ? "From the demo book. Payroll, category and project reports use the real records only." : "Cash, payroll, spending, margins and what's late."}>
        <PrintButton />
      </PageHead>
      <nav className="flex flex-wrap gap-2 print:hidden" aria-label="Reports">
        <a href="/admin/finance/reports" aria-current={!r ? "page" : undefined} className={`crm-btn crm-btn-sm ${!r ? "crm-btn-primary" : "crm-btn-secondary"}`}>All</a>
        {reports.map((x) => <a key={x.key} href={`?r=${x.key}`} aria-current={r === x.key ? "page" : undefined} className={`crm-btn crm-btn-sm ${r === x.key ? "crm-btn-primary" : "crm-btn-secondary"}`}>{x.title}</a>)}
      </nav>
      <div className="grid gap-5 xl:grid-cols-2">
        {shown.map((x) => (
          <section key={x.key} className="crm-card overflow-x-auto px-5 py-4 break-inside-avoid">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[1.125rem] font-semibold text-bone">{x.title}</h2>
                {x.note && <p className="text-[0.8125rem] text-ash">{x.note}</p>}
              </div>
              <a href={`/admin/finance/reports/csv?r=${x.key}`} className="crm-btn crm-btn-sm crm-btn-secondary shrink-0 print:hidden" download><Download className="size-4" aria-hidden /> CSV</a>
            </div>
            {x.rows.length ? (
              <table className="crm-table mt-3 w-full text-[0.8125rem]">
                <thead><tr>{x.head.map((h, i) => <th key={h} className={x.money.includes(i) || typeof x.rows[0]?.[i] === "number" ? "text-right" : ""}>{h}</th>)}</tr></thead>
                <tbody>
                  {x.rows.map((row, ri) => (
                    <tr key={ri}>{row.map((v, i) => <td key={i} className={typeof v === "number" ? "text-right tabular-nums" : ""}>{x.money.includes(i) && typeof v === "number" ? inr(v) : v}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-3 text-[0.875rem] text-ash">{demo && ["payroll", "category", "margins"].includes(x.key) ? "Real records only; switch to Real books." : "Nothing to show yet."}</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
