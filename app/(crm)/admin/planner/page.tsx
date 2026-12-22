import Link from "next/link";

import { ActionForm } from "@/components/crm/action-form";
import { Drawer } from "@/components/crm/drawer";
import { Field, PageHead, Select } from "@/components/crm/ui";
import { DIVISIONS, DIVISION_LABEL } from "@/lib/crm/catalog";
import { staffOptions } from "@/lib/crm/options";
import { projectScope } from "@/lib/crm/scope";
import { can, requireStaff } from "@/lib/crm/session";
import { asBooking, plannerData } from "@/lib/crm/team-store";
import { addWeeks, thisWeek, weekLoad, weekOf } from "@/lib/crm/workload";
import { getPrisma } from "@/lib/db";

import { removeBooking, saveCapacity } from "../actions/team";
import { BookForm } from "./book-form";

export const metadata = { title: "Team planner" };

const WEEKS = 6;
const short = (w: string) => new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(`${w}T00:00:00Z`));
const h = (n: number) => `${Math.round(n * 10) / 10}h`;

/**
 * TEAM PLANNER (Genesis, 21 Dec 2026, after Productive's resource planner):
 * people by week — booked against available hours (capacity less leave),
 * tentative work apart, overloads in red with the hours over. Click a week to
 * see and change its bookings. Pay and cost rates never show here.
 */
export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ from?: string; u?: string; w?: string; division?: string; skill?: string }> }) {
  const viewer = await requireStaff("delivery");
  const sp = await searchParams;
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? weekOf(sp.from) : thisWeek();
  const weeks = Array.from({ length: WEEKS }, (_, i) => addWeeks(from, i));
  const people = await staffOptions();
  const { cap, bookings } = await plannerData(people.map(([id]) => id), from, WEEKS);
  const shown = people.filter(([id]) => {
    const c = cap.get(id);
    if (c && !c.active) return false;
    if (sp.division && c?.division !== sp.division) return false;
    if (sp.skill && !c?.skills.some((s) => s.toLowerCase() === sp.skill!.toLowerCase())) return false;
    return true;
  });
  const projects = (await getPrisma().project.findMany({ where: { ...projectScope(viewer), status: "ACTIVE" }, select: { id: true, number: true, name: true }, orderBy: { number: "desc" }, take: 300 })).map((p) => [p.id, `#${p.number} ${p.name}`] as [string, string]);
  const visible = new Set(projects.map(([id]) => id));
  const skills = [...new Set([...cap.values()].flatMap((c) => c.skills))].sort();
  const cell = (u: string, w: string) => bookings.filter((b) => b.userId === u && b.week === w);
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ from, division: sp.division, skill: sp.skill, ...o }).filter(([, v]) => v) as [string, string][]);
    return `/admin/planner?${p}`;
  };
  const open = sp.u && sp.w ? { u: sp.u, w: weekOf(sp.w), name: people.find(([id]) => id === sp.u)?.[1] ?? "Person" } : null;
  const admin = can(viewer, "staff") || viewer.roles.includes("ADMIN");

  return (
    <div className="space-y-6">
      <PageHead kicker="Delivery" title="Team planner" sub="Booked hours against what each person has free, week by week. Leave and holidays come off their hours first.">
        <Drawer label="Book someone" title="Book someone" tone="primary">
          <BookForm people={people} projects={projects} week={from} />
        </Drawer>
      </PageHead>

      <form action="/admin/planner" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="from" value={from} />
        <select name="division" defaultValue={sp.division ?? ""} className="crm-input w-48" aria-label="Division">
          <option value="">All divisions</option>
          {DIVISIONS.map((d) => <option key={d} value={d}>{DIVISION_LABEL[d]}</option>)}
        </select>
        <select name="skill" defaultValue={sp.skill ?? ""} className="crm-input w-48" aria-label="Skill">
          <option value="">Any skill</option>
          {skills.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button className="crm-btn crm-btn-sm crm-btn-secondary">Filter</button>
        <span className="ml-auto flex gap-2">
          <Link href={q({ from: addWeeks(from, -WEEKS) })} className="crm-btn crm-btn-sm crm-btn-secondary" aria-label="Earlier weeks">← Earlier</Link>
          <Link href={q({ from: thisWeek() })} className="crm-btn crm-btn-sm crm-btn-secondary">This week</Link>
          <Link href={q({ from: addWeeks(from, WEEKS) })} className="crm-btn crm-btn-sm crm-btn-secondary" aria-label="Later weeks">Later →</Link>
        </span>
      </form>

      <div className="crm-card overflow-x-auto">
        <table className="crm-table w-full min-w-[52rem] text-[0.8125rem]">
          <caption className="sr-only">Booked hours by person and week</caption>
          <thead>
            <tr>
              <th scope="col">Person</th>
              {weeks.map((w) => <th key={w} scope="col" className="text-center">Week of {short(w)}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map(([id, name]) => {
              const c = cap.get(id);
              return (
                <tr key={id}>
                  <th scope="row" className="whitespace-nowrap text-left font-medium text-bone">
                    {name}
                    <span className="block text-[0.6875rem] font-normal text-faint">{c?.weeklyHours ?? 40}h a week{c?.skills.length ? ` · ${c.skills.slice(0, 3).join(", ")}` : ""}</span>
                  </th>
                  {weeks.map((w) => {
                    const l = weekLoad(c?.weeklyHours ?? 40, cell(id, w).map(asBooking));
                    const pct = l.utilisation === null ? null : Math.round(l.utilisation * 100);
                    const tone = l.over > 0 ? "bg-[#e5484d]/15 text-[#e5484d]" : pct !== null && pct >= 85 ? "bg-[#d97706]/15 text-[#d97706]" : l.booked ? "bg-[var(--hover-wash)] text-bone" : "text-faint";
                    return (
                      <td key={w} className="p-1 text-center">
                        <Link href={q({ u: id, w })} className={`block rounded-lg px-2 py-2 tabular-nums hover:ring-1 hover:ring-[var(--glass-border)] ${tone}`} aria-label={`${name}, week of ${short(w)}: ${h(l.booked)} booked of ${h(l.available)}${l.over ? `, ${h(l.over)} over` : ""}`}>
                          <span className="font-semibold">{h(l.booked)}</span> / {h(l.available)}
                          <span className="block text-[0.6875rem]">
                            {l.over > 0 ? `${h(l.over)} over` : l.available === 0 ? "away" : pct === null ? "—" : `${pct}%`}
                            {l.tentative ? ` · +${h(l.tentative)} pencilled` : ""}
                            {l.away && l.available > 0 ? ` · ${h(l.away)} off` : ""}
                          </span>
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={WEEKS + 1} className="py-8 text-center text-ash">Nobody matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[0.75rem] text-faint">Red: booked past their free hours. Amber: 85% or more. Pencilled (tentative) hours don&apos;t count until confirmed.</p>

      {open && (
        <Drawer label={<span className="sr-only">Open this week</span>} tone="ghost" title={`${open.name} · week of ${short(open.w)}`} open size="md">
          <div className="space-y-6">
            <ul className="divide-y divide-[var(--glass-border)] text-[0.875rem]">
              {cell(open.u, open.w).map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="text-bone">{b.kind === "WORK" ? (b.project && visible.has(b.project.id) ? <Link href={`/admin/projects/${b.project.id}`} className="crm-link">#{b.project.number} {b.project.name}</Link> : "Another project") : b.kind === "LEAVE" ? "Leave" : "Holiday"}</span>
                    <span className="block text-[0.75rem] text-ash">{h(b.tenths / 10)}{b.role ? ` · ${b.role}` : ""}{b.tentative ? " · tentative" : ""}{b.project?.dueDate ? ` · project due ${short(b.project.dueDate.toISOString().slice(0, 10))}` : ""}{b.note ? ` · ${b.note}` : ""}</span>
                  </span>
                  {(!b.project || visible.has(b.project.id)) && (
                    <form action={removeBooking}><input type="hidden" name="id" value={b.id} /><button className="text-[0.8125rem] text-ash hover:text-bone">Remove</button></form>
                  )}
                </li>
              ))}
              {!cell(open.u, open.w).length && <li className="py-2 text-ash">Nothing booked this week.</li>}
            </ul>
            <div>
              <h3 className="mb-2 text-[0.875rem] font-semibold text-bone">Add to this week</h3>
              <BookForm people={people} projects={projects} userId={open.u} week={open.w} />
            </div>
            {admin && (
              <ActionForm action={saveCapacity} submit="Save hours" tone="secondary">
                <h3 className="text-[0.875rem] font-semibold text-bone">Working hours and skills</h3>
                <input type="hidden" name="userId" value={open.u} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Hours a week"><input name="weeklyHours" type="number" min={0} max={80} defaultValue={cap.get(open.u)?.weeklyHours ?? 40} className="crm-input" /></Field>
                  <Field label="Division"><Select name="division" defaultValue={cap.get(open.u)?.division ?? undefined} placeholder="—" options={DIVISIONS.map((d) => [d, DIVISION_LABEL[d]] as const)} /></Field>
                </div>
                <Field label="Skills" hint="Comma-separated."><input name="skills" defaultValue={cap.get(open.u)?.skills.join(", ") ?? ""} className="crm-input" /></Field>
              </ActionForm>
            )}
          </div>
        </Drawer>
      )}
    </div>
  );
}
