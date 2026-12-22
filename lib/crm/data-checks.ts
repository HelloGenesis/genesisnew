/**
 * DATA CHECKS (Genesis, 21 Dec 2026) — a read-only queue of records that need
 * a person to look. Nothing here changes data: each row says what's off and
 * what to do, and links to the record. Unknown values are shown as unknown,
 * never as zero.
 */

import { dayGap, istDay } from "./schedule";

export type CheckArea = "sales" | "delivery" | "commercial" | "billing";
export type Issue = {
  check: string;
  area: CheckArea;
  /** "fix" — a conflict a person must resolve; "fill" — missing information; "chase" — overdue action. */
  kind: "fix" | "fill" | "chase";
  entity: "lead" | "project" | "quote" | "invoice";
  id: string;
  title: string;
  detail: string;
  next: string;
};

export const CHECKS: Record<string, { label: string; area: CheckArea; kind: Issue["kind"] }> = {
  "proposal-no-quote": { label: "Proposal sent, no quote out", area: "sales", kind: "fill" },
  "lead-no-value": { label: "Open lead with unknown value", area: "sales", kind: "fill" },
  "follow-up-due": { label: "Follow-up overdue", area: "sales", kind: "chase" },
  "project-no-due": { label: "Active project without a due date", area: "delivery", kind: "fill" },
  "due-before-start": { label: "Due date before start", area: "delivery", kind: "fix" },
  "brief-before-start": { label: "Brief deadline before the project starts", area: "delivery", kind: "fix" },
  "newer-revision": { label: "Accepted quote has a newer revision", area: "commercial", kind: "fix" },
  "accepted-unlinked": { label: "Accepted quote with no project", area: "commercial", kind: "fix" },
  "invoice-overdue": { label: "Sent invoice past due", area: "billing", kind: "chase" },
  "invoice-no-due": { label: "Sent invoice without a due date", area: "billing", kind: "fill" },
};

export type CheckData = {
  leads: { id: string; name: string; company: string | null; status: string; valuePaise: number; nextFollowUp: Date | null; quotes: { status: string }[] }[];
  projects: { id: string; number: number; name: string; status: string; startDate: Date | null; dueDate: Date | null; leadId: string | null; quoteId: string | null }[];
  briefs: { id: string; title: string; leadId: string | null; deadline: Date | null }[];
  quotes: { id: string; number: number; baseNumber: number | null; revision: number; revisionOfId: string | null; title: string; status: string; totalPaise: number }[];
  invoices: { id: string; number: string; billToName: string; status: string; issueDate: Date; dueDate: Date | null; paymentTermDays: number; totalPaise: number }[];
};

const OPEN_LEAD = new Set(["NEW", "CONTACTED", "QUALIFIED", "CALL_BOOKED", "PROPOSAL_SENT", "NEGOTIATION", "NURTURE"]);
const ref = (q: { number: number; baseNumber: number | null; revision: number }) => `#${String(q.baseNumber ?? q.number).padStart(7, "0")}${q.revision ? ` R${q.revision}` : ""}`;
const d10 = (d: Date) => d.toISOString().slice(0, 10);
/** DD MMM YYYY for people (the brief's display format). */
export const showDay = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Every issue in the data, for `today` (an Asia/Kolkata business day). */
export function findIssues(data: CheckData, today: string, money: (paise: number) => string): Issue[] {
  const out: Issue[] = [];
  const push = (check: keyof typeof CHECKS, i: Omit<Issue, "check" | "area" | "kind">) => out.push({ check, area: CHECKS[check].area, kind: CHECKS[check].kind, ...i });

  for (const l of data.leads) {
    if (!OPEN_LEAD.has(l.status)) continue;
    const who = l.company ? `${l.name} · ${l.company}` : l.name;
    if (l.status === "PROPOSAL_SENT" && !l.quotes.some((q) => ["SENT", "VIEWED", "ACCEPTED", "PAID"].includes(q.status)))
      push("proposal-no-quote", { entity: "lead", id: l.id, title: who, detail: l.quotes.length ? `${l.quotes.length} quote${l.quotes.length > 1 ? "s" : ""} on it, none sent.` : "No quote linked.", next: "Link the quote, or note that the proposal went outside the CRM (with the file or email)." });
    if (l.valuePaise === 0)
      push("lead-no-value", { entity: "lead", id: l.id, title: who, detail: "Value not set — treated as unknown, not ₹0.", next: "Add an estimated value, or leave it and it stays out of pipeline totals." });
    if (l.nextFollowUp && istDay(l.nextFollowUp) < today)
      push("follow-up-due", { entity: "lead", id: l.id, title: who, detail: `Follow-up was due ${showDay(istDay(l.nextFollowUp))} (${dayGap(istDay(l.nextFollowUp), today)} days ago).`, next: "Follow up, or set the next date." });
  }

  const projectsByLead = new Map<string, CheckData["projects"]>();
  for (const p of data.projects) if (p.leadId) projectsByLead.set(p.leadId, [...(projectsByLead.get(p.leadId) ?? []), p]);
  for (const p of data.projects) {
    const title = `#${p.number} ${p.name}`;
    if (p.status === "ACTIVE" && !p.dueDate)
      push("project-no-due", { entity: "project", id: p.id, title, detail: "No due date, so it can't show as late.", next: "Set the due date (and start) on the project." });
    if (p.status !== "CANCELLED" && p.startDate && p.dueDate && p.dueDate < p.startDate)
      push("due-before-start", { entity: "project", id: p.id, title, detail: `Starts ${showDay(d10(p.startDate))} but due ${showDay(d10(p.dueDate))}.`, next: "Confirm the real dates with the producer and correct one." });
  }
  for (const b of data.briefs) {
    if (!b.leadId || !b.deadline) continue;
    for (const p of projectsByLead.get(b.leadId) ?? []) {
      if (p.status === "CANCELLED" || !p.startDate || b.deadline >= p.startDate) continue;
      push("brief-before-start", { entity: "project", id: p.id, title: `#${p.number} ${p.name}`, detail: `Brief "${b.title}" asked for ${showDay(d10(b.deadline))}; the project starts ${showDay(d10(p.startDate))}.`, next: "Check which date is right with the client; record the agreed deadline on the project." });
    }
  }

  const families = new Map<string, CheckData["quotes"]>();
  for (const q of data.quotes) {
    const root = q.revisionOfId ?? q.id;
    families.set(root, [...(families.get(root) ?? []), q]);
  }
  const projectQuotes = new Set(data.projects.map((p) => p.quoteId).filter(Boolean));
  const projectNames = new Map(data.projects.map((p) => [norm(p.name), p]));
  for (const rows of families.values()) {
    const accepted = rows.filter((q) => q.status === "ACCEPTED" || q.status === "PAID").sort((a, b) => a.revision - b.revision).at(-1);
    if (!accepted) continue;
    const newer = rows.filter((q) => q.revision > accepted.revision && ["DRAFT", "SENT", "VIEWED"].includes(q.status));
    for (const n of newer)
      push("newer-revision", { entity: "quote", id: n.id, title: `${ref(n)} ${n.title}`, detail: `${ref(accepted)} was accepted at ${money(accepted.totalPaise)}; this ${n.status.toLowerCase()} revision is ${money(n.totalPaise)}. The approved value stays ${money(accepted.totalPaise)} until it's accepted.`, next: "Send it for acceptance, or leave it as a draft. Don't bill from it yet." });
    if (!rows.some((q) => projectQuotes.has(q.id))) {
      const match = projectNames.get(norm(accepted.title));
      push("accepted-unlinked", { entity: "quote", id: accepted.id, title: `${ref(accepted)} ${accepted.title}`, detail: match ? `A project has the same name (#${match.number}), but they aren't linked.` : "No project is linked to it.", next: match ? "If it's the same job, link it from the project. Names alone don't prove it." : "Open the project from the quote, or note why there isn't one." });
    }
  }

  for (const inv of data.invoices) {
    if (inv.status !== "SENT") continue;
    const due = inv.dueDate ?? (inv.paymentTermDays > 0 ? new Date(inv.issueDate.getTime() + inv.paymentTermDays * 86_400_000) : null);
    if (!due) {
      push("invoice-no-due", { entity: "invoice", id: inv.id, title: `${inv.number} · ${inv.billToName}`, detail: "No due date or payment terms.", next: "Add the due date so it can age and be chased." });
      continue;
    }
    if (d10(due) < today)
      push("invoice-overdue", { entity: "invoice", id: inv.id, title: `${inv.number} · ${inv.billToName}`, detail: `${money(inv.totalPaise)} was due ${showDay(d10(due))} (${dayGap(d10(due), today)} days).`, next: "Check receipts, credits and TDS first (Finance → Receivables); then follow up." });
  }
  return out;
}
