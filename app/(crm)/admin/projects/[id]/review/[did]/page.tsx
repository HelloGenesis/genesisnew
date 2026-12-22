import Link from "next/link";
import { notFound } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Badge, Card, Field, PageHead, Select, Status } from "@/components/crm/ui";
import { DELIVERABLE_STATUS, dateTime, projectRef } from "@/lib/crm/catalog";
import { staffOptions } from "@/lib/crm/options";
import { roundSummary, roundsUsed } from "@/lib/crm/review-rounds";
import { projectScope } from "@/lib/crm/scope";
import { requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

import { addDeliverableComment, commentsToTasks, toggleCommentResolved } from "../../../../actions/delivery";
import { NowButton, Player, Seek } from "./player";

export const metadata = { title: "Review" };

/**
 * REVIEW A VERSION (Genesis, 21 Dec 2026, after Frame.io and Workamajig):
 * the version on screen, side by side with another if asked; comments at a
 * time or range, internal or for the client, resolved and reopened; the
 * client's decision with who and when; and the round turned into tasks.
 */
export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string; did: string }>; searchParams: Promise<{ vs?: string; show?: string }> }) {
  const viewer = await requireStaff("delivery");
  const { id, did } = await params;
  const sp = await searchParams;
  const prisma = getPrisma();
  const d = await prisma.deliverable.findFirst({ where: { id: did, projectId: id, project: projectScope(viewer) }, include: { project: true, comments: { orderBy: [{ atSeconds: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] } } });
  if (!d) notFound();
  const versions = await prisma.deliverable.findMany({ where: { projectId: id, title: d.title }, orderBy: { version: "desc" } });
  const other = sp.vs ? versions.find((v) => v.id === sp.vs && v.id !== d.id) : undefined;
  const reviewer = d.reviewedById ? await prisma.user.findUnique({ where: { id: d.reviewedById }, select: { name: true, email: true } }) : null;
  const show = sp.show === "client" || sp.show === "internal" || sp.show === "resolved" ? sp.show : "open";
  const top = d.comments.filter((c) => !c.parentId);
  const list = top.filter((c) => (show === "resolved" ? c.resolvedAt : !c.resolvedAt) && (show === "client" ? !c.internal : show === "internal" ? c.internal : true));
  const replies = (pid: string) => d.comments.filter((c) => c.parentId === pid);
  const staff = await staffOptions();
  const base = `/admin/projects/${id}/review/${d.id}`;
  const tab = (k: string, label: string, n: number) => (
    <Link key={k} href={`${base}?show=${k}${other ? `&vs=${other.id}` : ""}`} aria-current={show === k ? "page" : undefined} className={`crm-btn crm-btn-sm ${show === k ? "crm-btn-primary" : "crm-btn-secondary"}`}>{label} · {n}</Link>
  );

  return (
    <div className="space-y-6">
      <PageHead kicker={`${projectRef(d.project.number)} · ${d.project.name}`} title={`${d.title} · v${d.version}`} sub={roundSummary(d.project.includedRounds, roundsUsed(versions, d.title))}>
        <Status value={DELIVERABLE_STATUS[d.status]} />
        <Link href={`/admin/projects/${id}#deliverables`} className="crm-btn crm-btn-sm crm-btn-secondary">Back to project</Link>
      </PageHead>

      <nav aria-label="Versions" className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
        <span className="text-ash">Version</span>
        {versions.map((v) => (
          <Link key={v.id} href={`/admin/projects/${id}/review/${v.id}`} aria-current={v.id === d.id ? "page" : undefined} className={`crm-btn crm-btn-sm ${v.id === d.id ? "crm-btn-primary" : "crm-btn-secondary"}`}>v{v.version}</Link>
        ))}
        {versions.length > 1 && (
          <span className="ml-2 flex flex-wrap items-center gap-2">
            <span className="text-ash">Compare with</span>
            {versions.filter((v) => v.id !== d.id).map((v) => (
              <Link key={v.id} href={`${base}?vs=${v.id}`} aria-current={other?.id === v.id ? "page" : undefined} className={`crm-btn crm-btn-sm ${other?.id === v.id ? "crm-btn-primary" : "crm-btn-secondary"}`}>v{v.version}</Link>
            ))}
            {other && <Link href={base} className="text-ash hover:text-bone">Stop comparing</Link>}
          </span>
        )}
      </nav>

      <div className={`grid gap-4 ${other ? "lg:grid-cols-2" : ""}`}>
        <Player url={d.url} id={d.id} label={`v${d.version} · this version`} />
        {other && <Player url={other.url} id={other.id} label={`v${other.version} · ${DELIVERABLE_STATUS[other.status].label}`} />}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card title="Comments on this version" action={<span className="flex flex-wrap gap-2">{tab("open", "Open", top.filter((c) => !c.resolvedAt).length)}{tab("client", "For the client", top.filter((c) => !c.resolvedAt && !c.internal).length)}{tab("internal", "Internal", top.filter((c) => !c.resolvedAt && c.internal).length)}{tab("resolved", "Resolved", top.filter((c) => c.resolvedAt).length)}</span>}>
          <ul className="divide-y divide-[var(--glass-border)]">
            {list.map((c) => (
              <li key={c.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
                  {c.atSeconds !== null && <Seek player={d.id} at={c.atSeconds} until={c.untilSeconds} />}
                  <span className="font-medium text-bone">{c.authorName}</span>
                  <Badge tone={c.internal ? "muted" : "info"}>{c.internal ? "Internal" : c.authorKind === "client" ? "Client" : "Shared with client"}</Badge>
                  <span className="text-faint">{dateTime(c.createdAt)}</span>
                  <form action={toggleCommentResolved} className="ml-auto"><input type="hidden" name="id" value={c.id} /><button className="text-ash hover:text-bone">{c.resolvedAt ? "Reopen" : "Resolve"}</button></form>
                </div>
                <p className={`mt-1 whitespace-pre-wrap text-[0.875rem] ${c.resolvedAt ? "text-faint line-through" : "text-bone"}`}>{c.body}</p>
                {replies(c.id).map((r) => (
                  <p key={r.id} className="ml-6 mt-2 border-l border-[var(--glass-border)] pl-3 text-[0.8125rem] text-ash"><span className="text-bone">{r.authorName}</span>{r.internal ? " (internal)" : ""}: {r.body}</p>
                ))}
                {!c.resolvedAt && (
                  <details className="ml-6 mt-2">
                    <summary className="cursor-pointer text-[0.75rem] text-ash">Reply</summary>
                    <ActionForm action={addDeliverableComment} submit="Reply" reset inline>
                      <input type="hidden" name="deliverableId" value={d.id} />
                      <input type="hidden" name="parentId" value={c.id} />
                      {c.internal && <input type="hidden" name="internal" value="on" />}
                      <input name="body" required maxLength={4000} className="crm-input" aria-label="Reply" />
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
            {!list.length && <li className="py-6 text-center text-ash">{show === "resolved" ? "Nothing resolved yet." : "No open comments."}</li>}
          </ul>

          <ActionForm action={addDeliverableComment} submit="Add comment" reset className="mt-4 border-t border-[var(--glass-border)] pt-4">
            <input type="hidden" name="deliverableId" value={d.id} />
            <Field label="Comment"><textarea name="body" required maxLength={4000} className="crm-input !min-h-20" /></Field>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="At"><span className="flex gap-2"><input id="c-at" name="at" placeholder="0:45" className="crm-input w-24" /><NowButton player={d.id} field="c-at" /></span></Field>
              <Field label="Until (optional)"><span className="flex gap-2"><input id="c-until" name="until" placeholder="0:52" className="crm-input w-24" /><NowButton player={d.id} field="c-until" /></span></Field>
              <label className="flex items-center gap-2 pb-2 text-[0.875rem] text-ash"><input type="checkbox" name="internal" defaultChecked /> Internal only (the client never sees it)</label>
            </div>
          </ActionForm>
        </Card>

        <div className="space-y-6">
          <Card title="Decision">
            {d.reviewedAt ? (
              <p className="text-[0.875rem] text-bone">
                {d.status === "APPROVED" ? "Approved" : "Changes asked for"} by {reviewer ? reviewer.name ?? reviewer.email : `${d.project.name} client (from the email)`} on {dateTime(d.reviewedAt)}, for v{d.version} exactly.
              </p>
            ) : (
              <p className="text-[0.875rem] text-ash">{d.status === "IN_REVIEW" ? "With the client. A newer version would need its own decision." : "No client decision on this version yet."}</p>
            )}
            {d.feedback && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-[#ef4444]/10 px-3 py-2 text-[0.875rem] text-bone">Client: {d.feedback}</p>}
            {d.roundUsed && <p className="mt-2 text-[0.75rem] text-ash">Counted as one review round{d.overLimit ? ", past the rounds included" : ""}.</p>}
          </Card>
          <Card title="Turn this round into tasks">
            <p className="text-[0.8125rem] text-ash">Each open comment becomes one task for the editor, once. Comments don&apos;t use up rounds; the client&apos;s decision does.</p>
            <ActionForm action={commentsToTasks} submit="Make tasks" tone="secondary" className="mt-3">
              <input type="hidden" name="deliverableId" value={d.id} />
              <Field label="For"><Select name="ownerId" defaultValue={d.project.managerId ?? undefined} options={staff} placeholder="The producer" /></Field>
            </ActionForm>
          </Card>
        </div>
      </div>
    </div>
  );
}
