"use server";

import { revalidatePath } from "next/cache";

import { recordAuditLog } from "@/lib/audit";
import { toPaise } from "@/lib/crm/catalog";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";
import { addMonths } from "@/lib/crm/retainers";
import { istDay } from "@/lib/crm/schedule";
import { accountScope } from "@/lib/crm/scope";
import { requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

/** Retainers (Genesis, 21 Dec 2026). Records only: nothing here invoices or charges anyone. */

const done = () => revalidatePath("/admin", "layout");
const asDay = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);

async function mine(id: string | null) {
  const viewer = await requireStaff("finance");
  const r = id ? await getPrisma(null).retainer.findFirst({ where: { id, account: accountScope(viewer) } }) : null;
  return { viewer, r };
}

export async function saveRetainer(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("finance");
  const id = text(form, "id", 40);
  const accountId = text(form, "accountId", 40);
  const name = text(form, "name", 160);
  const monthly = toPaise(form.get("monthly"));
  const start = asDay(text(form, "start", 10));
  const end = asDay(text(form, "end", 10));
  const term = Number(form.get("term"));
  const autoRenew = form.get("autoRenew") === "on";
  if (!accountId || !(await getPrisma().account.findFirst({ where: { id: accountId, ...accountScope(viewer) }, select: { id: true } }))) return fail("Choose the client.");
  if (!name || !monthly || !start) return fail("Add a name, the monthly fee and the start date.");
  if (end && end < start) return fail("The term can't end before it starts.");
  if (autoRenew && !(end && term > 0)) return fail("Auto-renew needs the first term's end date and the term length in months.");
  const data = { accountId, name, scope: text(form, "scope", 2000), monthlyPaise: monthly, startDate: start, endDate: end, autoRenew, termMonths: term > 0 ? Math.trunc(term) : null };
  if (id) {
    const { r } = await mine(id);
    if (!r) return fail("That retainer isn't yours.");
    await getPrisma(null).retainer.update({ where: { id }, data });
  } else {
    await getPrisma(null).retainer.create({ data: { ...data, ownerId: viewer.id, createdById: viewer.id } });
  }
  await recordAuditLog({ action: id ? "retainer.updated" : "retainer.created", entity: "retainer", entityId: id ?? accountId, actorId: viewer.id, metadata: { monthly, autoRenew } });
  done();
  return ok(id ? "Saved." : "Retainer added. Raise its invoices as usual; nothing is billed automatically.");
}

/** Pause from a day (optionally until a day), resume, renew one more term, or end. */
export async function changeRetainer(_: ActionState, form: FormData): Promise<ActionState> {
  const { viewer, r } = await mine(text(form, "id", 40));
  if (!r) return fail("That retainer isn't yours.");
  const what = String(form.get("what") ?? "");
  const today = istDay(new Date());
  const on = asDay(text(form, "on", 10)) ?? asDay(today)!;
  let data: Record<string, unknown>;
  let note: string;
  if (what === "pause") {
    const until = asDay(text(form, "until", 10));
    if (until && until <= on) return fail("Resume after the pause starts.");
    data = { pausedFrom: on, pausedUntil: until };
    note = "Paused.";
  } else if (what === "resume") {
    /* Only while it's paused: resuming a running retainer would stretch its old pause. */
    const until = r.pausedUntil?.toISOString().slice(0, 10) ?? null;
    if (!r.pausedFrom || (until && until <= today)) return fail("It isn't paused.");
    if (on < r.pausedFrom) return fail("It can't resume before the pause starts.");
    data = { pausedUntil: on };
    note = "Resumed.";
  } else if (what === "renew") {
    if (!r.endDate) return fail("It has no end date to renew.");
    const months = Number(form.get("months")) > 0 ? Math.trunc(Number(form.get("months"))) : (r.termMonths ?? 12);
    data = { endDate: asDay(addMonths(r.endDate.toISOString().slice(0, 10), months)), endedAt: null };
    note = `Renewed for ${months} months.`;
  } else if (what === "end") {
    const reason = text(form, "reason", 300);
    if (!reason) return fail("Say why it's ending.");
    data = { endedAt: on, endReason: reason, autoRenew: false };
    note = "Ended.";
  } else return fail("Choose what to do.");
  await getPrisma(null).retainer.update({ where: { id: r.id }, data });
  await recordAuditLog({ action: `retainer.${what}`, entity: "retainer", entityId: r.id, actorId: viewer.id });
  done();
  return ok(note);
}
