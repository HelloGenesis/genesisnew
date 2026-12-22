/**
 * DATES AND AGEING (Genesis, 21 Dec 2026) — pure rules shared by the
 * dashboard, the project list, the data checks and receivables.
 *
 * Business days run on Asia/Kolkata. A follow-up at 23:50 IST on the 21st is
 * due on the 21st, even though it is already the 21st 18:20 in UTC.
 */

const IST_MS = 330 * 60_000;

/** The business day (YYYY-MM-DD, Asia/Kolkata) a moment falls on. */
export function istDay(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** Whole days from one business day to another (b − a). */
export function dayGap(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** A reason the dates can't be saved, or null. Start may be blank; if both are set, start ≤ due. */
export function dateProblem(start: Date | null, due: Date | null): string | null {
  if (start && due && start.getTime() > due.getTime()) return "The start date is after the due date. Fix one of them.";
  return null;
}

export type Deadline = "done" | "undated" | "late" | "soon" | "ok";

/**
 * Where a job stands against its due date. Undated is its own state and
 * never counts as "on time": ten undated jobs show "10 missing dates" even
 * with zero late. "Soon" is within `soonDays` business days.
 */
export function deadline(p: { status: string; dueDate: Date | null }, today: string, soonDays = 3): Deadline {
  if (p.status !== "ACTIVE") return "done";
  if (!p.dueDate) return "undated";
  const gap = dayGap(today, p.dueDate.toISOString().slice(0, 10));
  if (gap < 0) return "late";
  if (gap <= soonDays) return "soon";
  return "ok";
}

export function deadlineCounts(rows: { status: string; dueDate: Date | null }[], today: string) {
  const c = { undated: 0, late: 0, soon: 0, ok: 0 };
  for (const r of rows) {
    const d = deadline(r, today);
    if (d !== "done") c[d]++;
  }
  return c;
}

/** Ageing buckets by days past due, without overlap (Zoho-style). */
export const AGE_BUCKETS = [
  { key: "current", label: "Current", min: -Infinity, max: 0 },
  { key: "1-7", label: "1–7 days", min: 1, max: 7 },
  { key: "8-15", label: "8–15 days", min: 8, max: 15 },
  { key: "16-30", label: "16–30 days", min: 16, max: 30 },
  { key: "31-60", label: "31–60 days", min: 31, max: 60 },
  { key: "61-90", label: "61–90 days", min: 61, max: 90 },
  { key: "90+", label: "Over 90 days", min: 91, max: Infinity },
] as const;
export type AgeKey = (typeof AGE_BUCKETS)[number]["key"];

/** The bucket for a positive balance due on `due` (YYYY-MM-DD); null due → "nodue" for review. */
export function ageBucket(due: string | null, today: string): AgeKey | "nodue" {
  if (!due) return "nodue";
  const late = dayGap(due, today);
  return AGE_BUCKETS.find((b) => late >= b.min && late <= b.max)!.key;
}

/** Outstanding on an issued document: total − settled receipts − live credits, never below zero. */
export function balanceAfter(total: number, received: number, credits: number) {
  return Math.max(0, total - received - credits);
}
