/**
 * RETAINERS (Genesis, 21 Dec 2026) — pure rules. A retainer is a monthly fee
 * for an ongoing scope. MRR counts only retainers running on the day (not
 * paused, started, not past their end); one-off work never counts. Dates are
 * IST business days, "YYYY-MM-DD".
 */

export type RetainerFacts = {
  monthlyPaise: number;
  startDate: string;
  endDate: string | null;
  autoRenew: boolean;
  termMonths: number | null;
  pausedFrom: string | null;
  pausedUntil: string | null;
  endedAt: string | null;
};

export type RetainerState = "UPCOMING" | "ACTIVE" | "PAUSED" | "EXPIRED" | "ENDED";

/** Adds months to a day, clamped to month end (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** The day the current term ends: an auto-renewing retainer rolls on term by term; otherwise its end date. */
export function termEnd(r: RetainerFacts, on: string): string | null {
  if (!r.endDate) return null;
  if (!r.autoRenew || !r.termMonths) return r.endDate;
  let end = r.endDate;
  for (let i = 0; i < 600 && end < on; i++) end = addMonths(end, r.termMonths);
  return end;
}

export function stateOn(r: RetainerFacts, on: string): RetainerState {
  if (r.endedAt && r.endedAt <= on) return "ENDED";
  if (on < r.startDate) return "UPCOMING";
  const end = termEnd(r, on);
  if (end && on > end) return "EXPIRED";
  if (r.pausedFrom && r.pausedFrom <= on && (!r.pausedUntil || on < r.pausedUntil)) return "PAUSED";
  return "ACTIVE";
}

/** Monthly recurring revenue on a day: the sum of active retainers. */
export const mrr = (rs: RetainerFacts[], on: string) => rs.filter((r) => stateOn(r, on) === "ACTIVE").reduce((n, r) => n + r.monthlyPaise, 0);

/** Retainers whose current (non-renewing) term ends within `days` — the renewal conversation. */
export function renewalsDue<T extends RetainerFacts>(rs: T[], on: string, days = 30): T[] {
  const until = new Date(Date.parse(`${on}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
  return rs.filter((r) => {
    if (r.autoRenew || stateOn(r, on) !== "ACTIVE") return false;
    const end = termEnd(r, on);
    return Boolean(end && end >= on && end <= until);
  });
}

/** The fee for one calendar month ("YYYY-MM"), pro-rated by active days (pauses and partial months excluded). */
export function monthFee(r: RetainerFacts, month: string): number {
  const [y, m] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let active = 0;
  for (let d = 1; d <= days; d++) if (stateOn(r, `${month}-${String(d).padStart(2, "0")}`) === "ACTIVE") active++;
  return active === days ? r.monthlyPaise : Math.round((r.monthlyPaise * active) / days);
}
