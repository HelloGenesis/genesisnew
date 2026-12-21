import { Download, ExternalLink } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { GstBookView } from "@/components/crm/gst-book-view";
import { Badge, Card, Field, PageHead, Select, Stats, Table } from "@/components/crm/ui";
import { getPrisma } from "@/lib/db";
import { date, money, todayIst } from "@/lib/crm/catalog";
import { ensureGstFilings, GST_RETURNS } from "@/lib/crm/company";
import { HEADS, monthLabel, monthLong, monthsBetween, sumHeads } from "@/lib/crm/gst-book";
import { gstRows, gstSelection } from "@/lib/crm/gst-summary";
import { SUPPLIER } from "@/lib/crm/invoices";
import { requireStaff } from "@/lib/crm/session";
import { sheetUrl } from "@/lib/crm/sheets";

import { type GstProfile, saveGstProfile, updateGstFiling } from "../../actions/company";
import { syncGstNow } from "../../actions/gst";
import { MoneyTabs } from "../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "GST" };

const STATUS = { PENDING: "Pending", FILED: "Filed", NOT_APPLICABLE: "Not applicable" } as const;

/**
 * GST in one place: Genesis's registration details, the tax in what was
 * collected against the input credit on what was spent, month by month, and
 * every return with its due date and whether it is filed. Finance gets a
 * reminder five days before each one.
 *
 * The GST book (lib/crm/gst-book, Genesis 21 Dec 2026): the CA's summary
 * month by month, for one month, a range or all of them, on screen, as
 * Excel, and kept in a Google Sheet.
 */
export default async function GstPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireStaff("finance");
  /* Genesis's own GST; an agency's is /admin/gst. */
  if (viewer.workspaceId) redirect("/admin/gst");
  await ensureGstFilings();
  const prisma = getPrisma();
  const today = todayIst();
  const pick = await gstSelection(await searchParams);
  const [filings, profileRow, summary, sheet] = await Promise.all([
    prisma.gstFiling.findMany({ orderBy: [{ dueDate: "desc" }, { returnType: "asc" }], take: 40 }),
    prisma.appSetting.findUnique({ where: { key: "gst-profile" } }),
    gstRows(pick.periods),
    sheetUrl("gst"),
  ]);
  const profile: GstProfile = profileRow ? JSON.parse(profileRow.value) : {};
  const pending = filings.filter((f) => f.status === "PENDING");
  const overdue = pending.filter((f) => f.dueDate.toISOString().slice(0, 10) < today);
  const next = [...pending].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime()).find((f) => f.dueDate.toISOString().slice(0, 10) >= today);
  /* Last month (the one being filed now), when it's in the book. */
  const lastPeriod = monthsBetween(pick.every[0] ?? today.slice(0, 7), today.slice(0, 7)).at(-2);
  const [last] = lastPeriod ? (summary.find((r) => r.period === lastPeriod) ? [summary.find((r) => r.period === lastPeriod)!] : await gstRows([lastPeriod])) : [];
  const fyStart = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const first = pick.every[0] ?? today.slice(0, 7);
  const thisFy = `from=${`${fyStart}-04` < first ? first : `${fyStart}-04`}&to=${today.slice(0, 7)}`;
  const options = [...pick.every].reverse().map((p) => [p, monthLong(p)] as const);
  const showing = pick.all ? "All months" : pick.periods.length === 1 ? monthLong(pick.periods[0]!) : `${monthLabel(pick.periods[0]!)} to ${monthLabel(pick.periods.at(-1)!)}`;
  const chip = (href: string, label: string, on: boolean) => (
    <Link key={label} href={href} className={`crm-btn crm-btn-sm ${on ? "crm-btn-primary" : "crm-btn-secondary"}`}>
      {label}
    </Link>
  );

  return (
    <>
      <PageHead kicker="Money" title="GST" sub={profile.gstin ? `GSTIN ${profile.gstin}` : "Billing and filing"} />
      <MoneyTabs active="gst" />
      <Stats
        items={[
          { label: "Next return", value: next ? `${next.returnType} · ${date(next.dueDate)}` : "None due", hint: next ? `for ${next.period}` : undefined },
          { label: "Overdue returns", value: overdue.length, tone: overdue.length ? "bad" : undefined },
          { label: last ? `Output GST, ${monthLabel(last.period)}` : "Output GST", value: last ? money(sumHeads(last.output)) : "—", hint: last ? `on ${money(last.taxable)} taxable` : undefined },
          { label: last ? `Balance payable, ${monthLabel(last.period)}` : "Balance payable", value: last ? money(Math.max(0, HEADS.reduce((n, h) => n + last.ret[h].balance, 0))) : "—", hint: last ? `after ${money(sumHeads(last.input))} input credit` : undefined },
        ]}
      />

      <Card title="GST summary" fold={false}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {chip("/admin/expenses/gst?all=1", "All months", pick.all)}
            {chip(`/admin/expenses/gst?${thisFy}`, "This financial year", pick.query === thisFy)}
            {lastPeriod && chip(`/admin/expenses/gst?month=${lastPeriod}`, "Last month", pick.query === `month=${lastPeriod}`)}
            {chip(`/admin/expenses/gst?month=${today.slice(0, 7)}`, "This month", pick.query === `month=${today.slice(0, 7)}`)}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <form method="get" action="/admin/expenses/gst" className="flex flex-wrap items-end gap-2">
              <Field label="One month"><Select name="month" required options={options} defaultValue={pick.periods.length === 1 ? pick.periods[0] : options[0]?.[0]} /></Field>
              <button className="crm-btn crm-btn-sm crm-btn-secondary">Show</button>
            </form>
            <form method="get" action="/admin/expenses/gst" className="flex flex-wrap items-end gap-2">
              <Field label="From"><Select name="from" required options={[...options].reverse()} defaultValue={pick.periods[0]} /></Field>
              <Field label="To"><Select name="to" required options={options} defaultValue={pick.periods.at(-1)} /></Field>
              <button className="crm-btn crm-btn-sm crm-btn-secondary">Show months</button>
            </form>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--crm-line)] pt-4">
            <p className="mr-auto text-[0.9375rem] font-semibold text-bone">{showing}</p>
            <a href={`/admin/expenses/gst/export?${pick.query}`} download className="crm-btn crm-btn-sm crm-btn-primary">
              <Download className="size-4" aria-hidden /> Export Excel
            </a>
            {!pick.all && (
              <a href={`/admin/expenses/gst/export?${"all=1"}`} download className="crm-btn crm-btn-sm crm-btn-secondary">
                <Download className="size-4" aria-hidden /> Export all months
              </a>
            )}
            {sheet ? (
              <a href={sheet} target="_blank" rel="noopener noreferrer" className="crm-btn crm-btn-sm crm-btn-secondary">
                <ExternalLink className="size-4" aria-hidden /> Google Sheet
              </a>
            ) : null}
            <ActionForm action={syncGstNow} submit={sheet ? "Update sheet now" : "Make the Google Sheet"} tone="secondary" inline />
          </div>
          {summary.length ? <GstBookView rows={summary} /> : <p className="text-ash">No months to show.</p>}
          <p className="text-[0.8125rem] text-faint">
            The Google Sheet &ldquo;Genesis CRM · GST&rdquo; follows these figures within a minute of any change, for every month. Open a month to see its return or enter the CA&apos;s figures.
          </p>
        </div>
      </Card>
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6">

          <Card title="Returns">
            <Table head={["Return", "Period", "Due", "Status", ""]}>
              {filings.map((f) => {
                const late = f.status === "PENDING" && f.dueDate.toISOString().slice(0, 10) < today;
                return (
                  <tr key={f.id}>
                    <td className="text-bone">{f.returnType}<span className="block text-[0.75rem] text-faint">{GST_RETURNS[f.returnType]}</span></td>
                    <td>{f.period}</td>
                    <td className="whitespace-nowrap">{date(f.dueDate)}</td>
                    <td>
                      {f.status === "FILED" ? <Badge tone="good">Filed {date(f.filedOn)}</Badge> : late ? <Badge tone="bad">Overdue</Badge> : <Badge tone={f.status === "PENDING" ? "warn" : "muted"}>{STATUS[f.status]}</Badge>}
                      {f.arn && <span className="block text-[0.75rem] text-faint">ARN {f.arn}</span>}
                      {f.taxPaidPaise ? <span className="block text-[0.75rem] text-faint">Paid {money(f.taxPaidPaise)}</span> : null}
                    </td>
                    <td>
                      <details>
                        <summary className="cursor-pointer text-[0.75rem] text-faint">Update</summary>
                        <ActionForm action={updateGstFiling} submit="Save" className="mt-2 min-w-[16rem]">
                          <input type="hidden" name="id" value={f.id} />
                          <Field label="Status"><Select name="status" required defaultValue={f.status} options={STATUS} /></Field>
                          <Field label="Filed on"><input name="filedOn" type="date" defaultValue={f.filedOn?.toISOString().slice(0, 10) ?? today} className="crm-input" /></Field>
                          <Field label="ARN"><input name="arn" defaultValue={f.arn ?? ""} className="crm-input" /></Field>
                          <Field label="Tax paid (₹)"><input name="taxPaid" inputMode="decimal" defaultValue={f.taxPaidPaise ? f.taxPaidPaise / 100 : ""} className="crm-input" /></Field>
                          <Field label="Notes"><input name="notes" defaultValue={f.notes ?? ""} className="crm-input" /></Field>
                        </ActionForm>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </Table>
          </Card>
        </div>

        <Card title="Registration & filing details">
          <ActionForm action={saveGstProfile} submit="Save">
            <Field label="GSTIN"><input name="gstin" defaultValue={profile.gstin ?? SUPPLIER.gstin} className="crm-input uppercase" placeholder="27ABCDE1234F1Z5" /></Field>
            <Field label="Legal name"><input name="legalName" defaultValue={profile.legalName ?? "Genesis Events and Media Group"} className="crm-input" /></Field>
            <Field label="State"><input name="state" defaultValue={profile.state ?? "Maharashtra"} className="crm-input" /></Field>
            <Field label="Filing"><Select name="frequency" defaultValue={profile.frequency ?? "Monthly"} options={[["Monthly", "Monthly (GSTR-1 by 11th, GSTR-3B by 20th)"], ["QRMP", "Quarterly (QRMP scheme)"]]} /></Field>
            <Field label="CA / accountant"><input name="accountant" defaultValue={profile.accountant} className="crm-input" /></Field>
            <Field label="Their email"><input name="accountantEmail" type="email" defaultValue={profile.accountantEmail} className="crm-input" /></Field>
            <Field label="GST portal username" hint="The username only — never store the password here."><input name="portalUser" defaultValue={profile.portalUser} className="crm-input" /></Field>
            <p className="crm-label pt-2">On every invoice</p>
            <Field label="Address"><input name="address" defaultValue={profile.address ?? SUPPLIER.address} className="crm-input" /></Field>
            <Field label="Phone"><input name="phone" defaultValue={profile.phone ?? SUPPLIER.phone} className="crm-input" /></Field>
            <Field label="Email"><input name="invoiceEmail" defaultValue={profile.invoiceEmail ?? SUPPLIER.email} className="crm-input" /></Field>
            <Field label="Payee name"><input name="payee" defaultValue={profile.payee ?? SUPPLIER.payee} className="crm-input" /></Field>
            <Field label="Bank"><input name="bank" defaultValue={profile.bank ?? SUPPLIER.bank} className="crm-input" /></Field>
            <Field label="Account number"><input name="account" defaultValue={profile.account ?? SUPPLIER.account} className="crm-input" /></Field>
            <Field label="IFSC"><input name="ifsc" defaultValue={profile.ifsc ?? SUPPLIER.ifsc} className="crm-input uppercase" /></Field>
            <Field label="Signs invoices" hint="Emailed to sign each new invoice by hand, then uploads the signed copy."><input name="signatoryEmail" type="email" defaultValue={profile.signatoryEmail ?? "shivam@genesismedia.co"} className="crm-input" /></Field>
            <Field label="Notes"><textarea name="notes" defaultValue={profile.notes} className="crm-input !min-h-20" /></Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
