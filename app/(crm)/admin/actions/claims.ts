"use server";

import { revalidatePath } from "next/cache";

import { recordAuditLog } from "@/lib/audit";
import { toPaise } from "@/lib/crm/catalog";
import { CLAIM_CATEGORIES, ClaimError, claimStep, employeeFor, review } from "@/lib/crm/claims";
import { DIVISIONS } from "@/lib/crm/finance-calc";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";
import { type Claim, deleteClaim, getClaim, getEmployee, saveClaim } from "@/lib/crm/payroll-store";
import { can, requireStaff } from "@/lib/crm/session";

/** Expense claims: file, submit, review, comment. */

const done = () => revalidatePath("/admin/finance", "layout");
const isDay = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

async function who() {
  const viewer = await requireStaff();
  if (viewer.workspaceId) throw new ClaimError("Not available in an agency CRM.");
  return { viewer, finance: can(viewer, "finance") };
}

/** New claim or an edit of your own draft / sent-back one. "Submit" sends it for review. */
export async function saveClaimForm(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { viewer, finance } = await who();
    const id = text(form, "id", 60);
    const existing = id ? await getClaim(id) : null;
    if (id && !existing) return fail("That claim is gone.");
    if (existing && existing.byUserId !== viewer.id && !finance) return fail("That isn't your claim.");
    if (existing && !["draft", "changes"].includes(existing.status)) return fail("It's already been sent. Ask the reviewer to send it back if it needs a change.");
    /* Finance may file for anyone; everyone else for themselves. */
    const me = await employeeFor(viewer.email);
    const employeeId = finance ? (text(form, "employeeId", 60) ?? me?.id) : me?.id;
    const employee = employeeId ? await getEmployee(employeeId) : null;
    if (!employee) return fail(finance ? "Choose whose claim it is." : "You're not in People yet. Ask finance to add you with this email.");
    const what = text(form, "what", 140);
    const amount = toPaise(form.get("amount"));
    const date = text(form, "date", 10);
    const category = String(form.get("category") ?? "OTHER");
    if (!what) return fail("Say what it was for.");
    if (!amount || amount <= 0) return fail("Enter the amount.");
    if (!isDay(date)) return fail("Choose the date.");
    if (date > new Date().toISOString().slice(0, 10)) return fail("The date can't be in the future.");
    const paidBy = form.get("paidBy") === "company" ? "company" : "employee";
    const division = String(form.get("division") ?? "MEDIA");
    const submit = !form.getAll("intent").includes("draft");
    let claim: Claim = {
      ...(existing ?? { at: new Date().toISOString(), by: viewer.email ?? viewer.id, byUserId: viewer.id, log: [] }),
      id: existing?.id ?? "",
      employeeId: employee.id,
      what,
      amount,
      date,
      category: CLAIM_CATEGORIES.some(([k]) => k === category) ? category : "OTHER",
      paidBy,
      via: paidBy === "company" ? undefined : form.get("via") === "direct" ? "direct" : "payroll",
      division: DIVISIONS.some((d) => d.key === division) ? division : "MEDIA",
      client: text(form, "client", 120) ?? undefined,
      billable: form.get("billable") === "on",
      note: text(form, "note", 500) ?? undefined,
      status: submit ? "pending" : (existing?.status ?? "draft"),
    };
    claim = claimStep(claim, viewer, existing ? (submit ? (existing.status === "changes" ? "resubmitted" : "submitted") : "edited") : submit ? "submitted" : "created");
    const saved = await saveClaim({ ...claim, id: existing?.id });
    await recordAuditLog({ action: submit ? "claim.submitted" : "claim.saved", entity: "claim", entityId: saved.id, actorId: viewer.id, metadata: { amount } });
    done();
    return ok(submit ? "Sent for approval." : "Saved as a draft.");
  } catch (e) {
    return fail(e instanceof ClaimError ? e.message : "Couldn't save it.");
  }
}

export async function reviewClaim(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { viewer, finance } = await who();
    if (!finance) return fail("Only finance reviews claims.");
    const d = String(form.get("decision") ?? "");
    if (d !== "approve" && d !== "changes" && d !== "reject") return fail("Choose a decision.");
    const id = text(form, "id", 60);
    if (!id) return fail("Missing claim.");
    const c = await review(id, d, text(form, "reason", 500), viewer);
    await recordAuditLog({ action: `claim.${d}`, entity: "claim", entityId: id, actorId: viewer.id });
    done();
    return ok(d === "approve" ? (c.status === "posted" ? "Approved. It's in Payables, awaiting payment." : c.status === "paid" ? "Approved and booked as a company expense." : "Approved. It goes on their next salary slip.") : d === "changes" ? "Sent back for changes." : "Rejected.");
  } catch (e) {
    return fail(e instanceof ClaimError ? e.message : "Couldn't review it.");
  }
}

/** Approve several submitted claims at once (your own are skipped). */
export async function approveClaims(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, finance } = await who();
  if (!finance) return fail("Only finance reviews claims.");
  const ids = form.getAll("ids").map(String).slice(0, 100);
  if (!ids.length) return fail("Tick the claims to approve.");
  let n = 0;
  const skipped: string[] = [];
  for (const id of ids) {
    try {
      await review(id, "approve", null, viewer);
      await recordAuditLog({ action: "claim.approve", entity: "claim", entityId: id, actorId: viewer.id, metadata: { bulk: true } });
      n++;
    } catch (e) {
      skipped.push(e instanceof ClaimError ? e.message : "error");
    }
  }
  done();
  return n ? ok(`${n} approved${skipped.length ? `; ${skipped.length} skipped (${[...new Set(skipped)].join(" ")})` : ""}.`) : fail(skipped[0] ?? "Nothing approved.");
}

export async function commentOnClaim(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, finance } = await who();
  const c = await getClaim(text(form, "id", 60) ?? "");
  if (!c) return fail("That claim is gone.");
  if (!finance && c.byUserId !== viewer.id) return fail("That isn't your claim.");
  const body = text(form, "text", 1000);
  if (!body) return fail("Write a comment.");
  await saveClaim(claimStep(c, viewer, "comment", body));
  done();
  return ok("Comment added.");
}

export async function withdrawClaim(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer } = await who();
  const c = await getClaim(text(form, "id", 60) ?? "");
  if (!c) return fail("That claim is gone.");
  if (c.byUserId !== viewer.id) return fail("That isn't your claim.");
  if (!["draft", "changes", "pending"].includes(c.status)) return fail("It's been decided; it can't be withdrawn.");
  await deleteClaim(c.id);
  await recordAuditLog({ action: "claim.withdrawn", entity: "claim", entityId: c.id, actorId: viewer.id });
  done();
  return ok("Withdrawn.");
}
