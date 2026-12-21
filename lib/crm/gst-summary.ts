import "server-only";

import { getPrisma } from "@/lib/db";

import { todayIst } from "./catalog";
import { type CrmMonth, type GstEntry, type GstMonthRow, GST_HISTORY, combineMonth, isPeriod, monthsBetween, zeroHeads } from "./gst-book";

/**
 * Loads Genesis's GST book (lib/crm/gst-book) from the CRM. The CA's figures
 * for a month live in the settings table as `gst-month:2026-07`, so no
 * migration is needed; they override GST_HISTORY and the CRM part by part.
 * Only Genesis's own invoices count, never an agency CRM's.
 */

const KEY = "gst-month:";
export const GST_START = "2017-07";

export async function gstEntries(): Promise<Record<string, GstEntry>> {
  const rows = await getPrisma().appSetting.findMany({ where: { key: { startsWith: KEY } } });
  const out: Record<string, GstEntry> = {};
  for (const r of rows) {
    try {
      const period = r.key.slice(KEY.length);
      if (isPeriod(period)) out[period] = JSON.parse(r.value) as GstEntry;
    } catch {
      /* A bad row is skipped rather than breaking the page. */
    }
  }
  return out;
}

export async function saveGstEntry(period: string, entry: GstEntry | null) {
  const key = `${KEY}${period}`;
  const prisma = getPrisma();
  if (!entry) {
    await prisma.appSetting.deleteMany({ where: { key } });
    return;
  }
  const value = JSON.stringify(entry);
  await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Every month with anything in it, from the first (the CA's March 2026, or an earlier invoice) to this one. */
export async function allGstPeriods(entries?: Record<string, GstEntry>): Promise<string[]> {
  const today = todayIst().slice(0, 7);
  const first = await getPrisma().invoice.findFirst({ where: { workspaceId: null, status: { in: ["SENT", "PAID"] } }, orderBy: { issueDate: "asc" }, select: { issueDate: true } });
  const starts = [...Object.keys(GST_HISTORY), ...Object.keys(entries ?? (await gstEntries())), first?.issueDate.toISOString().slice(0, 7)].filter((p): p is string => isPeriod(p) && p <= today);
  const from = starts.sort()[0] ?? today;
  return monthsBetween(from, today);
}

/** What the CRM says for each month: issued invoices (drafts and cancelled left out) and the GST on recorded expenses. */
async function crmMonths(periods: string[]): Promise<Record<string, CrmMonth>> {
  const out: Record<string, CrmMonth> = Object.fromEntries(periods.map((p) => [p, { taxable: 0, output: zeroHeads(), input: zeroHeads(), invoices: 0 }]));
  if (!periods.length) return out;
  const from = new Date(`${periods[0]}-01T00:00:00Z`);
  const [ly, lm] = periods.at(-1)!.split("-").map(Number) as [number, number];
  const to = new Date(Date.UTC(ly, lm, 1));
  const prisma = getPrisma();
  const [invoices, expenses] = await Promise.all([
    prisma.invoice.findMany({
      where: { workspaceId: null, status: { in: ["SENT", "PAID"] }, issueDate: { gte: from, lt: to } },
      select: { issueDate: true, subtotalPaise: true, discountPaise: true, cgstPaise: true, sgstPaise: true, igstPaise: true },
    }),
    prisma.expense.findMany({ where: { date: { gte: from, lt: to }, gstPaise: { gt: 0 } }, select: { date: true, gstPaise: true } }),
  ]);
  for (const i of invoices) {
    const m = out[i.issueDate.toISOString().slice(0, 7)];
    if (!m) continue;
    m.invoices += 1;
    m.taxable += i.subtotalPaise - i.discountPaise;
    m.output.cgst += i.cgstPaise;
    m.output.sgst += i.sgstPaise;
    m.output.igst += i.igstPaise;
  }
  /* An expense records its GST as one figure: taken as CGST + SGST in halves (a bill from within Maharashtra), the usual case. */
  for (const e of expenses) {
    const m = out[e.date.toISOString().slice(0, 7)];
    if (!m) continue;
    const half = Math.floor(e.gstPaise / 2);
    m.input.cgst += half;
    m.input.sgst += e.gstPaise - half;
  }
  return out;
}

export async function gstRows(periods: string[], entries?: Record<string, GstEntry>): Promise<GstMonthRow[]> {
  const [stored, crm] = await Promise.all([entries ? Promise.resolve(entries) : gstEntries(), crmMonths(periods)]);
  const today = todayIst();
  return periods.map((p) => combineMonth(p, crm[p]!, stored[p], today));
}

export type GstSelection = { periods: string[]; label: string; query: string; all: boolean };

/**
 * Which months to show or export, from the page's or link's search params:
 * `all=1`, `month=2026-03`, or `from=2026-03&to=2026-06`. Nothing chosen is all months.
 */
export async function gstSelection(params: Record<string, string | string[] | undefined>): Promise<GstSelection & { every: string[] }> {
  const one = (k: string) => (Array.isArray(params[k]) ? params[k]![0] : params[k]) as string | undefined;
  const every = await allGstPeriods();
  /* GST began in July 2017; nothing after this month. */
  const now = todayIst().slice(0, 7);
  const ok = (p: string | undefined): p is string => isPeriod(p) && p >= GST_START && p <= now;
  const month = one("month");
  if (ok(month)) return { periods: [month], label: "one", query: `month=${month}`, all: false, every };
  const from = one("from");
  const to = one("to");
  if (ok(from) && ok(to)) {
    const [a, b] = from <= to ? [from, to] : [to, from];
    return { periods: monthsBetween(a, b), label: a === b ? "one" : "range", query: `from=${a}&to=${b}`, all: false, every };
  }
  return { periods: every, label: "all", query: "all=1", all: true, every };
}
