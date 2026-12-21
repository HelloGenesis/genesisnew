import Link from "next/link";
import { notFound } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Card, Field, PageHead, Select } from "@/components/crm/ui";
import { getPrisma } from "@/lib/db";
import { date, money } from "@/lib/crm/catalog";
import { EXPENSE_CATEGORY } from "@/lib/crm/company";
import { expenseReceipts, receiptUrl } from "@/lib/crm/receipts";
import { requireStaff } from "@/lib/crm/session";

import { deleteExpenseAndBack, removeReceiptAction, updateExpense } from "../../../actions/expenses";
import { MoneyTabs } from "../../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Expense" };

const PAID_VIA: [string, string][] = [["Bank transfer", "Bank transfer"], ["UPI", "UPI"], ["Company card", "Company card"], ["Cash", "Cash"], ["Cheque", "Cheque"]];

/** One expense: change it, attach the bill, or delete it. */
export default async function ExpensePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  await requireStaff("finance");
  const { id } = await params;
  const { note } = await searchParams;
  const e = await getPrisma().expense.findUnique({ where: { id } });
  if (!e) notFound();
  const receipts = await expenseReceipts(e.id);
  const month = e.date.toISOString().slice(0, 7);
  const salarySlip = e.reference?.startsWith("Salary slip ") ?? false;
  const back = `/admin/expenses/item/${e.id}`;

  return (
    <>
      <PageHead kicker={`Expense · ${date(e.date)}`} title={e.description} sub={`${money(e.amountPaise)} · ${EXPENSE_CATEGORY[e.category]}${e.payee ? ` · ${e.payee}` : ""}`}>
        <Link href={`/admin/expenses?month=${month}`} className="crm-btn crm-btn-secondary crm-btn-sm">← {month}</Link>
      </PageHead>
      <MoneyTabs active="expenses" />
      {note && <p className="rounded-lg border border-[var(--glass-border)] px-4 py-2 text-[0.875rem] text-bone">{note}</p>}
      {salarySlip && <p className="rounded-lg border border-[var(--brand-ink)]/50 px-4 py-2 text-[0.875rem] text-bone">This row comes from a salary slip and follows it. Change it from <Link href={`/admin/expenses/salaries?month=${e.reference!.slice(12)}`} className="underline">Salary slips</Link>.</p>}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card title="Details" fold={false}>
          <ActionForm action={updateExpense} submit="Save">
            <input type="hidden" name="id" value={e.id} />
            <fieldset disabled={salarySlip} className="grid gap-3 sm:grid-cols-2">
              <Field label="Date"><input name="date" type="date" defaultValue={e.date.toISOString().slice(0, 10)} className="crm-input" /></Field>
              <Field label="Category"><Select name="category" required defaultValue={e.category} options={EXPENSE_CATEGORY} /></Field>
              <Field label="What for" className="sm:col-span-2"><input name="description" required defaultValue={e.description} className="crm-input" /></Field>
              <Field label="Paid to"><input name="payee" defaultValue={e.payee ?? ""} className="crm-input" /></Field>
              <Field label="Paid via"><Select name="paidVia" defaultValue={e.paidVia ?? ""} options={[...PAID_VIA, ...(e.paidVia && !PAID_VIA.some(([v]) => v === e.paidVia) ? [[e.paidVia, e.paidVia] as [string, string]] : [])]} /></Field>
              <Field label="Amount (₹, total paid)"><input name="amount" required defaultValue={String(e.amountPaise / 100)} inputMode="decimal" className="crm-input" /></Field>
              <Field label="GST in it (₹)"><input name="gst" defaultValue={e.gstPaise ? String(e.gstPaise / 100) : ""} inputMode="decimal" className="crm-input" /></Field>
              <Field label="Invoice / reference"><input name="reference" defaultValue={e.reference ?? ""} className="crm-input" /></Field>
              <Field label="Notes" className="sm:col-span-2"><textarea name="notes" defaultValue={e.notes ?? ""} className="crm-input !min-h-16" /></Field>
            </fieldset>
          </ActionForm>
          {!salarySlip && (
            <div className="mt-4 border-t border-[var(--glass-border)] pt-4">
              <ActionForm action={deleteExpenseAndBack} submit="Delete expense" tone="danger" inline confirm={`Delete “${e.description}” (${money(e.amountPaise)})?`}>
                <input type="hidden" name="id" value={e.id} />
              </ActionForm>
            </div>
          )}
        </Card>
        <Card title="Receipts" fold={false}>
          {receipts.length === 0 ? (
            <p className="mb-3 text-[0.875rem] text-ash">No bill attached yet.</p>
          ) : (
            <ul className="mb-4 space-y-2 text-[0.875rem]">
              {receipts.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <a href={receiptUrl(r.id)} target="_blank" rel="noreferrer" className="min-w-0 truncate text-bone underline">{r.name}</a>
                  <ActionForm action={removeReceiptAction} submit="Remove" tone="secondary" inline>
                    <input type="hidden" name="expenseId" value={e.id} />
                    <input type="hidden" name="receiptId" value={r.id} />
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <form action="/api/crm/receipts" method="post" encType="multipart/form-data" className="space-y-2">
            <input type="hidden" name="expenseId" value={e.id} />
            <input type="hidden" name="back" value={back} />
            <input type="file" name="file" accept="image/*,application/pdf" required className="block w-full text-[0.8125rem]" aria-label="Receipt file" />
            <button className="crm-btn crm-btn-secondary crm-btn-sm">Attach receipt</button>
            <p className="text-[0.75rem] text-faint">A photo or PDF, up to 8 MB. Kept in the company Drive under Genesis CRM / Receipts.</p>
          </form>
        </Card>
      </div>
    </>
  );
}
