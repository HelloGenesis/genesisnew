import { NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { todayIst } from "@/lib/crm/catalog";
import { getClaim, saveClaim } from "@/lib/crm/payroll-store";
import { RECEIPT_MAX, RECEIPT_TYPES, addExpenseReceipt, storeReceipt } from "@/lib/crm/receipts";
import { can, getViewer, staffAccess } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Uploads a receipt (photo or PDF, up to 8 MB) for an expense (`expenseId`)
 * or a reimbursement claim (`claimId`), then goes back to `back`. A plain
 * form post, so it works without any script. Finance and owners.
 */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (staffAccess(viewer) !== "granted" || !can(viewer, "finance") || viewer!.workspaceId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const form = await request.formData();
  const file = form.get("file");
  const back = String(form.get("back") ?? "/admin/expenses");
  const go = (note: string) => NextResponse.redirect(new URL(`${back.startsWith("/admin/") ? back : "/admin/expenses"}${back.includes("?") ? "&" : "?"}note=${encodeURIComponent(note)}`, request.url), 303);
  if (!(file instanceof File) || file.size === 0) return go("Choose a photo or PDF of the receipt.");
  if (file.size > RECEIPT_MAX) return go("That file is over 8 MB.");
  if (!RECEIPT_TYPES.includes(file.type)) return go("Receipts can be a photo (JPG, PNG, HEIC) or a PDF.");
  const expenseId = String(form.get("expenseId") ?? "");
  const claimId = String(form.get("claimId") ?? "");
  try {
    if (expenseId) {
      const expense = await getPrisma().expense.findUnique({ where: { id: expenseId }, select: { id: true, date: true } });
      if (!expense) return go("That expense is gone.");
      await addExpenseReceipt(expense.id, await storeReceipt(file, expense.date.toISOString().slice(0, 7)));
    } else if (claimId) {
      const claim = await getClaim(claimId);
      if (!claim) return go("That claim is gone.");
      await saveClaim({ ...claim, receipt: await storeReceipt(file, claim.date.slice(0, 7) || todayIst().slice(0, 7)) });
    } else return go("Nothing to attach it to.");
  } catch (error) {
    return go(`Couldn't keep the receipt: ${String((error as Error).message).slice(0, 120)}`);
  }
  await recordAuditLog({ action: "expense.receipt_added", entity: expenseId ? "expense" : "payroll", entityId: expenseId || claimId, actorId: viewer!.id });
  return go("Receipt attached.");
}
