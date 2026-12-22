/**
 * QUOTE FAMILIES (Genesis, 21 Dec 2026) — pure rules for a quote and its
 * revisions (R1, R2…). The approved value is the latest accepted version; a
 * newer draft doesn't change it until it's accepted, and then only the
 * difference is added to the job. Invoices already raised never change.
 */

type Version = { id: string; status: string; acceptedAt: Date | null; revision: number; totalPaise: number };

/** The latest accepted (or paid) version, or null. */
export function approvedOf<R extends Version>(rows: R[]): R | null {
  return rows.filter((r) => r.status === "ACCEPTED" || r.status === "PAID").sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.revision - b.revision).at(-1) ?? null;
}

/** What accepting a revision adds to (or takes off) the job: new − previously approved. */
export function approvedDelta(previousPaise: number, nextPaise: number) {
  return nextPaise - previousPaise;
}
