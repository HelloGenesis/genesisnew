/**
 * REVIEW ROUNDS (Genesis, 21 Dec 2026) — pure rules. A deliverable is every
 * version sharing a title. A round is one client decision asking for changes,
 * however many comments came with it. When the rounds included are used up,
 * the next round waits for an approved change request before more billable
 * work; a new version always needs a fresh decision.
 */

export type Version = { id: string; title: string; version: number; status: string; roundUsed: boolean; overLimit: boolean; extraApprovedAt: Date | null };

export function roundsUsed(versions: Version[], title: string) {
  return versions.filter((v) => v.title === title && v.roundUsed).length;
}

/** Whether the client's "changes" on this deliverable would go past the included rounds. */
export function isOverLimit(included: number | null, usedBefore: number) {
  return included !== null && usedBefore + 1 > included;
}

/**
 * Why the next version can't go to the client yet, or null: the last round
 * went past the limit and the client hasn't approved the extra round.
 */
export function sendBlocked(versions: Version[], title: string): string | null {
  const blocking = versions.filter((v) => v.title === title && v.overLimit && !v.extraApprovedAt).sort((a, b) => b.version - a.version)[0];
  return blocking ? `v${blocking.version}'s changes went past the rounds included. Record the client's approval of the extra round (and its cost) first.` : null;
}

export function roundSummary(included: number | null, used: number) {
  if (included === null) return `${used} round${used === 1 ? "" : "s"} used`;
  const left = included - used;
  return left >= 0 ? `${used} of ${included} rounds used · ${left} left` : `${used} of ${included} rounds used · ${-left} extra`;
}

/**
 * Whether every piece on a project is approved on its latest version
 * (Genesis, 21 Dec 2026): the point at which finance is asked to bill once.
 */
export function readyToBill(versions: { title: string; version: number; status: string }[]) {
  const latest = new Map<string, { version: number; status: string }>();
  for (const v of versions) if (!latest.has(v.title) || latest.get(v.title)!.version < v.version) latest.set(v.title, v);
  return latest.size > 0 && [...latest.values()].every((v) => v.status === "APPROVED");
}
