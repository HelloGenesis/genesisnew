"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAuditLog } from "@/lib/audit";
import { type ActionState, fail, ok } from "@/lib/crm/form-state";
import { checkImport } from "@/lib/crm/payroll-import";
import { discardImportDraft, importDraft, runImport, saveImportDraft } from "@/lib/crm/payroll-import-store";
import { requireStaff } from "@/lib/crm/session";

/** Bringing past salaries in from a file: upload → preview → import. Finance and owners, Genesis's own books. */

const PAGE = "/admin/expenses/salaries/import";
const MAX_BYTES = 2 * 1024 * 1024;

async function staff() {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  return viewer;
}

export async function uploadPayrollImport(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose the import file (.json).");
  if (file.size > MAX_BYTES) return fail("That file is over 2 MB; an import file is far smaller.");
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    return fail("That isn't a JSON file.");
  }
  const check = checkImport(raw);
  if (!check.file.people.length && !check.file.slips.length && !check.file.expenses.length) return fail(check.problems[0] ?? "The file is empty.");
  await saveImportDraft({ raw, fileName: file.name.slice(0, 120), at: new Date().toISOString(), by: viewer.id });
  revalidatePath(PAGE);
  return ok(check.problems.length ? `Uploaded, with ${check.problems.length} problem(s) to fix.` : "Uploaded. Check the preview, then import.");
}

export async function confirmPayrollImport(): Promise<ActionState> {
  const viewer = await staff();
  const draft = await importDraft();
  if (!draft) return fail("Nothing waiting to import.");
  const check = checkImport(draft.raw);
  if (check.problems.length) return fail("The file has problems; fix them and upload it again.");
  const result = await runImport(check, viewer.id, draft.fileName);
  await recordAuditLog({
    action: "payroll.imported",
    entity: "payroll",
    entityId: draft.fileName,
    actorId: viewer.id,
    metadata: { people: result.people, slips: result.slips.added, expenses: result.expenses.added, months: result.monthsMarkedPaid },
  });
  revalidatePath("/admin/expenses", "layout");
  return ok(
    `Imported: ${result.people.added} people added (${result.people.matched} already here), ${result.slips.added} slips, ${result.expenses.added} expenses.` +
      (result.slips.skipped.length || result.expenses.skipped ? ` Skipped ${result.slips.skipped.length} slip(s) and ${result.expenses.skipped} expense(s) already in.` : ""),
  );
}

export async function discardPayrollImport(): Promise<ActionState> {
  await staff();
  await discardImportDraft();
  revalidatePath(PAGE);
  return ok("Discarded.");
}
