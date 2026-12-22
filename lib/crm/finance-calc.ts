/**
 * FINANCE MATHS (Genesis, 21 Dec 2026). Pure: no database, so the dashboard,
 * the reports and the tests share one set of rules. Amounts are integer paise;
 * dates are "YYYY-MM-DD" business days in Asia/Kolkata.
 *
 * - Cash = each account's opening balance + settled IN − settled OUT on or
 *   after its opening date, up to the day. A transfer is an OUT and an IN, so
 *   it cancels out in the consolidated figure. A reversal is its own opposite
 *   entry, so nothing is edited and the sum stays right.
 * - What's left on a due = its amount − what's been paid against it (entries
 *   the due's way, less any reversed). Counted once, overdue or not.
 * - Commitments by a day = what's left on every open PAY due falling on or
 *   before it, overdue included.
 * - Expected in = what's left on open RECEIVE dues whose client has promised a
 *   date on or before it (an overdue invoice with no promised date is shown
 *   apart, never assumed).
 * - Projected = cash − commitments (+ expected in, only when asked).
 * - Gap = how far projected falls below zero; the earliest day it first dips
 *   is flagged even if it recovers by the end.
 */

export type Dir = "IN" | "OUT";
export type Division = "MEDIA" | "ESTATE" | "COWORKING" | "BOUNCE_TOWN" | "SHARED";
export const DIVISIONS: { key: Division; label: string }[] = [
  { key: "MEDIA", label: "Genesis Media" },
  { key: "ESTATE", label: "Genesis Estate" },
  { key: "COWORKING", label: "Genesis Coworking" },
  { key: "BOUNCE_TOWN", label: "Bounce Town" },
  { key: "SHARED", label: "Shared" },
];
export const divisionLabel = (d: string) => DIVISIONS.find((x) => x.key === d)?.label ?? d;

export type CalcAccount = { id: string; openingPaise: number; openingDate: string; division: Division; archived?: boolean };
export type CalcEntry = { id: string; accountId: string; date: string; direction: Dir; amountPaise: number; dueId?: string | null; division: Division; transferId?: string | null };
export type CalcDue = {
  id: string;
  direction: Dir;
  kind: string;
  title: string;
  counterparty?: string | null;
  division: Division;
  dueDate: string;
  expectedDate?: string | null;
  amountPaise: number;
  status: "OPEN" | "PARTIAL" | "PAID" | "CANCELLED";
  /** Live credit notes / write-offs against it (Genesis, 21 Dec 2026): lower what's owed, never cash. */
  creditPaise?: number;
};

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** The day a monthly item falls on in `month`, month-end safe (31st → 30 Nov, 28/29 Feb). */
export const dayInMonth = (month: string, day: number) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(Math.max(1, day), last)).padStart(2, "0")}`;
};

/** Cash in the given accounts at the end of `asOf`. */
export function cashOn(accounts: CalcAccount[], entries: CalcEntry[], asOf: string) {
  const ids = new Map(accounts.map((a) => [a.id, a]));
  let n = accounts.reduce((s, a) => s + (a.openingDate <= asOf ? a.openingPaise : 0), 0);
  for (const e of entries) {
    const a = ids.get(e.accountId);
    if (!a || e.date < a.openingDate || e.date > asOf) continue;
    n += e.direction === "IN" ? e.amountPaise : -e.amountPaise;
  }
  return n;
}

/** Cash per account at the end of `asOf`. */
export function balances(accounts: CalcAccount[], entries: CalcEntry[], asOf: string) {
  return accounts.map((a) => ({ id: a.id, paise: cashOn([a], entries, asOf) }));
}

/** Paid (or received) so far against each due: entries its way, less entries back. */
export function paidAgainst(dues: CalcDue[], entries: CalcEntry[]) {
  const dir = new Map(dues.map((d) => [d.id, d.direction]));
  const paid = new Map<string, number>();
  for (const e of entries) {
    if (!e.dueId || !dir.has(e.dueId)) continue;
    const sign = e.direction === dir.get(e.dueId) ? 1 : -1;
    paid.set(e.dueId, (paid.get(e.dueId) ?? 0) + sign * e.amountPaise);
  }
  return paid;
}

export type Outstanding<D extends CalcDue = CalcDue> = D & { paid: number; left: number; overdue: boolean };

/** Every due with what's paid and what's left; paid-off and cancelled ones have left = 0. */
export function outstanding<D extends CalcDue>(dues: D[], entries: CalcEntry[], today: string): Outstanding<D>[] {
  const paid = paidAgainst(dues, entries);
  return dues.map((d) => {
    const p = Math.max(0, paid.get(d.id) ?? 0);
    const left = d.status === "CANCELLED" || d.status === "PAID" ? 0 : Math.max(0, d.amountPaise - (d.creditPaise ?? 0) - p);
    return { ...d, paid: p, left, overdue: left > 0 && d.dueDate < today };
  });
}

/** The status a due should have after payments: PAID when nothing's left, PARTIAL when some is paid. */
export function statusAfter(amountPaise: number, paid: number, current: CalcDue["status"], credit = 0): CalcDue["status"] {
  if (current === "CANCELLED") return current;
  if (paid + credit >= amountPaise) return "PAID";
  return paid > 0 ? "PARTIAL" : "OPEN";
}

export type Projection = {
  cash: number;
  commitments: number;
  expected: number;
  projected: number;
  gap: number;
  /** The first day the running balance goes below zero, and by how much at its lowest before `until`. */
  firstShortfall: { day: string; paise: number } | null;
  /** The dues that make up the commitments, soonest first. */
  causes: Outstanding[];
  overdueReceivable: number;
  /** Day-by-day closing balance from today to `until` (for the dashed forecast line). */
  series: { day: string; paise: number }[];
};

/** Cash today and what it becomes by `until`, conservatively unless `withCollections`. */
export function project(o: { accounts: CalcAccount[]; entries: CalcEntry[]; dues: CalcDue[]; today: string; until: string; withCollections: boolean }): Projection {
  const cash = cashOn(o.accounts, o.entries, o.today);
  const rows = outstanding(o.dues, o.entries, o.today).filter((d) => d.left > 0);
  const pay = rows.filter((d) => d.direction === "OUT" && d.dueDate <= o.until).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const collect = rows.filter((d) => d.direction === "IN" && d.expectedDate && d.expectedDate <= o.until);
  const commitments = pay.reduce((n, d) => n + d.left, 0);
  const expected = o.withCollections ? collect.reduce((n, d) => n + d.left, 0) : 0;
  const projected = cash - commitments + expected;

  const series: { day: string; paise: number }[] = [];
  let firstShortfall: Projection["firstShortfall"] = null;
  const span = Math.max(0, daysBetween(o.today, o.until));
  for (let i = 0; i <= span; i++) {
    const day = addDays(o.today, i);
    const out = pay.filter((d) => d.dueDate <= day).reduce((n, d) => n + d.left, 0);
    const inn = o.withCollections ? collect.filter((d) => d.expectedDate! <= day).reduce((n, d) => n + d.left, 0) : 0;
    const bal = cash - out + inn;
    series.push({ day, paise: bal });
    if (bal < 0 && !firstShortfall) firstShortfall = { day, paise: -bal };
    if (bal < 0 && firstShortfall) firstShortfall.paise = Math.max(firstShortfall.paise, -bal);
  }
  return {
    cash,
    commitments,
    expected,
    projected,
    gap: Math.max(0, -projected),
    firstShortfall,
    causes: pay,
    overdueReceivable: rows.filter((d) => d.direction === "IN" && d.dueDate < o.today && !d.expectedDate).reduce((n, d) => n + d.left, 0),
    series,
  };
}

/** Closing cash for each of the last `days` days (the solid line). */
export function history(accounts: CalcAccount[], entries: CalcEntry[], today: string, days: number) {
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(today, i - days + 1);
    return { day, paise: cashOn(accounts, entries, day) };
  });
}

/** Filters to one business. SHARED accounts and dues are kept apart, never split or counted per business. */
export function forDivision<T extends { division: Division }>(rows: T[], division: Division | "ALL") {
  return division === "ALL" ? rows : rows.filter((r) => r.division === division);
}

/** Groups open dues for the calendar list: overdue, today, the next 7 days, later. */
export function groupDues<D extends CalcDue>(rows: Outstanding<D>[], today: string) {
  const open = rows.filter((d) => d.left > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const week = addDays(today, 7);
  return {
    overdue: open.filter((d) => d.dueDate < today),
    today: open.filter((d) => d.dueDate === today),
    week: open.filter((d) => d.dueDate > today && d.dueDate <= week),
    later: open.filter((d) => d.dueDate > week),
  };
}

/** Splits a shared cost across businesses so the parts add up to exactly the whole (the last part takes the rounding). */
export function splitExactly(totalPaise: number, shares: { division: Division; percent: number }[]) {
  const sum = shares.reduce((n, s) => n + s.percent, 0);
  if (!shares.length || sum <= 0) return [];
  let given = 0;
  return shares.map((s, i) => {
    const part = i === shares.length - 1 ? totalPaise - given : Math.round((totalPaise * s.percent) / sum);
    given += part;
    return { division: s.division, paise: part };
  });
}

/** The amount that can still be paid against a due; a payment above it is refused. */
export function canPay(due: { amountPaise: number; status: CalcDue["status"]; creditPaise?: number }, paidSoFar: number, amount: number): string | null {
  if (!Number.isInteger(amount) || amount <= 0) return "Enter an amount above zero.";
  if (due.status === "CANCELLED") return "This due was cancelled.";
  const left = due.amountPaise - (due.creditPaise ?? 0) - paidSoFar;
  if (left <= 0) return "This is already paid in full.";
  if (amount > left) return `That's more than the ₹${(left / 100).toLocaleString("en-IN")} left on it.`;
  return null;
}

/** Whether a credit of `amount` fits on a due: positive, and no more than what's still owed. */
export function canCredit(due: { amountPaise: number; status: CalcDue["status"]; creditPaise?: number }, paidSoFar: number, amount: number): string | null {
  if (!Number.isInteger(amount) || amount <= 0) return "Enter an amount above zero.";
  if (due.status === "CANCELLED") return "This due was cancelled.";
  const left = due.amountPaise - (due.creditPaise ?? 0) - paidSoFar;
  if (amount > left) return `That's more than the ₹${(left / 100).toLocaleString("en-IN")} still owed.`;
  return null;
}
