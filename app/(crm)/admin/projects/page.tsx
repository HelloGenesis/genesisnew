import Link from "next/link";

import { ProjectTimeline } from "@/components/crm/project-timeline";
import { Badge, Card, Empty, PageHead, Select, StageBar, Status } from "@/components/crm/ui";
import { deadlineCounts } from "@/lib/crm/schedule";
import { getPrisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { Division, ProjectStatus } from "@/lib/generated/prisma/enums";
import { DIVISION_LABEL, DIVISIONS, PROJECT_STATUS, date, money, projectRef, todayIst } from "@/lib/crm/catalog";
import { quoteRef } from "@/lib/crm/quote-templates";
import { staffOptions } from "@/lib/crm/options";
import { projectScope, isSuperAdmin, quoteScope } from "@/lib/crm/scope";
import { requireStaff } from "@/lib/crm/session";

import { advanceStage } from "../actions/delivery";
import { stagesOf } from "@/lib/crm/stages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Project timeline" };

/**
 * EVERY PIECE OF WORK, BY DIVISION. Each card is a project at its stage —
 * the AI approval workflow, the Studios shoot pipeline, the Brand & Design
 * concept rounds, an Influence campaign's creators — with what's delivered,
 * what's waiting on the client and what they asked to change.
 */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ division?: string; status?: string; manager?: string; filter?: string; q?: string }> }) {
  const viewer = await requireStaff();
  const params = await searchParams;
  const prisma = getPrisma();
  const division = DIVISIONS.includes(params.division as Division) ? (params.division as Division) : undefined;
  const status = (params.status && params.status in PROJECT_STATUS ? params.status : params.status === "all" ? undefined : "ACTIVE") as ProjectStatus | undefined;
  const where: Prisma.ProjectWhereInput = {
    ...projectScope(viewer),
    ...(division ? { division } : {}),
    ...(status ? { status } : {}),
    ...(params.manager ? { managerId: params.manager } : {}),
    ...(params.filter === "review" ? { deliverables: { some: { status: "IN_REVIEW" } } } : {}),
    ...(params.filter === "changes" ? { deliverables: { some: { status: "CHANGES_REQUESTED" } } } : {}),
    /* Late, due soon and undated are separate (Genesis, 21 Dec 2026): an undated job is never "on time". */
    ...(params.filter === "undated" ? { status: "ACTIVE", dueDate: null } : {}),
    ...(params.filter === "late" ? { status: "ACTIVE", dueDate: { lt: new Date(`${todayIst()}T00:00:00Z`) } } : {}),
    ...(params.filter === "soon" ? { status: "ACTIVE", dueDate: { gte: new Date(`${todayIst()}T00:00:00Z`), lte: new Date(Date.parse(`${todayIst()}T00:00:00Z`) + 3 * 864e5) } } : {}),
    ...(params.q ? { OR: [{ name: { contains: params.q, mode: "insensitive" } }, { account: { name: { contains: params.q, mode: "insensitive" } } }] } : {}),
  };
  const [projects, staff] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 300,
      include: {
        account: true,
        manager: true,
        deliverables: { select: { status: true } },
        _count: { select: { requests: { where: { status: { in: ["OPEN", "IN_PROGRESS"] } } } } },
      },
    }),
    staffOptions(),
  ]);
  /* PROPOSALS OUT, ABOVE THE WORK (Genesis, 12 Oct 2026: "projects me aana chahiye at proposal sent"): each sent quote waiting on the client, until it's accepted and becomes a project. */
  const proposals = await prisma.quote.findMany({
    where: { ...quoteScope(viewer), status: { in: ["SENT", "VIEWED"] }, projects: { none: {} } },
    orderBy: { sentAt: "desc" },
    take: 30,
    include: { lead: { select: { id: true, name: true } } },
  });
  const today = todayIst();
  const counts = deadlineCounts(await prisma.project.findMany({ where: { ...projectScope(viewer), status: "ACTIVE", ...(division ? { division } : {}) }, select: { status: true, dueDate: true } }), today);

  return (
    <>
      <PageHead kicker="Delivery" title="Track project timeline" sub={`${projects.length} shown`} exportKind={isSuperAdmin(viewer) ? "projects" : undefined} />
      <form action="/admin/projects" className="flex flex-wrap items-end gap-2">
        <input name="q" defaultValue={params.q} placeholder="Search project or client" className="crm-input max-w-xs" />
        <Select name="division" placeholder="All divisions" defaultValue={params.division} options={DIVISIONS.map((d) => [d, DIVISION_LABEL[d]] as const)} className="max-w-[12rem]" />
        <Select name="status" defaultValue={params.status ?? "ACTIVE"} required options={[...Object.entries(PROJECT_STATUS).map(([k, v]) => [k, v.label] as const), ["all", "Any status"] as const]} className="max-w-[12rem]" />
        <Select name="manager" placeholder="Any producer" defaultValue={params.manager} options={staff} className="max-w-[12rem]" />
        <Select name="filter" placeholder="All work" defaultValue={params.filter} options={[["review", "Waiting on client"], ["changes", "Changes requested"], ["late", "Late"], ["soon", "Due in 3 days"], ["undated", "No due date"]]} className="max-w-[12rem]" />
        <button className="crm-btn crm-btn-secondary crm-btn-sm">Filter</button>
      </form>
      <nav aria-label="Deadlines" className="flex flex-wrap gap-2 text-[0.8125rem]">
        {([["late", "Late", counts.late, "bad"], ["soon", "Due in 3 days", counts.soon, "warn"], ["undated", "Missing dates", counts.undated, "warn"]] as const).map(([k, l, n, tone]) => (
          <Link key={k} href={`/admin/projects?filter=${k}${division ? `&division=${division}` : ""}`} aria-current={params.filter === k ? "page" : undefined} className={`crm-btn crm-btn-sm ${params.filter === k ? "crm-btn-primary" : "crm-btn-secondary"}`}>
            {l} · <span className={n ? (tone === "bad" ? "text-[#e5484d]" : "text-[#d97706]") : ""}>{n}</span>
          </Link>
        ))}
        <Link href="/admin/checks?c=due-before-start" className="crm-btn crm-btn-sm crm-btn-secondary">Date conflicts</Link>
      </nav>

      {proposals.length > 0 && (
        <section>
          <h2 className="mb-2 text-[0.875rem] font-medium text-bone">Proposal sent · waiting on the client ({proposals.length})</h2>
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {proposals.map((q) => (
              <Link key={q.id} href={`/admin/quotes/${q.id}`} className="crm-card block min-w-0 p-4">
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-bone">{q.title}</span>
                    <span className="block truncate text-[0.8125rem] text-ash">{q.company ?? q.contactName} · {quoteRef(q.number)}</span>
                  </span>
                  <Badge tone={q.status === "VIEWED" ? "info" : "warn"}>{q.status === "VIEWED" ? "Opened" : "Sent"}</Badge>
                </span>
                <span className="mt-2 block text-[0.8125rem] text-faint">{money(q.totalPaise)} · sent {date(q.sentAt)}{q.lead ? ` · lead ${q.lead.name}` : ""}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* THE TIMELINE, in the main box (Genesis, 27 Oct 2026). */}
      {projects.length > 0 && (
        <Card title="Timeline">
          <ProjectTimeline
            today={new Date(`${today}T00:00:00+05:30`)}
            projects={projects.slice(0, 60).map((p) => ({ id: p.id, number: p.number, name: p.name, client: p.account.name, start: p.startDate ?? p.createdAt, due: p.dueDate, stages: stagesOf(p), stage: p.stage, active: p.status === "ACTIVE" }))}
          />
        </Card>
      )}

      {projects.length === 0 ? (
        <Empty>No projects match. Paid orders open projects automatically; open one by hand from a client&apos;s page.</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {projects.map((p) => {
            const approved = p.deliverables.filter((d) => d.status === "APPROVED").length;
            const review = p.deliverables.filter((d) => d.status === "IN_REVIEW").length;
            const changes = p.deliverables.filter((d) => d.status === "CHANGES_REQUESTED").length;
            const late = p.dueDate && p.status === "ACTIVE" && p.dueDate.toISOString().slice(0, 10) < today;
            return (
              <article key={p.id} className="crm-card flex flex-col gap-3 p-4">
                <Link href={`/admin/projects/${p.id}`} className="block">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate text-bone">{p.name}</span>
                      <span className="block truncate text-[0.8125rem] text-ash">{projectRef(p.number)} · {p.account.name}</span>
                    </span>
                    <Status value={PROJECT_STATUS[p.status]} />
                  </span>
                </Link>
                <StageBar stages={stagesOf(p)} stage={p.stage} compact />
                <span className="flex flex-wrap gap-1">
                  <Badge tone="info">{DIVISION_LABEL[p.division]}</Badge>
                  {p.quota ? <Badge>{approved}/{p.quota} delivered</Badge> : approved ? <Badge>{approved} delivered</Badge> : null}
                  {review > 0 && <Badge tone="warn">{review} with client</Badge>}
                  {changes > 0 && <Badge tone="bad">{changes} changes</Badge>}
                  {p._count.requests > 0 && <Badge tone="warn">{p._count.requests} open requests</Badge>}
                </span>
                <span className="mt-auto flex items-center justify-between gap-2 text-[0.8125rem]">
                  <span className={late ? "font-semibold text-[#dc2626]" : !p.dueDate && p.status === "ACTIVE" ? "font-semibold text-[#d97706]" : "text-ash"}>
                    {late ? "Late · " : ""}{p.dueDate ? `Due ${date(p.dueDate)}` : p.status === "ACTIVE" ? "⚠ No due date — set it" : "No due date"} · {p.manager?.name ?? p.manager?.email ?? "Unassigned"}
                  </span>
                  {p.status === "ACTIVE" && p.stage < stagesOf(p).length - 1 && (
                    <form action={advanceStage}>
                      <input type="hidden" name="id" value={p.id} />
                      <button className="text-ash hover:text-bone">Next stage →</button>
                    </form>
                  )}
                </span>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
