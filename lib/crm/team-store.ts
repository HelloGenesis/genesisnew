import "server-only";

import { getPrisma } from "@/lib/db";

import { type Booking, addWeeks, weekLoad, wouldOverload } from "./workload";

/** Planner data: people, their capacity, and bookings for `weeks` weeks from `from` (a Monday). */
export async function plannerData(userIds: string[], from: string, weeks: number) {
  const prisma = getPrisma(null);
  const until = addWeeks(from, weeks);
  const [caps, rows] = await Promise.all([
    prisma.teamCapacity.findMany({ where: { userId: { in: userIds } } }),
    prisma.teamBooking.findMany({
      where: { userId: { in: userIds }, weekStart: { gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${until}T00:00:00Z`) } },
      include: { project: { select: { id: true, number: true, name: true, dueDate: true, status: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const cap = new Map(caps.map((c) => [c.userId, c]));
  const bookings = rows.map((b) => ({ ...b, week: b.weekStart.toISOString().slice(0, 10) }));
  return { cap, bookings };
}

export const asBooking = (b: { userId: string; weekStart: Date; kind: string; tenths: number; tentative: boolean; projectId: string | null }): Booking => ({ ...b, weekStart: b.weekStart.toISOString().slice(0, 10) });

/** Hours over capacity each week would go if these were added (empty when none). */
export async function overloadPreview(userId: string, weeks: string[], add: { hours: number; kind: string; tentative: boolean }) {
  const prisma = getPrisma(null);
  const [cap, rows] = await Promise.all([
    prisma.teamCapacity.findUnique({ where: { userId } }),
    prisma.teamBooking.findMany({ where: { userId, weekStart: { in: weeks.map((w) => new Date(`${w}T00:00:00Z`)) } } }),
  ]);
  const hours = cap?.weeklyHours ?? 40;
  return weeks
    .map((w) => ({ week: w, over: wouldOverload(hours, rows.filter((r) => r.weekStart.toISOString().slice(0, 10) === w).map(asBooking), add), load: weekLoad(hours, rows.filter((r) => r.weekStart.toISOString().slice(0, 10) === w).map(asBooking)) }))
    .filter((x) => x.over > 0);
}
