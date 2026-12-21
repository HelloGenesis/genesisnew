import "server-only";

import { getPrisma } from "@/lib/db";

import { DIVISIONS, divisionLabel, outstanding, project } from "./finance-calc";
import { financeSnapshot } from "./finance-store";
import { slipFigures } from "./payroll";
import { listSlips } from "./payroll-store";

/** Finance's reports as plain tables (shown on the page, downloaded as CSV). */
export type Report = { key: string; title: string; note?: string; head: string[]; rows: (string | number)[][]; money: number[] };

const rs = (p: number) => Math.round(p) / 100;

export async function financeReports(demo: boolean): Promise<Report[]> {
  const snap = await financeSnapshot(demo);
  const { today, accounts, entries, dues } = snap;
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - (5 - i));
    return d.toISOString().slice(0, 7);
  });

  /* Cash movement: in and out by month, transfers left out (they cancel). */
  const flows = entries.filter((e) => !e.transferId);
  const cash: Report = {
    key: "cash", title: "Cash movement", note: "Settled money in and out by month. Moves between your own accounts are left out.",
    head: ["Month", "In", "Out", "Net"], money: [1, 2, 3],
    rows: months.map((m) => {
      const inn = flows.filter((e) => e.date.startsWith(m) && e.direction === "IN").reduce((n, e) => n + e.amountPaise, 0);
      const out = flows.filter((e) => e.date.startsWith(m) && e.direction === "OUT").reduce((n, e) => n + e.amountPaise, 0);
      return [m, rs(inn), rs(out), rs(inn - out)];
    }),
  };

  /* Spend by business: money out by division this month and the last three. */
  const span = months.slice(-3);
  const byDiv: Report = {
    key: "division", title: "Spend by business", note: `Money out, ${span[0]} to ${span.at(-1)}. Shared costs stay shared, never split.`,
    head: ["Business", ...span, "Total"], money: [1, 2, 3, 4],
    rows: DIVISIONS.map((d) => {
      const per = span.map((m) => flows.filter((e) => e.direction === "OUT" && e.division === d.key && e.date.startsWith(m)).reduce((n, e) => n + e.amountPaise, 0));
      return [d.label, ...per.map(rs), rs(per.reduce((a, b) => a + b, 0))];
    }),
  };

  /* Payroll by month, from the salary slips (the real book only). */
  const payroll: Report = { key: "payroll", title: "Payroll by month", head: ["Month", "People", "Gross", "Deductions", "Net pay", "Cost to company"], money: [2, 3, 4, 5], rows: [] };
  /* Spend by category, from Expenses. */
  const category: Report = { key: "category", title: "Spend by category", note: "From Expenses, the last 6 months.", head: ["Category", "Amount", "GST", "Entries"], money: [1, 2], rows: [] };
  const margins: Report = { key: "margins", title: "Project margins", note: "Invoiced to clients against expenses booked to the project.", head: ["Project", "Invoiced", "Costs", "Margin", "Margin %"], money: [1, 2, 3], rows: [] };
  if (!demo) {
    const slips = await listSlips();
    payroll.rows = months.map((m) => {
      const s = slips.filter((x) => x.month === m).map(slipFigures);
      return [m, s.length, rs(s.reduce((n, f) => n + f.earnedGross, 0)), rs(s.reduce((n, f) => n + f.totalDeductions, 0)), rs(s.reduce((n, f) => n + f.net, 0)), rs(s.reduce((n, f) => n + f.cost, 0))];
    });
    const prisma = getPrisma(null);
    const groups = await prisma.expense.groupBy({ by: ["category"], where: { date: { gte: new Date(`${months[0]}-01T00:00:00Z`) } }, _sum: { amountPaise: true, gstPaise: true }, _count: true });
    category.rows = groups.sort((a, b) => (b._sum.amountPaise ?? 0) - (a._sum.amountPaise ?? 0)).map((g) => [g.category.replace(/_/g, " ").toLowerCase(), rs(g._sum.amountPaise ?? 0), rs(g._sum.gstPaise ?? 0), g._count]);
    const projects = await prisma.project.findMany({ where: { workspaceId: null }, select: { id: true, name: true, quoteId: true }, take: 200, orderBy: { createdAt: "desc" } });
    const costs = await prisma.expense.groupBy({ by: ["projectId"], where: { projectId: { in: projects.map((p) => p.id) } }, _sum: { amountPaise: true } });
    const quoteIds = projects.map((p) => p.quoteId).filter(Boolean) as string[];
    const inv = quoteIds.length ? await prisma.invoice.groupBy({ by: ["quoteId"], where: { quoteId: { in: quoteIds }, status: { in: ["SENT", "PAID"] } }, _sum: { subtotalPaise: true } }) : [];
    margins.rows = projects
      .map((p) => {
        const billed = inv.find((i) => i.quoteId === p.quoteId)?._sum.subtotalPaise ?? 0;
        const cost = costs.find((c) => c.projectId === p.id)?._sum.amountPaise ?? 0;
        return { p, billed, cost };
      })
      .filter((x) => x.billed || x.cost)
      .map(({ p, billed, cost }) => [p.name, rs(billed), rs(cost), rs(billed - cost), billed ? `${Math.round(((billed - cost) / billed) * 100)}%` : "—"]);
  }

  const rows = outstanding(dues, entries, today);
  const age = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 864e5);
  const overdue: Report = {
    key: "overdue", title: "Overdue bills", head: ["To", "For", "Due", "Days late", "Left"], money: [4],
    rows: rows.filter((d) => d.direction === "OUT" && d.overdue).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((d) => [d.counterparty ?? "", d.title, d.dueDate, age(d.dueDate), rs(d.left)]),
  };
  const open = rows.filter((d) => d.direction === "IN" && d.left > 0);
  const names = [...new Set(open.map((d) => d.counterparty ?? d.title))];
  const ageing: Report = {
    key: "ageing", title: "Client ageing", head: ["Client", "Not due", "1–30 days", "31–60", "60+", "Total"], money: [1, 2, 3, 4, 5],
    rows: names.map((n) => {
      const xs = open.filter((d) => (d.counterparty ?? d.title) === n);
      const b = (f: (a: number) => boolean) => rs(xs.filter((d) => f(age(d.dueDate))).reduce((s, d) => s + d.left, 0));
      return [n, b((a) => a <= 0), b((a) => a > 0 && a <= 30), b((a) => a > 30 && a <= 60), b((a) => a > 60), rs(xs.reduce((s, d) => s + d.left, 0))];
    }),
  };
  const until = new Date(Date.parse(today) + 30 * 864e5).toISOString().slice(0, 10);
  const plain = project({ accounts, entries, dues, today, until, withCollections: false });
  const hopeful = project({ accounts, entries, dues, today, until, withCollections: true });
  const forecast: Report = {
    key: "forecast", title: "30-day forecast", note: "Closing cash each week if nobody pays, and if promised collections arrive.",
    head: ["Day", "No new collections", "With expected collections"], money: [1, 2],
    rows: plain.series.filter((_, i) => i % 7 === 0 || i === plain.series.length - 1).map((p) => [p.day, rs(p.paise), rs(hopeful.series.find((h) => h.day === p.day)?.paise ?? 0)]),
  };
  return [cash, forecast, payroll, category, byDiv, margins, overdue, ageing].map((r) => ({ ...r, title: r.title }));
}

export { divisionLabel };
