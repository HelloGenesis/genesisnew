import "server-only";

import { getPrisma } from "@/lib/db";

import { receiptsFolderId, uploadSmall } from "./drive";

/**
 * RECEIPTS: the bill for an expense or a reimbursement claim, kept in the
 * company Drive (Genesis CRM / Receipts / <month>). Each file is noted here so
 * /api/crm/receipts/<id> serves only receipts, and only to finance.
 */

export type Receipt = { id: string; name: string; mimeType: string };
export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];
export const RECEIPT_MAX = 8 * 1024 * 1024;

const key = (id: string) => `receipt:${id}`;
const expenseKey = (expenseId: string) => `expense-receipts:${expenseId}`;

export async function storeReceipt(file: File, month: string): Promise<Receipt> {
  const mimeType = file.type || "application/octet-stream";
  const name = (file.name || "receipt").slice(0, 120);
  const id = await uploadSmall({ name, mimeType, bytes: Buffer.from(await file.arrayBuffer()), parentId: await receiptsFolderId(month) });
  const receipt = { id, name, mimeType };
  await getPrisma().appSetting.create({ data: { key: key(id), value: JSON.stringify(receipt) } });
  return receipt;
}

export async function findReceipt(id: string): Promise<Receipt | null> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: key(id) } });
  return row ? (JSON.parse(row.value) as Receipt) : null;
}

export async function expenseReceipts(expenseId: string): Promise<Receipt[]> {
  const row = await getPrisma().appSetting.findUnique({ where: { key: expenseKey(expenseId) } });
  return row ? (JSON.parse(row.value) as Receipt[]) : [];
}

/** Which of these expenses have a receipt. */
export async function expensesWithReceipts(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await getPrisma().appSetting.findMany({ where: { key: { in: ids.map(expenseKey) } }, select: { key: true } });
  return new Set(rows.map((r) => r.key.slice("expense-receipts:".length)));
}

export async function addExpenseReceipt(expenseId: string, receipt: Receipt) {
  const list = [...(await expenseReceipts(expenseId)), receipt].slice(-10);
  const value = JSON.stringify(list);
  await getPrisma().appSetting.upsert({ where: { key: expenseKey(expenseId) }, create: { key: expenseKey(expenseId), value }, update: { value } });
}

export async function removeExpenseReceipt(expenseId: string, id: string) {
  const list = (await expenseReceipts(expenseId)).filter((r) => r.id !== id);
  const prisma = getPrisma();
  if (list.length) await prisma.appSetting.update({ where: { key: expenseKey(expenseId) }, data: { value: JSON.stringify(list) } });
  else await prisma.appSetting.deleteMany({ where: { key: expenseKey(expenseId) } });
}

export const receiptUrl = (id: string) => `/api/crm/receipts/${encodeURIComponent(id)}`;
