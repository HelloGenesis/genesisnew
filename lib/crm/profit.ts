import "server-only";

import { getPrisma } from "@/lib/db";

import { costSplit, profitOf } from "./creator-rules";

/**
 * PROJECT PROFIT (Genesis, 21 Dec 2026). Net revenue = issued invoices before
 * GST (sent or paid; drafts and cancelled never count) across every revision
 * of the project's quote. Direct cost = expenses booked to the project + matched
 * creator and vendor bills (actual); confirmed but unbilled work is shown as
 * committed. Paying a bill never changes cost. Margin = profit ÷ revenue,
 * markup = profit ÷ cost, blank on a zero base.
 */
export type ProjectProfit = {
  projectId: string;
  revenue: number;
  expenses: number;
  creators: { actual: number; committed: number };
  vendors: { actual: number; committed: number };
  actualCost: number;
  committed: number;
  profit: number;
  margin: number | null;
  markup: number | null;
  /** Profit if every committed cost lands. */
  forecastProfit: number;
};

export async function projectProfits(projectIds: string[]): Promise<Map<string, ProjectProfit>> {
  const prisma = getPrisma(null);
  if (!projectIds.length) return new Map();
  const projects = await prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, quoteId: true, quote: { select: { id: true, revisionOfId: true } } } });
  const roots = new Map(projects.filter((p) => p.quote).map((p) => [p.id, p.quote!.revisionOfId ?? p.quote!.id]));
  const [family, expenses, creators, vendors] = await Promise.all([
    prisma.quote.findMany({ where: { OR: [{ id: { in: [...roots.values()] } }, { revisionOfId: { in: [...roots.values()] } }] }, select: { id: true, revisionOfId: true } }),
    prisma.expense.groupBy({ by: ["projectId"], where: { projectId: { in: projectIds } }, _sum: { amountPaise: true } }),
    prisma.creatorAssignment.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, booking: true, feePaise: true, earnedPaise: true, allocations: { where: { bill: { status: { in: ["VERIFIED", "SCHEDULED", "PAID"] } } }, select: { amountPaise: true } } } }),
    prisma.vendorAssignment.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, status: true, feePaise: true, invoices: { where: { status: { in: ["APPROVED", "PAID"] } }, select: { amountPaise: true } } } }),
  ]);
  const rootOf = new Map(family.map((q) => [q.id, q.revisionOfId ?? q.id]));
  const invoices = await prisma.invoice.groupBy({ by: ["quoteId"], where: { quoteId: { in: family.map((q) => q.id) }, status: { in: ["SENT", "PAID"] } }, _sum: { subtotalPaise: true } });
  const out = new Map<string, ProjectProfit>();
  for (const p of projects) {
    const root = roots.get(p.id);
    const revenue = root ? invoices.filter((i) => i.quoteId && rootOf.get(i.quoteId) === root).reduce((n, i) => n + (i._sum.subtotalPaise ?? 0), 0) : 0;
    const exp = expenses.find((e) => e.projectId === p.id)?._sum.amountPaise ?? 0;
    const c = costSplit(creators.filter((a) => a.projectId === p.id).map((a) => ({ committedPaise: a.booking === "CONFIRMED" ? (a.feePaise ?? 0) : ["CANCELLED", "REPLACED"].includes(a.booking) ? a.earnedPaise : 0, billedPaise: a.allocations.reduce((n, x) => n + x.amountPaise, 0) })));
    const v = costSplit(vendors.filter((a) => a.projectId === p.id).map((a) => ({ committedPaise: ["ACCEPTED", "SUBMITTED", "APPROVED", "PAID"].includes(a.status) ? a.feePaise : 0, billedPaise: a.invoices.reduce((n, x) => n + x.amountPaise, 0) })));
    const actualCost = exp + c.actual + v.actual;
    const committed = c.committed + v.committed;
    const pr = profitOf(revenue, actualCost);
    out.set(p.id, { projectId: p.id, revenue, expenses: exp, creators: { actual: c.actual, committed: c.committed }, vendors: { actual: v.actual, committed: v.committed }, actualCost, committed, ...pr, forecastProfit: revenue - actualCost - committed });
  }
  return out;
}
