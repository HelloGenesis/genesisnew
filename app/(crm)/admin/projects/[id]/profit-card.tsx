import { Card } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { projectProfits } from "@/lib/crm/profit";

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

/** Profit on one project (Genesis, 21 Dec 2026). Finance only; the numbers come from lib/crm/profit. */
export async function ProfitCard({ projectId }: { projectId: string }) {
  const f = (await projectProfits([projectId])).get(projectId);
  if (!f) return null;
  const row = (label: string, value: string, hint?: string) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-[var(--glass-border)] py-1.5 last:border-0">
      <dt className="text-ash">{label}{hint && <span className="block text-[0.75rem] text-faint">{hint}</span>}</dt>
      <dd className="text-bone tabular-nums">{value}</dd>
    </div>
  );
  return (
    <Card title="Profit" action={<span className="text-[0.8125rem] text-ash">Finance only</span>}>
      <dl className="text-[0.875rem]">
        {row("Revenue", money(f.revenue), "Issued invoices before GST, every revision")}
        {row("Expenses booked", money(f.expenses))}
        {row("Creators", money(f.creators.actual), f.creators.committed ? `+ ${money(f.creators.committed)} committed` : undefined)}
        {row("Vendors", money(f.vendors.actual), f.vendors.committed ? `+ ${money(f.vendors.committed)} committed` : undefined)}
        {row("Profit so far", money(f.profit), `Margin ${pct(f.margin)} · markup ${pct(f.markup)}`)}
        {f.committed > 0 && row("If committed costs land", money(f.forecastProfit))}
      </dl>
    </Card>
  );
}
