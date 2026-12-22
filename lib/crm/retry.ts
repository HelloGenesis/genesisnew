/**
 * Outbox retry schedule (Genesis, 21 Dec 2026; pulled out of lib/crm/notify so
 * it can be tested). After a failed attempt: wait 5 × attempts² minutes, at
 * most 4 hours; after the sixth attempt, give up and show it as failed.
 */
export const MAX_ATTEMPTS = 6;
export function afterFailure(attempts: number) {
  return { status: attempts >= MAX_ATTEMPTS ? ("FAILED" as const) : ("PENDING" as const), waitMinutes: Math.min(240, 5 * attempts * attempts) };
}
