import "server-only";

import { after } from "next/server";

import { createHash } from "node:crypto";

import { getPrisma } from "@/lib/db";

import { activeWorkspace } from "./request-workspace";

import { archiveKey } from "./archive-key";
import { invoiceFolderId, quotesFolderId, uploadReplacing } from "./drive";
import { appUrl } from "./notify";
import { renderPdf } from "./pdf";
import { docRef } from "./quote-templates";

/**
 * EVERY QUOTE AND INVOICE, FILED IN GOOGLE DRIVE (Genesis, 22 Oct 2026). The
 * PDF the client sees is printed on the server and kept in the client's
 * folder (lib/crm/drive): when a quote is sent, accepted or paid, and when an
 * invoice is sent, signed or paid — each time replacing the last copy. A Drive
 * that isn't connected, or a slow print, never gets in the way of the action
 * that triggered it: it runs after the response, and a failure is only logged.
 */

/** The address the headless browser prints: the client's own page, with the archiver's pass. */
function printUrl(kind: "quote" | "invoice", token: string) {
  const base =
    process.env.NODE_ENV === "development" && !process.env.APP_BASE_URL
      ? "http://localhost:3005"
      : process.env.VERCEL_URL && process.env.VERCEL_ENV !== "production"
        ? `https://${process.env.VERCEL_URL}`
        : appUrl("/");
  const url = new URL(`/${kind}/${token}`, base);
  url.searchParams.set("archive", archiveKey(token));
  if (kind === "invoice") url.searchParams.set("preview", "1");
  return url.toString();
}

/*
 * EVERY VERSION OF AN INVOICE, KEPT (Genesis, 9 Dec 2026: "record all the files here, whatever changes are
 * made … revisions, PI and then tax invoice, then signed copies of both … these files are confidential").
 * Each time the invoice changes (saved, sent, paid) a new PDF is filed beside the old ones, never replacing
 * them, and listed on the invoice as a version, proforma or tax. Nothing changed since the last version,
 * nothing new is filed. Every version and signed copy is also in Assets → Files, for admins only.
 */
export type InvoiceEvent = "saved" | "sent" | "paid" | "signed" | "filed";
const EVENT_LABEL: Record<InvoiceEvent, string> = { saved: "Edited", sent: "Sent", paid: "Paid", signed: "Signed", filed: "Filed" };
export const invoiceKindLabel = (kind: string) => (kind === "PROFORMA" ? "Proforma invoice" : "Tax invoice");

export async function archiveInvoice(id: string, event: InvoiceEvent = "filed") {
  const prisma = getPrisma();
  const inv = await prisma.invoice.findUnique({ where: { id }, include: { lines: { orderBy: { position: "asc" } } } });
  if (!inv) return null;
  /* What the PDF shows; the status and timestamps don't change the document. */
  const { status: _s, sentAt: _a, paidAt: _p, updatedAt: _u, createdAt: _c, signedAt: _g, signedById: _b, razorpayLinkId: _r, paymentUrl: _y, ...shown } = inv;
  const hash = createHash("sha256").update(JSON.stringify({ ...shown, lines: inv.lines.map(({ id: _i, invoiceId: _v, ...l }) => l) })).digest("hex").slice(0, 32);
  const last = await prisma.invoiceFile.findFirst({ where: { invoiceId: id, kind: "VERSION" }, orderBy: { createdAt: "desc" }, select: { caption: true } });
  if (last?.caption?.endsWith(`#${hash}`)) return invoiceFolderId(inv.id, inv.number);
  const versions = await prisma.invoiceFile.count({ where: { invoiceId: id, kind: "VERSION" } });
  const bytes = await renderPdf(printUrl("invoice", inv.token));
  const parentId = await invoiceFolderId(inv.id, inv.number);
  const name = `${inv.kind === "PROFORMA" ? "PI" : "Tax invoice"} ${inv.number} - v${versions + 1} - ${inv.billToName}.pdf`;
  const driveId = await uploadReplacing(`invoice:${inv.id}`, { name, bytes, parentId }, { keepOld: true });
  const row = await prisma.invoiceFile.create({
    data: { invoiceId: id, kind: "VERSION", driveId, name, mimeType: "application/pdf", size: bytes.length, position: versions, caption: `${invoiceKindLabel(inv.kind)} · ${EVENT_LABEL[event]} #${hash}` },
  });
  await fileInAssets({ invoiceFileId: row.id, driveId, name, size: bytes.length, accountId: inv.accountId, note: `Invoice ${inv.number} · ${invoiceKindLabel(inv.kind)} v${versions + 1}` });
  return parentId;
}

/** An invoice's version or signed copy in Assets → Files: admins only, opened through the CRM, never a Drive share. */
export async function fileInAssets(f: { invoiceFileId: string; driveId: string; name: string; size: number; mimeType?: string; accountId: string | null; note: string; uploadedById?: string | null }) {
  await getPrisma()
    .driveFile.create({
      data: { driveId: f.driveId, name: f.name, mimeType: f.mimeType ?? "application/pdf", sizeBytes: BigInt(f.size), webViewLink: `/api/crm/invoices/file/${f.invoiceFileId}`, folder: "invoices", audience: "ADMINS", accountId: f.accountId, uploadedById: f.uploadedById ?? null, uploadedAs: "staff", note: f.note },
    })
    .catch((error) => console.error("[archive] not added to Assets", (error as Error).message));
}

export async function archiveQuote(id: string) {
  const q = await getPrisma().quote.findUnique({ where: { id }, select: { id: true, token: true, number: true, baseNumber: true, revision: true, title: true, company: true, contactName: true, accountId: true, account: { select: { name: true } } } });
  if (!q) return null;
  const bytes = await renderPdf(printUrl("quote", q.token));
  const parentId = await quotesFolderId({ accountId: q.account ? q.accountId : null, name: q.account?.name ?? (q.company || q.contactName || "No client") });
  await uploadReplacing(`quote:${q.id}`, { name: `${docRef(q)} - ${q.title}.pdf`, bytes, parentId });
  return parentId;
}

/** Files it after the response; never throws into the caller. */
export function archiveLater(kind: "quote" | "invoice", id: string, event: InvoiceEvent = "filed") {
  /* Genesis's Drive is Genesis's: an agency CRM's documents aren't filed in it. */
  const ws = activeWorkspace();
  after(async () => {
    if (typeof (await ws) === "string") return;
    try {
      await (kind === "quote" ? archiveQuote(id) : archiveInvoice(id, event));
    } catch (error) {
      console.error(`[archive] ${kind} ${id} not filed in Drive:`, (error as Error).message);
    }
  });
}
