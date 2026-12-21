"use server";

import { revalidatePath } from "next/cache";

import { recordAuditLog } from "@/lib/audit";
import { toPaise, todayIst } from "@/lib/crm/catalog";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";
import { type GstEntry, HEADS, type Heads, type ReturnLine, isPeriod } from "@/lib/crm/gst-book";
import { syncGstSheet } from "@/lib/crm/gst-sheet";
import { GST_START, gstEntries, saveGstEntry } from "@/lib/crm/gst-summary";
import { requireStaff } from "@/lib/crm/session";

/**
 * The CA's figures for a month, entered on the month's GST page. Each part
 * (output, input credit, the return) is saved only when one of its boxes is
 * filled; a part left blank keeps coming from the CRM. Finance and owners.
 */

const RETURN_FIELDS = ["otherThanRcm", "rcm", "interest", "lateFee", "cashUsed"] as const;

const anyFilled = (form: FormData, names: string[]) => names.some((n) => String(form.get(n) ?? "").trim() !== "");

function readHeads(form: FormData, prefix: string): Heads | "bad" {
  const out = {} as Heads;
  for (const h of HEADS) {
    const raw = String(form.get(`${prefix}.${h}`) ?? "").trim();
    const v = raw === "" ? 0 : toPaise(raw);
    if (v === null) return "bad";
    out[h] = v;
  }
  return out;
}

export async function saveGstMonth(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) return fail("This is Genesis's own GST.");
  const period = text(form, "period");
  if (!isPeriod(period) || period < GST_START || period > todayIst().slice(0, 7)) return fail("Choose a month up to this one.");

  const entry: GstEntry = { note: text(form, "note", 500) ?? undefined, by: viewer.email ?? viewer.id, at: new Date().toISOString() };

  if (anyFilled(form, ["taxable", ...HEADS.map((h) => `output.${h}`)])) {
    const taxable = String(form.get("taxable") ?? "").trim() === "" ? 0 : toPaise(form.get("taxable"));
    const output = readHeads(form, "output");
    if (taxable === null || output === "bad") return fail("Check the output figures: numbers only, in rupees.");
    entry.taxable = taxable;
    entry.output = output;
  }
  if (anyFilled(form, HEADS.map((h) => `input.${h}`))) {
    const input = readHeads(form, "input");
    if (input === "bad") return fail("Check the input credit figures: numbers only, in rupees.");
    entry.input = input;
  }
  if (anyFilled(form, HEADS.flatMap((h) => RETURN_FIELDS.map((f) => `ret.${h}.${f}`)))) {
    const ret = {} as Record<(typeof HEADS)[number], ReturnLine>;
    for (const h of HEADS) {
      const l = {} as ReturnLine;
      for (const f of RETURN_FIELDS) {
        const raw = String(form.get(`ret.${h}.${f}`) ?? "").trim();
        const v = raw === "" ? 0 : toPaise(raw);
        if (v === null) return fail("Check the return figures: numbers only, in rupees.");
        l[f] = v;
      }
      ret[h] = l;
    }
    entry.ret = ret;
  }
  if (!entry.output && !entry.input && !entry.ret) return fail("Fill in at least one figure, or use “Back to CRM figures”.");

  await saveGstEntry(period, entry);
  await recordAuditLog({ action: "gst.month_saved", entity: "gst_month", entityId: period, actorId: viewer.id, metadata: { output: Boolean(entry.output), input: Boolean(entry.input), ret: Boolean(entry.ret) } });
  revalidatePath("/admin/expenses/gst", "layout");
  return ok("Saved. The Google Sheet follows within a minute.");
}

/** Drops what was entered for the month: it goes back to the CA's original file (March to June 2026) or to the CRM. */
export async function clearGstMonth(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) return fail("This is Genesis's own GST.");
  const period = text(form, "period");
  if (!isPeriod(period)) return fail("Choose a month.");
  if (!(await gstEntries())[period]) return ok("Nothing entered for this month.");
  await saveGstEntry(period, null);
  await recordAuditLog({ action: "gst.month_cleared", entity: "gst_month", entityId: period, actorId: viewer.id });
  revalidatePath("/admin/expenses/gst", "layout");
  return ok("Back to the original figures.");
}

/** Writes the Google Sheet now instead of within the minute. */
export async function syncGstNow(): Promise<ActionState> {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) return fail("This is Genesis's own GST.");
  try {
    const r = await syncGstSheet({ force: true });
    if ("skipped" in r) return fail(`Not written: ${r.skipped}.`);
    revalidatePath("/admin/expenses/gst", "layout");
    return ok("Google Sheet updated.");
  } catch (error) {
    return fail(`Couldn't write the sheet: ${String((error as Error).message).slice(0, 200)}`);
  }
}
