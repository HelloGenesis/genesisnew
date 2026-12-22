import { randomUUID } from "node:crypto";

import { ActionForm } from "@/components/crm/action-form";
import { Field, Select } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { DIVISIONS } from "@/lib/crm/finance-calc";
import type { AccountRow } from "@/lib/crm/finance-store";

import { addFinanceCredit, addFinanceDue, editFinanceDue, moveBetweenAccounts, recordFinanceEntry, reverseFinanceCredit, reverseFinanceEntry, saveFinanceAccount } from "../actions/finance-book";

/** Finance's short forms, each opened in a Drawer. A fresh one-time key per render stops a double post. */

const DIV = DIVISIONS.map((d) => [d.key, d.label] as const);
const METHODS = [["Bank transfer", "Bank transfer"], ["UPI", "UPI"], ["Cash", "Cash"], ["Card", "Card"], ["Cheque", "Cheque"]] as const;
const accountOptions = (accounts: AccountRow[]) => accounts.map((a) => [a.id, `${a.name}${a.last4 ? ` ··${a.last4}` : ""}`] as const);
const input = "crm-input w-full";

export function PayForm({ due, left, accounts, today }: { due: { id: string; direction: "IN" | "OUT"; title: string; counterparty?: string | null }; left: number; accounts: AccountRow[]; today: string }) {
  const verb = due.direction === "IN" ? "Record receipt" : "Record payment";
  if (!accounts.length) return <p className="text-[0.875rem] text-ash">Add an account first (Accounts), so we know where the money moved.</p>;
  return (
    <ActionForm action={recordFinanceEntry} submit={verb}>
      <input type="hidden" name="dueId" value={due.id} />
      <input type="hidden" name="key" value={randomUUID()} />
      <p className="text-[0.875rem] text-ash">
        {due.title}
        {due.counterparty ? ` · ${due.counterparty}` : ""} · <strong className="text-bone">{money(left)}</strong> left
      </p>
      <Field label="Amount (₹)" hint="Part payments are fine. More than what's left is refused.">
        <input name="amount" inputMode="decimal" required defaultValue={(left / 100).toFixed(2).replace(/\.00$/, "")} className={input} />
      </Field>
      <Field label={due.direction === "IN" ? "Received into" : "Paid from"}>
        <Select name="accountId" options={accountOptions(accounts)} defaultValue={accounts[0]?.id} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><input type="date" name="date" defaultValue={today} max={today} required className={input} /></Field>
        <Field label="Method"><Select name="method" options={METHODS} defaultValue="Bank transfer" /></Field>
      </div>
      <Field label="Reference" hint="UTR, cheque number…"><input name="reference" className={input} /></Field>
      <Field label="Note"><input name="note" className={input} /></Field>
    </ActionForm>
  );
}

/** Money in or out with no due behind it (bank charges, a one-off receipt). */
export function MoneyForm({ direction, accounts, today }: { direction: "IN" | "OUT"; accounts: AccountRow[]; today: string }) {
  if (!accounts.length) return <p className="text-[0.875rem] text-ash">Add an account first.</p>;
  const kinds = direction === "IN" ? [["CLIENT", "From a client"], ["OTHER", "Other income"], ["DEPOSIT", "Deposit returned"]] : [["OTHER", "Other cost"], ["SOFTWARE", "Software"], ["RENT", "Rent"], ["CREATOR", "Creator"], ["VENDOR", "Vendor"], ["DEPOSIT", "Deposit paid"]];
  return (
    <ActionForm action={recordFinanceEntry} submit={direction === "IN" ? "Record money in" : "Record money out"} reset>
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="key" value={randomUUID()} />
      <Field label="Amount (₹)"><input name="amount" inputMode="decimal" required className={input} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Account"><Select name="accountId" options={accountOptions(accounts)} defaultValue={accounts[0]?.id} required /></Field>
        <Field label="Date"><input type="date" name="date" defaultValue={today} max={today} required className={input} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="What"><Select name="kind" options={kinds as [string, string][]} defaultValue={kinds[0]![0]} /></Field>
        <Field label="Business"><Select name="division" options={DIV} defaultValue="SHARED" /></Field>
      </div>
      <Field label={direction === "IN" ? "From" : "To"}><input name="counterparty" className={input} /></Field>
      <Field label="Reference"><input name="reference" className={input} /></Field>
    </ActionForm>
  );
}

export function DueForm({ direction }: { direction: "IN" | "OUT" }) {
  const kinds = direction === "IN" ? [["CLIENT", "Client payment"], ["DEPOSIT", "Deposit to get back"], ["OTHER", "Other"]] : [["VENDOR", "Vendor bill"], ["CREATOR", "Creator fee"], ["RENT", "Rent"], ["SOFTWARE", "Software"], ["TAX", "Tax"], ["DEPOSIT", "Deposit to pay"], ["OTHER", "Other"]];
  return (
    <ActionForm action={addFinanceDue} submit={direction === "IN" ? "Add receivable" : "Add bill"} reset>
      <input type="hidden" name="direction" value={direction} />
      <Field label="What it's for"><input name="title" required className={input} placeholder={direction === "IN" ? "Balance for the launch film" : "Studio hire · 12 Jan"} /></Field>
      <Field label={direction === "IN" ? "Who pays us" : "Who we pay"}><input name="counterparty" className={input} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (₹)"><input name="amount" inputMode="decimal" required className={input} /></Field>
        <Field label="Due on"><input type="date" name="dueDate" required className={input} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kind"><Select name="kind" options={kinds as [string, string][]} defaultValue={kinds[0]![0]} /></Field>
        <Field label="Business"><Select name="division" options={DIV} defaultValue="MEDIA" /></Field>
      </div>
      {direction === "IN" && <Field label="Expected on" hint="When the client has promised to pay. Only promised money counts in the 'with collections' forecast."><input type="date" name="expectedDate" className={input} /></Field>}
      <label className="flex items-center gap-2 text-[0.875rem] text-ash"><input type="checkbox" name="refundable" /> A refundable deposit (kept apart from running costs)</label>
      <Field label="Note"><input name="note" className={input} /></Field>
    </ActionForm>
  );
}

export function ExpectedForm({ id, expectedDate }: { id: string; expectedDate?: string | null }) {
  return (
    <ActionForm action={editFinanceDue} submit="Save date" inline>
      <input type="hidden" name="id" value={id} />
      <Field label="Client promised to pay on"><input type="date" name="expectedDate" defaultValue={expectedDate ?? ""} className={input} /></Field>
    </ActionForm>
  );
}

export function CancelDueForm({ id }: { id: string }) {
  return (
    <ActionForm action={editFinanceDue} submit="Cancel this due" tone="secondary" confirm="Cancel it? It stops counting in what's owed." inline>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value="CANCELLED" />
    </ActionForm>
  );
}

export function AccountForm({ account, today }: { account?: AccountRow; today: string }) {
  return (
    <ActionForm action={saveFinanceAccount} submit={account ? "Save account" : "Add account"} reset={!account}>
      {account && <input type="hidden" name="id" value={account.id} />}
      <Field label="Name"><input name="name" required defaultValue={account?.name} className={input} placeholder="HDFC current account" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kind"><Select name="kind" options={[["BANK", "Bank"], ["CASH", "Cash"], ["UPI", "UPI wallet"], ["CARD", "Card"]]} defaultValue={account?.kind ?? "BANK"} /></Field>
        <Field label="Last 4 digits" hint="Never the full number."><input name="last4" inputMode="numeric" maxLength={4} defaultValue={account?.last4 ?? ""} className={input} /></Field>
      </div>
      <Field label="Business" hint="Shared accounts are counted once, as shared, never split."><Select name="division" options={DIV} defaultValue={account?.division ?? "SHARED"} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Opening balance (₹)"><input name="opening" inputMode="decimal" required defaultValue={account ? String(account.openingPaise / 100) : ""} className={input} /></Field>
        <Field label="As on"><input type="date" name="openingDate" required defaultValue={account?.openingDate ?? today} className={input} /></Field>
      </div>
      {account && <label className="flex items-center gap-2 text-[0.875rem] text-ash"><input type="checkbox" name="archived" defaultChecked={account.archived} /> Closed (hide it)</label>}
    </ActionForm>
  );
}

export function TransferForm({ accounts, today }: { accounts: AccountRow[]; today: string }) {
  if (accounts.length < 2) return <p className="text-[0.875rem] text-ash">Add a second account to move money between them.</p>;
  return (
    <ActionForm action={moveBetweenAccounts} submit="Move money" reset>
      <input type="hidden" name="key" value={randomUUID()} />
      <p className="text-[0.8125rem] text-ash">Between your own accounts. It doesn&apos;t change total cash.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From"><Select name="fromId" options={accountOptions(accounts)} defaultValue={accounts[0]?.id} required /></Field>
        <Field label="To"><Select name="toId" options={accountOptions(accounts)} defaultValue={accounts[1]?.id} required /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (₹)"><input name="amount" inputMode="decimal" required className={input} /></Field>
        <Field label="Date"><input type="date" name="date" defaultValue={today} max={today} required className={input} /></Field>
      </div>
      <Field label="Note"><input name="note" className={input} /></Field>
    </ActionForm>
  );
}

export function ReverseForm({ id }: { id: string }) {
  return (
    <ActionForm action={reverseFinanceEntry} submit="Reverse" tone="secondary" confirm="Reverse this entry? A matching opposite entry is added; the original stays on record.">
      <input type="hidden" name="id" value={id} />
      <Field label="Why"><input name="reason" required className={input} placeholder="Bounced, entered twice…" /></Field>
    </ActionForm>
  );
}

/** A credit note, write-off or tax withheld: lowers what's owed without moving cash. */
export function CreditForm({ dueId, left, today }: { dueId: string; left: number; today: string }) {
  return (
    <ActionForm action={addFinanceCredit} submit="Save credit" tone="secondary" reset confirm="Lower what's owed by this amount? Cash doesn't change.">
      <h3 className="text-[0.875rem] font-semibold text-bone">Credit or write-off</h3>
      <p className="text-[0.75rem] text-ash">For a credit note, a discount agreed after billing, or tax the client withheld. Up to {money(left)}.</p>
      <input type="hidden" name="dueId" value={dueId} />
      <input type="hidden" name="key" value={randomUUID()} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (₹)"><input name="amount" inputMode="decimal" required className={input} /></Field>
        <Field label="Date"><input type="date" name="date" required defaultValue={today} className={input} /></Field>
      </div>
      <Field label="What for"><input name="reason" required maxLength={300} className={input} placeholder="Credit note CN-12 · TDS withheld · write-off" /></Field>
      <Field label="Reference"><input name="reference" maxLength={80} className={input} /></Field>
    </ActionForm>
  );
}

export function ReverseCreditForm({ id }: { id: string }) {
  return (
    <ActionForm action={reverseFinanceCredit} submit="Reverse" tone="secondary" confirm="Reverse this credit? What's owed goes back up." inline>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}
