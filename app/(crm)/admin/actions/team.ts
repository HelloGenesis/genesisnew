"use server";

import { revalidatePath } from "next/cache";

import { recordAuditLog } from "@/lib/audit";
import { type ActionState, fail, ok, text } from "@/lib/crm/form-state";
import { projectScope } from "@/lib/crm/scope";
import { can, requireStaff } from "@/lib/crm/session";
import { overloadPreview } from "@/lib/crm/team-store";
import { addWeeks, toTenths, weekOf } from "@/lib/crm/workload";
import { getPrisma } from "@/lib/db";

/** Team bookings and capacity (Genesis, 21 Dec 2026). Producers book people; only admins change working hours. */

const done = () => revalidatePath("/admin", "layout");
const KINDS = ["WORK", "LEAVE", "HOLIDAY"] as const;

/**
 * "Assign team": hours a week for a person, on a project (or away), for one
 * or more weeks. Warns before anyone goes over their hours; tick "book
 * anyway" to go ahead. A quick repeat of the same booking isn't saved twice.
 */
export async function bookTeam(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff("delivery");
  const userId = text(form, "userId", 40);
  const projectId = text(form, "projectId", 40);
  const kind = (KINDS as readonly string[]).includes(String(form.get("kind"))) ? (String(form.get("kind")) as (typeof KINDS)[number]) : "WORK";
  const hours = Number(String(form.get("hours") ?? "").replace(",", "."));
  const count = Math.max(1, Math.min(26, Math.trunc(Number(form.get("weeks")) || 1)));
  const from = text(form, "from", 10);
  const tentative = form.get("tentative") === "on";
  if (!userId) return fail("Choose a person.");
  if (!(hours > 0 && hours <= 80)) return fail("Hours a week: more than 0, up to 80.");
  if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return fail("Pick the first week.");
  if (kind === "WORK" && !projectId) return fail("Choose the project, or book leave.");
  const prisma = getPrisma();
  if (projectId && !(await prisma.project.findFirst({ where: { id: projectId, ...projectScope(viewer) }, select: { id: true } }))) return fail("That project isn't yours to staff.");
  const person = await prisma.user.findFirst({ where: { id: userId, OR: [{ staffRoles: { some: {} } }, ...(viewer.workspaceId ? [{ workspaceId: viewer.workspaceId }] : [])] }, select: { id: true, name: true, email: true } });
  if (!person) return fail("That person isn't on the team.");

  const start = weekOf(from);
  const weeks = Array.from({ length: count }, (_, i) => addWeeks(start, i));
  const over = kind === "WORK" ? await overloadPreview(userId, weeks, { hours, kind, tentative }) : [];
  if (over.length && form.get("anyway") !== "on") {
    const first = over[0];
    const wk = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${first.week}T00:00:00Z`));
    return fail(`${person.name ?? person.email} would have ${first.load.booked + hours}h booked of ${first.load.available}h free in the week of ${wk} — ${first.over}h over${over.length > 1 ? ` (and over in ${over.length - 1} more week${over.length > 2 ? "s" : ""})` : ""}. Tick "book anyway" or change the hours.`);
  }
  const recent = new Date(Date.now() - 15_000);
  const made = await getPrisma(null).$transaction(async (tx) => {
    let n = 0;
    for (const w of weeks) {
      const data = { userId, projectId: projectId ?? null, kind, role: text(form, "role", 80), weekStart: new Date(`${w}T00:00:00Z`), tenths: toTenths(hours), tentative, note: text(form, "note", 300) };
      const dup = await tx.teamBooking.findFirst({ where: { userId, projectId: data.projectId, kind, weekStart: data.weekStart, tenths: data.tenths, createdAt: { gte: recent } }, select: { id: true } });
      if (dup) continue;
      await tx.teamBooking.create({ data: { ...data, createdById: viewer.id } });
      n++;
    }
    return n;
  });
  if (projectId && made) await prisma.activity.create({ data: { projectId, kind: "SYSTEM", actorId: viewer.id, body: `${person.name ?? person.email} booked ${hours}h a week for ${count} week${count > 1 ? "s" : ""} from ${start}${tentative ? " (tentative)" : ""}${over.length ? ` — over their hours in ${over.length} week${over.length > 1 ? "s" : ""}, booked anyway` : ""}.` } });
  await recordAuditLog({ action: "team.booked", entity: "user", entityId: userId, actorId: viewer.id, metadata: { projectId, kind, hours, weeks: count, from: start, tentative, over: over.length } });
  done();
  return ok(over.length ? `Booked, ${over.length} week${over.length > 1 ? "s" : ""} over capacity.` : made ? "Booked." : "Already booked.");
}

export async function removeBooking(form: FormData) {
  const viewer = await requireStaff("delivery");
  const id = text(form, "id", 40);
  if (!id) return;
  const b = await getPrisma(null).teamBooking.findUnique({ where: { id } });
  if (!b) return;
  if (b.projectId && !(await getPrisma().project.findFirst({ where: { id: b.projectId, ...projectScope(viewer) }, select: { id: true } }))) return;
  await getPrisma(null).teamBooking.delete({ where: { id } });
  await recordAuditLog({ action: "team.unbooked", entity: "user", entityId: b.userId, actorId: viewer.id, metadata: { projectId: b.projectId, week: b.weekStart.toISOString().slice(0, 10) } });
  done();
}

/** Working hours, skills and division for the planner — admins only; never pay. */
export async function saveCapacity(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireStaff();
  if (!can(viewer, "staff") && !viewer.roles.includes("ADMIN")) return fail("Only admins change working hours.");
  const userId = text(form, "userId", 40);
  const weeklyHours = Math.trunc(Number(form.get("weeklyHours")));
  if (!userId) return fail("Choose a person.");
  if (!(weeklyHours >= 0 && weeklyHours <= 80)) return fail("Hours a week: 0 to 80.");
  const skills = String(form.get("skills") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
  const division = text(form, "division", 40);
  const active = form.get("active") !== "off";
  await getPrisma(null).teamCapacity.upsert({ where: { userId }, create: { userId, weeklyHours, skills, division, active }, update: { weeklyHours, skills, division, active } });
  await recordAuditLog({ action: "team.capacity", entity: "user", entityId: userId, actorId: viewer.id, metadata: { weeklyHours, skills, division, active } });
  done();
  return ok("Saved.");
}
