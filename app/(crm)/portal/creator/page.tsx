import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Empty, Field, PageHead } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { creatorPortal } from "@/lib/crm/creator-portal";
import { ENGAGEMENTS, rightsEnd } from "@/lib/crm/creator-rules";
import { getPrisma } from "@/lib/db";
import { redirect } from "next/navigation";

import { answerInvite, submitCreatorBill, submitCreatorWork } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your bookings" };

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const show = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/**
 * The creator portal (Genesis, 21 Dec 2026): a creator, or someone they let
 * act for them, sees their own bookings — what's asked, by when, the usage
 * terms, their fee (if allowed) — hands in work and, if they bill directly,
 * sends a bill. Never the client price, Genesis's margin or other creators.
 */
export default async function CreatorPortal() {
  const { viewer, grants } = await creatorPortal();
  if (!viewer) redirect("/login?next=/portal/creator");
  if (!grants.length) {
    return (
      <div className="space-y-6">
        <PageHead kicker="Creators" title="Your bookings" />
        <Empty>No creator profile is linked to this sign-in yet. Ask your Genesis contact to add your verified email.</Empty>
      </div>
    );
  }
  const bookings = await getPrisma(null).creatorAssignment.findMany({
    where: { creatorId: { in: grants.map((g) => g.creatorId) }, booking: { in: ["INVITED", "NEGOTIATING", "CONFIRMED", "CANCELLED", "REPLACED"] } },
    orderBy: { createdAt: "desc" },
    /* Explicit select: client price, margin, internal notes and other creators never load. */
    select: { id: true, creatorId: true, engagement: true, booking: true, settlement: true, availability: true, feePaise: true, earnedPaise: true, payeeAccountId: true, rightsChannels: true, rightsTerritory: true, rightsStart: true, rightsMonths: true, exclusivity: true, terms: true, project: { select: { name: true } }, deliverables: { select: { id: true, title: true, dueDate: true, status: true, fileUrl: true, liveUrl: true, liveVerifiedAt: true, needsPost: true, needsLiveLink: true } }, allocations: { where: { bill: { status: { not: "REJECTED" } } }, select: { amountPaise: true } } },
  });
  const grant = new Map(grants.map((g) => [g.creatorId, g]));

  return (
    <div className="space-y-6">
      <PageHead kicker="Creators" title="Your bookings" sub={grants.length > 1 ? `Acting for ${grants.map((g) => g.creator.name).join(", ")}.` : `For ${grants[0]!.creator.name} (@${grants[0]!.creator.handle}).`} />
      {bookings.length === 0 && <Empty>Nothing booked yet.</Empty>}
      {bookings.map((b) => {
        const g = grant.get(b.creatorId)!;
        const end = rightsEnd(iso(b.rightsStart), b.rightsMonths);
        return (
          <Card key={b.id} title={`${b.project.name} · ${ENGAGEMENTS[b.engagement as keyof typeof ENGAGEMENTS]?.label ?? b.engagement}`} action={<Badge tone={b.booking === "CONFIRMED" ? "good" : b.booking === "CANCELLED" || b.booking === "REPLACED" ? "muted" : "info"}>{b.booking === "NEGOTIATING" ? "In discussion" : label(b.booking)}</Badge>}>
            <dl className="grid gap-x-6 gap-y-1 text-[0.875rem] sm:grid-cols-2">
              {g.canSeeRates && <div><dt className="inline text-ash">Your fee: </dt><dd className="inline text-bone">{b.feePaise === null ? "To be agreed" : money(b.booking === "CONFIRMED" ? b.feePaise : b.earnedPaise)}</dd></div>}
              {b.rightsChannels.length > 0 && <div><dt className="inline text-ash">Usage: </dt><dd className="inline text-bone">{b.rightsChannels.join(", ")}{b.rightsTerritory ? ` · ${b.rightsTerritory}` : ""}{end ? ` · ${show(iso(b.rightsStart))} to ${show(end)}` : b.rightsMonths ? ` · ${b.rightsMonths} months` : ""}</dd></div>}
              {b.exclusivity && <div><dt className="inline text-ash">Exclusivity: </dt><dd className="inline text-bone">{b.exclusivity}</dd></div>}
              {b.terms && <div className="sm:col-span-2"><dt className="inline text-ash">Brief: </dt><dd className="inline text-bone">{b.terms}</dd></div>}
            </dl>
            {(b.booking === "INVITED" || b.booking === "NEGOTIATING") && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[0.8125rem] text-ash">{b.availability === "AVAILABLE" ? "You said you're available." : b.availability === "UNAVAILABLE" ? "You said you're not available." : "Are you available?"}</span>
                <ActionForm action={answerInvite} submit="I'm available" inline><input type="hidden" name="id" value={b.id} /><input type="hidden" name="answer" value="yes" /></ActionForm>
                <ActionForm action={answerInvite} submit="Not available" inline><input type="hidden" name="id" value={b.id} /><input type="hidden" name="answer" value="no" /></ActionForm>
              </div>
            )}
            {b.booking === "CONFIRMED" && (
              <ul className="mt-3 space-y-2">
                {b.deliverables.map((d) => (
                  <li key={d.id} className="rounded-xl bg-[var(--hover-wash)] px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[0.875rem]">
                      <span className="text-bone">{d.title}{d.dueDate ? <span className="text-ash"> · due {show(iso(d.dueDate))}</span> : null}</span>
                      <Badge tone={d.status === "APPROVED" || d.status === "DONE" ? "good" : d.status === "CHANGES" ? "warn" : "muted"}>{d.status === "CHANGES" ? "Changes asked" : label(d.status)}</Badge>
                    </div>
                    {d.status !== "DONE" && d.status !== "APPROVED" && (
                      <ActionForm action={submitCreatorWork} submit="Hand in" className="mt-2">
                        <input type="hidden" name="id" value={d.id} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Field label="File link"><input name="fileUrl" type="url" defaultValue={d.fileUrl ?? ""} className="crm-input" placeholder="https://drive.google.com/…" /></Field>
                          {(d.needsPost || d.needsLiveLink) && <Field label="Live post link"><input name="liveUrl" type="url" defaultValue={d.liveUrl ?? ""} className="crm-input" /></Field>}
                        </div>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}

      {grants.filter((g) => g.canBill).map((g) => {
        const billable = bookings
          .filter((b) => b.creatorId === g.creatorId && !b.payeeAccountId && (b.booking === "CONFIRMED" ? (b.feePaise ?? 0) : b.earnedPaise) > 0)
          .map((b) => ({ ...b, left: (b.booking === "CONFIRMED" ? (b.feePaise ?? 0) : b.earnedPaise) - b.allocations.reduce((n, x) => n + x.amountPaise, 0) }))
          .filter((b) => b.left > 0);
        if (!billable.length) return null;
        return (
          <Card key={g.creatorId} title={`Send a bill · ${g.creator.name}`}>
            <ActionForm action={submitCreatorBill} submit="Send bill" reset>
              <input type="hidden" name="creatorId" value={g.creatorId} />
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Your bill number"><input name="number" required className="crm-input" /></Field>
                <Field label="Amount before tax (₹)"><input name="amount" required className="crm-input" /></Field>
                <Field label="Tax (₹)"><input name="tax" defaultValue="0" className="crm-input" /></Field>
                <Field label="Bill file link" className="sm:col-span-3"><input name="fileUrl" type="url" className="crm-input" /></Field>
              </div>
              <ul className="space-y-1">
                {billable.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-2 text-[0.875rem]">
                    <input type="checkbox" name="line" value={b.id} defaultChecked />
                    <span className="flex-1 text-bone">{b.project.name} <span className="text-ash">· {money(b.left)} to bill</span></span>
                    <input name={`amt.${b.id}`} defaultValue={b.left / 100} className="crm-input w-32" aria-label={`Amount for ${b.project.name}`} />
                  </li>
                ))}
              </ul>
            </ActionForm>
          </Card>
        );
      })}
    </div>
  );
}
