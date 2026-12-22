import Link from "next/link";

import { Badge, Empty, PageHead, Stats } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { CHECKS, type CheckData, type Issue, findIssues, showDay } from "@/lib/crm/data-checks";
import { istDay } from "@/lib/crm/schedule";
import { invoiceAccess, leadScope, projectScope, quoteScope, briefScope } from "@/lib/crm/scope";
import { can, requireStaff } from "@/lib/crm/session";
import { getPrisma } from "@/lib/db";

export const metadata = { title: "Data checks" };

const HREF: Record<Issue["entity"], (id: string) => string> = {
  lead: (id) => `/admin/leads/${id}`,
  project: (id) => `/admin/projects/${id}`,
  quote: (id) => `/admin/quotes/${id}`,
  invoice: (id) => `/admin/invoices/${id}`,
};
const KIND: Record<Issue["kind"], [string, "bad" | "warn" | "muted"]> = { fix: ["Conflict", "bad"], chase: ["Overdue", "warn"], fill: ["Missing", "muted"] };
const AREA: Record<Issue["area"], string> = { sales: "Sales", delivery: "Projects", commercial: "Quotes", billing: "Billing" };

/**
 * DATA CHECKS (Genesis, 21 Dec 2026): records that disagree with each other or
 * are missing what the dashboard needs. Read-only — each row links to the
 * record, where a person makes the change. Only what this person may see.
 */
export default async function ChecksPage({ searchParams }: { searchParams: Promise<{ c?: string; a?: string }> }) {
  const viewer = await requireStaff();
  const sp = await searchParams;
  const prisma = getPrisma();
  const today = istDay(new Date());
  const sales = can(viewer, "sales");
  const delivery = can(viewer, "delivery");
  const plans = can(viewer, "plans");
  const billing = can(viewer, "finance");

  const [leads, projects, briefs, quotes, invoices] = await Promise.all([
    sales ? prisma.lead.findMany({ where: { ...leadScope(viewer), status: { notIn: ["WON", "LOST"] } }, select: { id: true, name: true, company: true, status: true, valuePaise: true, nextFollowUp: true, quotes: { select: { status: true } } }, take: 2000 }) : [],
    delivery || plans ? prisma.project.findMany({ where: { ...projectScope(viewer), status: { not: "CANCELLED" } }, select: { id: true, number: true, name: true, status: true, startDate: true, dueDate: true, leadId: true, quoteId: true }, take: 2000 }) : [],
    delivery ? prisma.brief.findMany({ where: { ...briefScope(viewer), deadline: { not: null }, leadId: { not: null } }, select: { id: true, title: true, leadId: true, deadline: true }, take: 2000 }) : [],
    plans ? prisma.quote.findMany({ where: { ...quoteScope(viewer), status: { not: "DECLINED" } }, select: { id: true, number: true, baseNumber: true, revision: true, revisionOfId: true, title: true, status: true, totalPaise: true }, take: 4000 }) : [],
    billing ? prisma.invoice.findMany({ where: { ...invoiceAccess(viewer), status: "SENT" }, select: { id: true, number: true, billToName: true, status: true, issueDate: true, dueDate: true, paymentTermDays: true, totalPaise: true }, take: 2000 }) : [],
  ]);
  const data: CheckData = { leads, projects, briefs, quotes, invoices };
  const all = findIssues(data, today, money).filter((i) => (i.area === "delivery" ? delivery : true));
  const rows = all.filter((i) => (!sp.c || i.check === sp.c) && (!sp.a || i.area === sp.a));
  const count = (k: string) => all.filter((i) => i.check === k).length;
  const by = (kind: Issue["kind"]) => all.filter((i) => i.kind === kind).length;

  return (
    <div className="space-y-6">
      <PageHead kicker="Reports" title="Data checks" sub={`Records that disagree or are missing what the dashboard needs. Nothing here changes anything; open a record to fix it. As of ${showDay(today)}.`} />
      <Stats
        items={[
          { label: "Open checks", value: all.length, href: "/admin/checks" },
          { label: "Conflicts", value: by("fix"), tone: by("fix") ? "bad" : undefined, hint: "dates or versions disagree" },
          { label: "Overdue", value: by("chase"), tone: by("chase") ? "warn" : undefined, hint: "follow-ups, invoices" },
          { label: "Missing", value: by("fill"), hint: "dates, values, links" },
        ]}
      />

      <nav aria-label="Checks" className="flex flex-wrap gap-2">
        <Link href="/admin/checks" aria-current={!sp.c ? "page" : undefined} className={`crm-btn crm-btn-sm ${!sp.c ? "crm-btn-primary" : "crm-btn-secondary"}`}>All · {all.length}</Link>
        {Object.entries(CHECKS).filter(([k]) => count(k) > 0).map(([k, c]) => (
          <Link key={k} href={`/admin/checks?c=${k}`} aria-current={sp.c === k ? "page" : undefined} className={`crm-btn crm-btn-sm ${sp.c === k ? "crm-btn-primary" : "crm-btn-secondary"}`}>{c.label} · {count(k)}</Link>
        ))}
      </nav>

      {rows.length ? (
        <div className="crm-card overflow-x-auto">
          <table className="crm-table w-full min-w-[48rem] text-[0.875rem]">
            <thead><tr><th>Check</th><th>Record</th><th>What&apos;s off</th><th>Next step</th></tr></thead>
            <tbody>
              {rows.map((i) => (
                <tr key={`${i.check}:${i.id}:${i.detail}`}>
                  <td className="whitespace-nowrap align-top">
                    <Badge tone={KIND[i.kind][1]}>{KIND[i.kind][0]}</Badge>
                    <span className="mt-1 block text-[0.75rem] text-ash">{AREA[i.area]} · {CHECKS[i.check].label}</span>
                  </td>
                  <td className="align-top"><Link href={HREF[i.entity](i.id)} className="crm-link font-medium">{i.title}</Link></td>
                  <td className="align-top text-ash">{i.detail}</td>
                  <td className="align-top text-ash">{i.next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{all.length ? "Nothing for this check." : "Nothing to check. Every record you can see lines up."}</Empty>
      )}
    </div>
  );
}
