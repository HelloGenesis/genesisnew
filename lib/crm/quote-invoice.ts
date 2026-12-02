import "server-only";

import { getPrisma } from "@/lib/db";
import type { InvoiceStatus, QuoteStatus } from "@/lib/generated/prisma/enums";
import { QUOTE_STATUS } from "./catalog";
import { invoiceScope } from "./scope";
import type { Viewer } from "./session";

/*
 * A QUOTE READS ITS INVOICE (Genesis, 2 Dec 2026: "some invoices are sent but some quotes still show as
 * draft … name the ones as invoice sent which are sent", and the totals didn't tally). A quote's status
 * is what its invoice says once there is one: Invoice sent, Paid. An invoice made from "New invoice"
 * rather than from the quote has no link, so it is matched to the quote for the same client whose
 * amount is the invoice's amount before GST, made no later than the invoice; each invoice to one quote.
 */
export type QuoteInvoice = { id: string; number: string; status: InvoiceStatus; linked: boolean };

type Q = { id: string; accountId: string | null; company: string | null; totalPaise: number; createdAt: Date; account?: { name: string } | null };

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const DAY = 864e5;
/* The furthest along wins when a quote has more than one. */
const RANK: Record<InvoiceStatus, number> = { CANCELLED: 0, DRAFT: 1, SENT: 2, PAID: 3 };

export async function invoicesForQuotes(viewer: Viewer, quotes: Q[]): Promise<Map<string, QuoteInvoice>> {
  const out = new Map<string, QuoteInvoice>();
  if (!quotes.length) return out;
  const since = new Date(Math.min(...quotes.map((q) => q.createdAt.getTime())) - DAY);
  const invoices = await getPrisma().invoice.findMany({
    where: { ...invoiceScope(viewer), status: { not: "CANCELLED" }, OR: [{ quoteId: { in: quotes.map((q) => q.id) } }, { quoteId: null, issueDate: { gte: since } }] },
    orderBy: [{ issueDate: "asc" }, { seq: "asc" }],
    select: { id: true, number: true, status: true, quoteId: true, accountId: true, billToName: true, subtotalPaise: true, issueDate: true },
  });
  const put = (quoteId: string, i: (typeof invoices)[number], linked: boolean) => {
    const was = out.get(quoteId);
    if (!was || RANK[i.status] > RANK[was.status]) out.set(quoteId, { id: i.id, number: i.number, status: i.status, linked });
  };
  for (const i of invoices) if (i.quoteId) put(i.quoteId, i, true);
  /* Oldest quote first, so a repeat order at the same price lands on the later quote. */
  const open = [...quotes].filter((q) => !out.has(q.id)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const i of invoices) {
    if (i.quoteId) continue;
    const q = open.find(
      (x) =>
        x.totalPaise > 0 &&
        x.totalPaise === i.subtotalPaise &&
        x.createdAt.getTime() <= i.issueDate.getTime() + DAY &&
        ((x.accountId && x.accountId === i.accountId) || [norm(x.account?.name), norm(x.company)].some((n) => n && n === norm(i.billToName))),
    );
    if (!q) continue;
    put(q.id, i, false);
    open.splice(open.indexOf(q), 1);
  }
  return out;
}

/** What the quote list shows: the quote's own status until its invoice goes out. */
export function quoteDisplay(status: QuoteStatus, inv?: QuoteInvoice): { label: string; tone: "good" | "warn" | "bad" | "info" | "muted"; key: string } {
  if (inv?.status === "PAID") return { label: "Paid", tone: "good", key: "PAID" };
  if (inv?.status === "SENT") return { label: "Invoice sent", tone: "info", key: "INVOICE_SENT" };
  if (inv?.status === "DRAFT" && ["DRAFT", "SENT", "VIEWED", "ACCEPTED"].includes(status)) return { label: "Invoice drafted", tone: "warn", key: "INVOICE_DRAFT" };
  return { ...QUOTE_STATUS[status], key: status };
}

/*
 * Sending or being paid moves the quote it bills along too, so the quote's own record agrees: sent means
 * the client said yes (Accepted), paid means Paid. A declined or expired quote is left as it is.
 */
export async function syncQuoteFromInvoice(invoiceId: string) {
  const prisma = getPrisma();
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { quoteId: true, status: true } });
  if (!inv?.quoteId) return;
  if (inv.status === "PAID") await prisma.quote.updateMany({ where: { id: inv.quoteId, status: { notIn: ["PAID"] } }, data: { status: "PAID" } });
  else if (inv.status === "SENT") await prisma.quote.updateMany({ where: { id: inv.quoteId, status: { in: ["DRAFT", "SENT", "VIEWED"] } }, data: { status: "ACCEPTED" } });
}
