import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Field, PageHead, Select, Stats, Table } from "@/components/crm/ui";
import { EarningsFields, StatutoryFields } from "@/components/crm/salary-slip-view";
import { money, todayIst } from "@/lib/crm/catalog";
import { PAID_VIA, financialYear, monthName, slipFigures, sumLines } from "@/lib/crm/payroll";
import { advanceBalance, getEmployee, listAdvances, listClaims, listSlips, leaveTaken } from "@/lib/crm/payroll-store";
import { receiptUrl } from "@/lib/crm/receipts";
import { requireStaff } from "@/lib/crm/session";

import { addAdvanceAction, addClaimAction, decideClaim, deleteAdvanceAction, saveEmployeeAction } from "../../../../actions/payroll";
import { MoneyTabs } from "../../../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Salary · person" };

const BASE = "/admin/expenses/salaries";
const CLAIM_TONE = { pending: "warn", approved: "info", rejected: "bad", paid: "good" } as const;
const CLAIM_KINDS = ["Travel", "Food", "Shoot expense", "Software", "Phone & internet", "Other"];

/** One person: details and salary structure, the year so far, leave, advances, claims, revisions and every slip. */
export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const { id } = await params;
  const { note } = await searchParams;
  const p = await getEmployee(id);
  if (!p) notFound();
  const today = todayIst();
  const fy = financialYear(today.slice(0, 7));
  const [allSlips, advances, claims] = await Promise.all([listSlips(), listAdvances(id), listClaims({ employeeId: id })]);
  const mine = allSlips.filter((s) => s.employeeId === id).sort((a, b) => b.month.localeCompare(a.month));
  const year = mine.filter((s) => s.month >= fy.from && s.month <= fy.to).map((s) => slipFigures(s));
  const ytd = (k: "gross" | "net" | "pf" | "tds" | "totalDeductions") => year.reduce((n, f) => n + f[k], 0);
  const taken = leaveTaken(allSlips, id, fy);
  const leave = p.leave ?? { paid: 12, sick: 6 };
  const adv = advanceBalance(advances, allSlips, id);
  const bank = p.bank ?? {};

  return (
    <>
      <PageHead kicker="Salary slips" title={p.name} sub={`${p.designation ?? "No designation"}${p.department ? ` · ${p.department}` : ""} · ${money(sumLines(p.earnings))} a month${p.active ? "" : " · left"}`}>
        <Link href={BASE} className="crm-btn crm-btn-secondary crm-btn-sm">← Salary slips</Link>
        {p.active && <Link href={`${BASE}/${today.slice(0, 7)}/${id}`} className="crm-btn crm-btn-primary crm-btn-sm">{monthName(today.slice(0, 7))} slip</Link>}
      </PageHead>
      <MoneyTabs active="salaries" />
      {note && <p className="rounded-lg border border-[var(--glass-border)] px-4 py-2 text-[0.875rem] text-bone">{note}</p>}
      <Stats
        items={[
          { label: `Net paid · ${fy.label}`, value: money(ytd("net")), hint: `${year.length} slip${year.length === 1 ? "" : "s"}, gross ${money(ytd("gross"))}` },
          { label: "PF and TDS this year", value: money(ytd("pf") + ytd("tds")), hint: `PF ${money(ytd("pf"))} · TDS ${money(ytd("tds"))}` },
          { label: "Leave left this year", value: `${Math.max(0, leave.paid - taken.paid)} paid · ${Math.max(0, leave.sick - taken.sick)} sick`, hint: `Taken ${taken.paid} paid, ${taken.sick} sick of ${leave.paid} + ${leave.sick}` },
          { label: "Advance left to recover", value: money(adv.balance), hint: adv.balance ? `${money(adv.suggested)} off the next slip` : "Nothing owed" },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card title="Details and salary structure" fold={false}>
          <ActionForm action={saveEmployeeAction} submit="Save">
            <input type="hidden" name="id" value={p.id} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Name"><input name="name" required defaultValue={p.name} className="crm-input" /></Field>
              <Field label="Designation"><input name="designation" defaultValue={p.designation ?? ""} className="crm-input" /></Field>
              <Field label="Department"><input name="department" defaultValue={p.department ?? ""} className="crm-input" /></Field>
              <Field label="Location"><input name="location" defaultValue={p.location ?? ""} className="crm-input" /></Field>
              <Field label="Joining date"><input name="joiningDate" type="date" defaultValue={p.joiningDate ?? ""} className="crm-input" /></Field>
              <Field label="Last working day" hint="Set when someone leaves."><input name="exitDate" type="date" defaultValue={p.exitDate ?? ""} className="crm-input" /></Field>
              <Field label="Email" hint="Where their slip is sent."><input name="email" type="email" defaultValue={p.email ?? ""} className="crm-input" /></Field>
              <Field label="Phone"><input name="phone" defaultValue={p.phone ?? ""} className="crm-input" /></Field>
              <Field label="Sex" hint="For the professional tax slab."><Select name="sex" defaultValue={p.sex ?? ""} options={[["M", "Male"], ["F", "Female"]]} /></Field>
              <Field label="PAN"><input name="pan" defaultValue={p.pan ?? ""} className="crm-input uppercase" maxLength={10} /></Field>
              <Field label="UAN (PF)"><input name="uan" defaultValue={p.uan ?? ""} className="crm-input" maxLength={12} /></Field>
              <Field label="Status"><Select name="active" required defaultValue={p.active ? "on" : "off"} options={[["on", "On the payroll"], ["off", "Left"]]} /></Field>
            </div>
            <EarningsFields lines={p.earnings} />
            <Field label="Reason for a pay change" hint="Saved with the revision if the gross changes (appraisal, promotion…)."><input name="revisionNote" className="crm-input" /></Field>
            <StatutoryFields value={p.statutory} />
            <fieldset className="space-y-2">
              <legend className="crm-label">Paid into</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Paid via"><Select name="paidVia" required defaultValue={p.paidVia ?? "Bank transfer"} options={PAID_VIA.map((v) => [v, v] as const)} /></Field>
                <Field label="Account holder"><input name="holder" defaultValue={bank.holder ?? ""} className="crm-input" /></Field>
                <Field label="Account number"><input name="account" defaultValue={bank.account ?? ""} inputMode="numeric" className="crm-input" autoComplete="off" /></Field>
                <Field label="IFSC"><input name="ifsc" defaultValue={bank.ifsc ?? ""} className="crm-input uppercase" maxLength={11} /></Field>
                <Field label="UPI ID"><input name="upi" defaultValue={bank.upi ?? ""} className="crm-input" /></Field>
              </div>
            </fieldset>
            <fieldset className="grid gap-3 sm:grid-cols-3">
              <legend className="crm-label">Leave a year (April to March)</legend>
              <Field label="Paid leave"><input name="leavePaid" defaultValue={leave.paid} inputMode="numeric" className="crm-input" /></Field>
              <Field label="Sick leave"><input name="leaveSick" defaultValue={leave.sick} inputMode="numeric" className="crm-input" /></Field>
            </fieldset>
            <p className="text-[0.75rem] text-faint">Changes apply to slips made from now on. A slip already made keeps its figures until you edit it.</p>
          </ActionForm>
        </Card>

        <div className="space-y-6">
          <Card title="Advances & loans" fold={false}>
            {advances.length > 0 && (
              <ul className="mb-4 divide-y divide-[var(--glass-border)] text-[0.875rem]">
                {advances.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                    <span><span className="text-bone">{money(a.amount)}</span> on {a.date}<span className="block text-[0.75rem] text-faint">{money(a.monthly)} a month{a.note ? ` · ${a.note}` : ""}</span></span>
                    <ActionForm action={deleteAdvanceAction} submit="Remove" tone="secondary" inline confirm="Remove this advance? Recoveries already on slips stay.">
                      <input type="hidden" name="id" value={a.id} />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addAdvanceAction} submit="Give advance" tone="secondary" reset>
              <input type="hidden" name="employeeId" value={p.id} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Amount (₹)"><input name="amount" required inputMode="decimal" className="crm-input" /></Field>
                <Field label="Take back a month (₹)" hint="Blank: all next slip."><input name="monthly" inputMode="decimal" className="crm-input" /></Field>
                <Field label="Given on"><input name="date" type="date" required defaultValue={today} className="crm-input" /></Field>
                <Field label="Note"><input name="note" className="crm-input" placeholder="Rent deposit" /></Field>
              </div>
            </ActionForm>
          </Card>

          <Card title="Reimbursement claims" fold={false}>
            {claims.length > 0 && (
              <ul className="mb-4 divide-y divide-[var(--glass-border)] text-[0.875rem]">
                {claims.slice(0, 12).map((c) => (
                  <li key={c.id} className="space-y-1.5 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0"><span className="text-bone">{c.what}</span><span className="block text-[0.75rem] text-faint">{c.date}{c.category ? ` · ${c.category}` : ""}{c.month ? ` · paid with ${monthName(c.month)}` : ""}</span></span>
                      <span className="shrink-0 text-right"><span className="block text-bone">{money(c.amount)}</span><Badge tone={CLAIM_TONE[c.status]}>{c.status}</Badge></span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {c.receipt ? (
                        <a href={receiptUrl(c.receipt.id)} target="_blank" rel="noreferrer" className="text-[0.75rem] underline">View receipt</a>
                      ) : c.status !== "rejected" && (
                        <form action="/api/crm/receipts" method="post" encType="multipart/form-data" className="flex items-center gap-1">
                          <input type="hidden" name="claimId" value={c.id} />
                          <input type="hidden" name="back" value={`${BASE}/person/${p.id}`} />
                          <input type="file" name="file" accept="image/*,application/pdf" required className="max-w-[11rem] text-[0.75rem]" aria-label="Receipt" />
                          <button className="crm-btn crm-btn-secondary crm-btn-sm">Attach</button>
                        </form>
                      )}
                      {c.status === "pending" && <ActionForm action={decideClaim} submit="Approve" inline><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="approved" /></ActionForm>}
                      {c.status === "pending" && <ActionForm action={decideClaim} submit="Reject" tone="secondary" inline><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="rejected" /></ActionForm>}
                      {c.status !== "paid" && <ActionForm action={decideClaim} submit="Delete" tone="secondary" inline confirm={`Delete the claim for ${c.what}?`}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="decision" value="delete" /></ActionForm>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addClaimAction} submit="Add claim" tone="secondary" reset>
              <input type="hidden" name="employeeId" value={p.id} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="What for" className="col-span-2"><input name="what" required className="crm-input" placeholder="Cab to the Mahindra shoot" /></Field>
                <Field label="Amount (₹)"><input name="amount" required inputMode="decimal" className="crm-input" /></Field>
                <Field label="Date"><input name="date" type="date" required defaultValue={today} className="crm-input" /></Field>
                <Field label="Kind" className="col-span-2"><Select name="category" defaultValue="Travel" options={CLAIM_KINDS.map((k) => [k, k] as const)} /></Field>
              </div>
              <label className="flex items-center gap-2 text-[0.875rem] text-bone"><input type="checkbox" name="approve" defaultChecked /> Approve now (goes on the next slip)</label>
            </ActionForm>
            <p className="mt-2 text-[0.75rem] text-faint">After adding, attach the receipt above.</p>
          </Card>

          {(p.revisions?.length ?? 0) > 0 && (
            <Card title="Salary revisions">
              <ul className="divide-y divide-[var(--glass-border)] text-[0.875rem]">
                {p.revisions!.map((r, i) => (
                  <li key={i} className="py-2">
                    <span className="text-bone">{money(r.before)} → {money(r.after)}</span> from {monthName(r.from)}
                    <span className="block text-[0.75rem] text-faint">{r.after > r.before ? `+${Math.round(((r.after - r.before) / Math.max(1, r.before)) * 100)}%` : `${Math.round(((r.after - r.before) / Math.max(1, r.before)) * 100)}%`}{r.note ? ` · ${r.note}` : ""}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Card title="Slips">
        {mine.length === 0 ? (
          <p className="text-ash">No slips yet.</p>
        ) : (
          <Table head={["Month", "Gross", "Deductions", "Claims", "Net pay", "Leave", "Emailed", ""]}>
            {mine.map((s) => {
              const f = slipFigures(s);
              return (
                <tr key={s.month}>
                  <td className="text-bone"><Link href={`${BASE}/${s.month}/${id}`} className="hover:underline">{monthName(s.month)}</Link></td>
                  <td>{money(f.gross)}</td>
                  <td>{f.totalDeductions ? money(f.totalDeductions) : "—"}</td>
                  <td>{f.reimbursed ? `+${money(f.reimbursed)}` : "—"}</td>
                  <td className="text-bone">{money(f.net)}</td>
                  <td className="text-[0.75rem]">{s.paidLeave || s.sickLeave ? `${s.paidLeave} paid · ${s.sickLeave} sick` : "—"}</td>
                  <td>{s.sentAt ? <Badge tone="good">{s.sentAt.slice(0, 10)}</Badge> : <Badge>Not yet</Badge>}</td>
                  <td className="text-right"><a href={`${BASE}/export?month=${s.month}&person=${id}`} download className="crm-btn crm-btn-secondary crm-btn-sm">Excel</a></td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </>
  );
}
