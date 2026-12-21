import Link from "next/link";

import { Badge } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { type GstMonthRow, HEADS, type Heads, NET_NOTE, type ReturnRow, SOURCE_LABEL, type Source, monthLabel, sumHeads, totals } from "@/lib/crm/gst-book";

/**
 * Genesis's GST for the months chosen, on screen as the CA lays it out:
 * Output (A), Input (B), Net payable (A−B), then what the returns came to.
 * Each month links to its own page; CA or CRM shows where a figure is from.
 */

const amount = (paise: number) => (paise < 0 ? `−${money(-paise)}` : money(paise));

function SourceTag({ source, partial }: { source: Source; partial: boolean }) {
  return (
    <Badge tone={source === "ca" ? "good" : "muted"}>
      {SOURCE_LABEL[source]}
      {partial ? " · so far" : ""}
    </Badge>
  );
}

function Block({ title, rows, taxable, pick, source, total }: { title: string; rows: GstMonthRow[]; taxable?: boolean; pick: (r: GstMonthRow) => Heads; source?: "output" | "input"; total: Heads & { taxable?: number } }) {
  return (
    <div className="overflow-x-auto">
      <table className="crm-table">
        <thead>
          <tr>
            <th>{title}</th>
            {taxable && <th className="text-right">Taxable</th>}
            <th className="text-right">IGST</th>
            <th className="text-right">CGST</th>
            <th className="text-right">SGST</th>
            <th className="text-right">{taxable ? "Total" : "Total GST"}</th>
            {source && <th>Source</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const h = pick(r);
            return (
              <tr key={r.period}>
                <td className="whitespace-nowrap">
                  <Link href={`/admin/expenses/gst/${r.period}`} className="text-bone underline-offset-4 hover:underline">
                    {monthLabel(r.period)}
                  </Link>
                </td>
                {taxable && <td className="text-right tabular-nums">{money(r.taxable)}</td>}
                <td className="text-right tabular-nums">{amount(h.igst)}</td>
                <td className="text-right tabular-nums">{amount(h.cgst)}</td>
                <td className="text-right tabular-nums">{amount(h.sgst)}</td>
                <td className="text-right tabular-nums text-bone">{amount((taxable ? r.taxable : 0) + sumHeads(h))}</td>
                {source && (
                  <td>
                    <SourceTag source={r.source[source]} partial={r.partial} />
                  </td>
                )}
              </tr>
            );
          })}
          {rows.length > 1 && (
            <tr className="font-semibold">
              <td className="whitespace-nowrap text-bone">Grand total</td>
              {taxable && <td className="text-right tabular-nums text-bone">{money(total.taxable ?? 0)}</td>}
              {HEADS.map((x) => (
                <td key={x} className="text-right tabular-nums text-bone">
                  {amount(total[x])}
                </td>
              ))}
              <td className="text-right tabular-nums text-bone">{amount((taxable ? (total.taxable ?? 0) : 0) + sumHeads(total))}</td>
              {source && <td />}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function GstBookView({ rows }: { rows: GstMonthRow[] }) {
  const t = totals(rows);
  const ret = (r: GstMonthRow, k: keyof ReturnRow) => HEADS.reduce((n, h) => n + r.ret[h][k], 0);
  return (
    <div className="space-y-6">
      <section>
        <h3 className="crm-label mb-2">Output (A): GST on what Genesis invoiced</h3>
        <Block title="Month" rows={rows} taxable pick={(r) => r.output} source="output" total={{ ...t.output, taxable: t.taxable }} />
      </section>
      <section>
        <h3 className="crm-label mb-2">Input (B): GST credit on what Genesis paid for</h3>
        <Block title="Month" rows={rows} pick={(r) => r.input} source="input" total={t.input} />
      </section>
      <section>
        <h3 className="crm-label mb-2">Net payable (A − B)</h3>
        <Block title="Month" rows={rows} pick={(r) => r.net} total={t.net} />
      </section>
      <section>
        <h3 className="crm-label mb-2">As per returns: with RCM, interest, late fees and cash ledger</h3>
        <div className="overflow-x-auto">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Month</th>
                <th className="text-right">On RCM</th>
                <th className="text-right">Interest</th>
                <th className="text-right">Late fees</th>
                <th className="text-right">Cash ledger used</th>
                <th className="text-right">Balance payable</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.period}>
                  <td className="whitespace-nowrap">
                    <Link href={`/admin/expenses/gst/${r.period}`} className="text-bone underline-offset-4 hover:underline">
                      {monthLabel(r.period)}
                    </Link>
                  </td>
                  <td className="text-right tabular-nums">{money(ret(r, "rcm"))}</td>
                  <td className="text-right tabular-nums">{money(ret(r, "interest"))}</td>
                  <td className="text-right tabular-nums">{money(ret(r, "lateFee"))}</td>
                  <td className="text-right tabular-nums">{money(ret(r, "cashUsed"))}</td>
                  <td className="text-right tabular-nums text-bone">{amount(ret(r, "balance"))}</td>
                  <td>
                    <SourceTag source={r.source.ret} partial={r.partial} />
                  </td>
                </tr>
              ))}
              {rows.length > 1 && (
                <tr className="font-semibold">
                  <td className="whitespace-nowrap text-bone">Grand total</td>
                  <td className="text-right tabular-nums text-bone">{money(t.rcm)}</td>
                  <td className="text-right tabular-nums text-bone">{money(t.interest)}</td>
                  <td className="text-right tabular-nums text-bone">{money(t.lateFee)}</td>
                  <td className="text-right tabular-nums text-bone">{money(t.cashUsed)}</td>
                  <td className="text-right tabular-nums text-bone">{amount(t.balance)}</td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-[0.8125rem] text-faint">
        {NET_NOTE.replace(/^\*\*/, "")} CA = the CA&apos;s figures. CRM = worked out from Genesis&apos;s issued invoices (drafts and cancelled left out) and the GST entered on expenses, taken as CGST + SGST. From net = no return entered yet, so the balance is the net payable.
      </p>
    </div>
  );
}
