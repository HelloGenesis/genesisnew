import { ArrowLeft, ArrowRight, Download } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { GstBookView } from "@/components/crm/gst-book-view";
import { Badge, Card, Field, PageHead, Stats } from "@/components/crm/ui";
import { money, todayIst } from "@/lib/crm/catalog";
import { GST_HISTORY, HEADS, HEAD_LABEL, isPeriod, monthLong, sumHeads } from "@/lib/crm/gst-book";
import { GST_START, allGstPeriods, gstEntries, gstRows } from "@/lib/crm/gst-summary";
import { requireStaff } from "@/lib/crm/session";

import { clearGstMonth, saveGstMonth } from "../../../actions/gst";
import { MoneyTabs } from "../../tabs";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ period: string }> };

export async function generateMetadata({ params }: Params) {
  const { period } = await params;
  return { title: isPeriod(period) ? `GST · ${monthLong(period)}` : "GST" };
}

const RETURN_COLS = [
  ["otherThanRcm", "Other than RCM"],
  ["rcm", "On RCM"],
  ["interest", "Interest"],
  ["lateFee", "Late fees"],
  ["cashUsed", "Cash ledger used"],
] as const;

/** Rupees for a form box: "" for nothing, no trailing ".00". */
const rupees = (paise: number | undefined) => (paise === undefined ? "" : String(paise / 100));

/**
 * ONE MONTH OF GENESIS'S GST: its output, input credit and net payable, the
 * return as the CA lays it out (RCM, interest, late fees, cash ledger,
 * balance), an Excel of just this month, and the CA's figures entered.
 */
export default async function GstMonthPage({ params }: Params) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin/gst");
  const { period } = await params;
  if (!isPeriod(period) || period < GST_START || period > todayIst().slice(0, 7)) notFound();
  const entries = await gstEntries();
  const [[row], every] = await Promise.all([gstRows([period], entries), allGstPeriods(entries)]);
  if (!row) notFound();
  const at = every.indexOf(period);
  const prev = at > 0 ? every[at - 1] : undefined;
  const next = at >= 0 && at < every.length - 1 ? every[at + 1] : undefined;
  const stored = entries[period];
  const shown = { ...GST_HISTORY[period], ...stored };
  const balance = HEADS.reduce((n, h) => n + row.ret[h].balance, 0);
  const sum = (k: keyof (typeof row.ret)["cgst"]) => HEADS.reduce((n, h) => n + row.ret[h][k], 0);

  return (
    <>
      <PageHead kicker="Money · GST" title={monthLong(period)} sub={row.partial ? "This month so far" : row.source.output === "ca" ? "The CA's figures" : "Worked out from the CRM"}>
        <a href={`/admin/expenses/gst/export?month=${period}`} download className="crm-btn crm-btn-sm crm-btn-primary">
          <Download className="size-4" aria-hidden /> Export Excel
        </a>
      </PageHead>
      <MoneyTabs active="gst" />
      <nav className="flex flex-wrap items-center gap-2 text-[0.875rem]">
        <Link href="/admin/expenses/gst" className="crm-btn crm-btn-sm crm-btn-secondary">All months</Link>
        {prev && (
          <Link href={`/admin/expenses/gst/${prev}`} className="crm-btn crm-btn-sm crm-btn-secondary">
            <ArrowLeft className="size-4" aria-hidden /> {monthLong(prev)}
          </Link>
        )}
        {next && (
          <Link href={`/admin/expenses/gst/${next}`} className="crm-btn crm-btn-sm crm-btn-secondary">
            {monthLong(next)} <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </nav>
      <Stats
        items={[
          { label: "Taxable", value: money(row.taxable), hint: row.source.output === "crm" ? `${row.invoices} invoice${row.invoices === 1 ? "" : "s"} issued` : "as per the CA" },
          { label: "Output GST", value: money(sumHeads(row.output)) },
          { label: "Input credit", value: money(sumHeads(row.input)) },
          { label: "Balance payable", value: money(Math.max(0, balance)), hint: "as per the return, after cash ledger" },
        ]}
      />

      <Card title={`${monthLong(period)} GST payable`} fold={false}>
        <div className="overflow-x-auto">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Nature</th>
                {RETURN_COLS.map(([, label]) => (
                  <th key={label} className="text-right">{label}</th>
                ))}
                <th className="text-right">Total liability</th>
                <th className="text-right">Balance payable</th>
              </tr>
            </thead>
            <tbody>
              {(["cgst", "sgst", "igst"] as const).map((h) => (
                <tr key={h}>
                  <td className="text-bone">{HEAD_LABEL[h]}</td>
                  {RETURN_COLS.map(([k]) => (
                    <td key={k} className="text-right tabular-nums">{money(row.ret[h][k])}</td>
                  ))}
                  <td className="text-right tabular-nums">{money(row.ret[h].total)}</td>
                  <td className="text-right tabular-nums text-bone">{money(row.ret[h].balance)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="text-bone">Total</td>
                {RETURN_COLS.map(([k]) => (
                  <td key={k} className="text-right tabular-nums text-bone">{money(sum(k))}</td>
                ))}
                <td className="text-right tabular-nums text-bone">{money(sum("total"))}</td>
                <td className="text-right tabular-nums text-bone">{money(sum("balance"))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[0.8125rem] text-faint">
          <Badge tone={row.source.ret === "ca" ? "good" : "muted"}>{row.source.ret === "ca" ? "CA" : "From net"}</Badge>{" "}
          {row.source.ret === "ca" ? (row.note ?? "The CA's figures.") : "No return entered yet: the balance is the net GST after input credit, with no RCM, interest, late fees or cash ledger. Enter the CA's return below to replace it."}
        </p>
      </Card>

      <Card title="Output, input and net" fold={false}>
        <GstBookView rows={[row]} />
      </Card>

      <Card title="Enter the CA's figures">
        <ActionForm action={saveGstMonth} submit="Save figures">
          <input type="hidden" name="period" value={period} />
          <p className="text-[0.875rem] text-ash">In rupees. Fill a section to use the CA&apos;s figures for it; leave a whole section blank to keep it coming from the CRM. Saved figures go to the Google Sheet within a minute.</p>
          <fieldset className="grid gap-3 sm:grid-cols-4">
            <legend className="crm-label mb-2">Output (GST on sales)</legend>
            <Field label="Taxable"><input name="taxable" inputMode="decimal" defaultValue={shown.output ? rupees(shown.taxable) : ""} placeholder={rupees(row.taxable)} className="crm-input" /></Field>
            {HEADS.map((h) => (
              <Field key={h} label={HEAD_LABEL[h]}><input name={`output.${h}`} inputMode="decimal" defaultValue={rupees(shown.output?.[h])} placeholder={rupees(row.output[h])} className="crm-input" /></Field>
            ))}
          </fieldset>
          <fieldset className="grid gap-3 sm:grid-cols-4">
            <legend className="crm-label mb-2">Input credit</legend>
            {HEADS.map((h) => (
              <Field key={h} label={HEAD_LABEL[h]}><input name={`input.${h}`} inputMode="decimal" defaultValue={rupees(shown.input?.[h])} placeholder={rupees(row.input[h])} className="crm-input" /></Field>
            ))}
          </fieldset>
          <fieldset>
            <legend className="crm-label mb-2">The return</legend>
            <div className="overflow-x-auto">
              <table className="crm-table">
                <thead>
                  <tr>
                    <th>Nature</th>
                    {RETURN_COLS.map(([, label]) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(["cgst", "sgst", "igst"] as const).map((h) => (
                    <tr key={h}>
                      <td className="text-bone">{HEAD_LABEL[h]}</td>
                      {RETURN_COLS.map(([k, label]) => (
                        <td key={k}>
                          <input name={`ret.${h}.${k}`} inputMode="decimal" aria-label={`${HEAD_LABEL[h]} ${label}`} defaultValue={rupees(shown.ret?.[h][k])} placeholder={rupees(row.ret[h][k])} className="crm-input min-w-24" />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </fieldset>
          <Field label="Note"><input name="note" defaultValue={stored?.note ?? ""} placeholder="e.g. As per the CA's working of 5 Aug" className="crm-input" /></Field>
        </ActionForm>
        {stored && (
          <div className="mt-4 border-t border-[var(--crm-line)] pt-4">
            <p className="mb-2 text-[0.8125rem] text-faint">Entered {stored.at ? new Date(stored.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : ""}{stored.by ? ` by ${stored.by}` : ""}.</p>
            <ActionForm action={clearGstMonth} submit={GST_HISTORY[period] ? "Back to the CA's original file" : "Back to CRM figures"} tone="secondary" confirm="Remove the figures entered for this month?" inline>
              <input type="hidden" name="period" value={period} />
            </ActionForm>
          </div>
        )}
      </Card>
    </>
  );
}
