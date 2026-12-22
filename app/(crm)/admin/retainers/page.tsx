import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Empty, Field, PageHead, Select, Stats } from "@/components/crm/ui";
import { changeRetainer, saveRetainer } from "@/app/(crm)/admin/actions/retainers";
import { money } from "@/lib/crm/catalog";
import { type RetainerFacts, mrr, renewalsDue, stateOn, termEnd } from "@/lib/crm/retainers";
import { istDay } from "@/lib/crm/schedule";
import { accountScope } from "@/lib/crm/scope";
import { requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Retainers" };

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const show = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
const TONE = { ACTIVE: "good", PAUSED: "warn", UPCOMING: "info", EXPIRED: "bad", ENDED: "muted" } as const;

/**
 * Retainers and MRR (Genesis, 21 Dec 2026). MRR counts only retainers running
 * today; one-off projects never count. Renewals due in 30 days are listed so
 * someone has the conversation. Nothing here invoices anyone.
 */
export default async function RetainersPage() {
  const viewer = await requireStaff("finance");
  const today = istDay(new Date());
  const [rows, accounts] = await Promise.all([
    getPrisma(null).retainer.findMany({ where: { account: accountScope(viewer) }, include: { account: { select: { name: true } } }, orderBy: { startDate: "desc" } }),
    getPrisma().account.findMany({ where: { kind: { in: ["BRAND", "AGENCY"] }, ...accountScope(viewer) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const facts = rows.map((r) => ({ ...r, f: { monthlyPaise: r.monthlyPaise, startDate: iso(r.startDate)!, endDate: iso(r.endDate), autoRenew: r.autoRenew, termMonths: r.termMonths, pausedFrom: iso(r.pausedFrom), pausedUntil: iso(r.pausedUntil), endedAt: iso(r.endedAt) } satisfies RetainerFacts }));
  const now = mrr(facts.map((x) => x.f), today);
  const due = renewalsDue(facts.map((x) => ({ ...x.f, id: x.id })), today);
  const paused = facts.filter((x) => stateOn(x.f, today) === "PAUSED");

  return (
    <div className="space-y-6">
      <PageHead kicker="Money" title="Retainers" sub="Monthly fees for ongoing work. MRR counts only retainers running today — one-off projects never count." />
      <Stats
        items={[
          { label: "MRR today", value: money(now), hint: `${facts.filter((x) => stateOn(x.f, today) === "ACTIVE").length} active` },
          { label: "A year at this rate", value: money(now * 12) },
          { label: "Renewals in 30 days", value: String(due.length), tone: due.length ? "warn" : undefined },
          { label: "Paused", value: String(paused.length), hint: paused.length ? money(paused.reduce((n, x) => n + x.monthlyPaise, 0)) + " a month on hold" : undefined },
        ]}
      />

      <Card title="Retainers">
        {facts.length === 0 ? (
          <Empty>No retainers yet.</Empty>
        ) : (
          <ul className="space-y-2">
            {facts.map((x) => {
              const st = stateOn(x.f, today);
              const end = termEnd(x.f, today);
              return (
                <li key={x.id}>
                  <details className="rounded-xl bg-[var(--hover-wash)] px-3 py-2">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="text-bone">{x.name} <span className="text-[0.8125rem] text-ash">· {x.account.name} · from {show(x.f.startDate)}{end ? ` · term to ${show(end)}${x.autoRenew ? " (renews)" : ""}` : " · open-ended"}</span></span>
                      <span className="flex items-center gap-2 text-[0.875rem]">{money(x.monthlyPaise)}/mo <Badge tone={TONE[st]}>{st.charAt(0) + st.slice(1).toLowerCase()}</Badge></span>
                    </summary>
                    {x.scope && <p className="mt-2 text-[0.8125rem] text-ash">{x.scope}</p>}
                    {st === "PAUSED" && <p className="mt-2 text-[0.8125rem] text-ash">Paused from {show(x.f.pausedFrom)}{x.f.pausedUntil ? ` until ${show(x.f.pausedUntil)}` : ""}.</p>}
                    {x.endReason && <p className="mt-2 text-[0.8125rem] text-ash">Ended: {x.endReason}</p>}
                    {st !== "ENDED" && (
                      <ActionForm action={changeRetainer} submit="Apply" className="mt-3" confirm="Apply this change to the retainer?">
                        <input type="hidden" name="id" value={x.id} />
                        <div className="grid gap-2 sm:grid-cols-4">
                          <Field label="What"><Select name="what" options={[["pause", "Pause"], ["resume", "Resume"], ["renew", "Renew a term"], ["end", "End it"]]} placeholder="Choose" /></Field>
                          <Field label="From" hint="Today if blank"><input name="on" type="date" className="crm-input" /></Field>
                          <Field label="Pause until" hint="Optional"><input name="until" type="date" className="crm-input" /></Field>
                          <Field label="Months / reason"><span className="flex gap-2"><input name="months" type="number" min={1} className="crm-input w-20" placeholder={String(x.termMonths ?? 12)} /><input name="reason" className="crm-input" placeholder="Why it ends" /></span></Field>
                        </div>
                      </ActionForm>
                    )}
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Add a retainer">
        <ActionForm action={saveRetainer} submit="Add retainer" reset>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Client"><Select name="accountId" required options={accounts.map((a) => [a.id, a.name] as const)} placeholder="Choose" /></Field>
            <Field label="Name"><input name="name" required className="crm-input" placeholder="Social media retainer" /></Field>
            <Field label="Monthly fee (₹, before GST)"><input name="monthly" required className="crm-input" /></Field>
            <Field label="Starts"><input name="start" type="date" required className="crm-input" defaultValue={today} /></Field>
            <Field label="First term ends" hint="Blank = open-ended"><input name="end" type="date" className="crm-input" /></Field>
            <Field label="Term (months)"><input name="term" type="number" min={1} className="crm-input" placeholder="6" /></Field>
          </div>
          <Field label="Scope"><textarea name="scope" rows={2} className="crm-input" placeholder="12 posts, 4 reels and community management a month" /></Field>
          <label className="flex items-center gap-2 text-[0.8125rem] text-ash"><input type="checkbox" name="autoRenew" /> Renews automatically each term unless ended</label>
        </ActionForm>
      </Card>
    </div>
  );
}
