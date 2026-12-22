# Genesis CRM unified build — inventory and plan

Source brief: Genesis-CRM-Unified-Prompt v2.1 (21 Dec 2026). Baseline: `main` at 978136b (Finance live).

## Inventory (21 Dec 2026)

| # | Module | State | Where it lives today |
|---|---|---|---|
| 01 | Founder dashboard / My Day | partial | `/admin` (dashboard widgets), `/admin/finance` (cash, dues, forecast), `/admin/reports` |
| 02 | Leads and opportunities | partial | `Lead` (one value per lead, no separate opportunity), `/admin/leads` board + list, `lib/crm/deal-tracker.ts` |
| 03 | Relationships | partial | `Account` kinds BRAND/AGENCY/VENDOR, `parentId` brands, vendor skills; contacts in `lib/crm/contacts.ts` |
| 04 | Intake and briefs | partial | `Brief`, `Request` (portal new brief); no branching per service, no versions |
| 05 | Quotes and costing | partial | `Quote` with revisions (R1, R2…), share links, PDF, GST, markup; no cost/margin approvals, no locked acceptance delta |
| 06 | Project workspace | partial | `Project`, stages templates (`lib/crm/stages`), `Task`, `Deliverable`; `dueDate` optional, no start ≤ due check |
| 07 | Resource planner | missing | — |
| 08 | Files | partial | `DriveFile` with audience, Drive sync (`lib/crm/drive*.ts`), `/admin/files` |
| 09 | Creative review | partial | `Deliverable` states DRAFT→APPROVED, review links; no pins, rounds or versions compare |
| 10 | Client portal | partial | `/portal/*` (projects, requests, invoices, billing, team) |
| 11 | Partner portal | partial | `/portal/work` for vendors (`VendorAssignment`, `VendorInvoice`); no creator workspace |
| 12 | Influencer operations | partial | `Creator`, `CampaignCreator`, plans in `Quote` (INFLUENCER_PLAN) with Sheets sync, reach-out |
| 13 | Billing and collections | partial | `Invoice` + Finance receivables (part payments, promised dates, ageing 4 buckets); no credits |
| 14 | People, pay, expenses | partial | Finance payroll, claims with approvals (live) |
| 15 | Profitability and retainers | partial | Finance reports (project margins basic); subscriptions/MRR in billing |
| 16 | Automations and permissions | partial | Roles in `lib/crm/session.ts` + `scope.ts`; email/sheet outboxes; no rule editor |

## Phase 1 (this branch, `crm-unified`)

1. **Quote acceptance safeguards (05, 06; scenario 2).** Acceptance is a single atomic status change, so retries and double clicks open one project. A revision accepted later updates the same project and records the approved delta; the approved value stays until a new acceptance; invoices are untouched.
2. **Data checks — dry run (01, 02, 06, 13).** A read-only queue listing records that need a human: proposal-sent leads with no quote out, open leads with no value (unknown, not zero), overdue follow-ups, active projects with no due date, due before start, briefs due before the project starts, accepted quotes with a newer draft revision, sent invoices past due, unlinked accepted quotes whose title matches a project. Each row shows IDs, what's wrong and the suggested fix; nothing is changed.
3. **Structured deadlines (06; scenario 3).** Start and due dates on a project, start ≤ due enforced, the first due date kept, every change logged; "missing dates" counted apart from "late".
4. **Receivable credits and ageing (13; scenario 7).** Credit notes against an invoice reduce what's owed without counting as cash; ageing by due date in current, 1–7, 8–15, 16–30, 31–60, 61–90, 90+; drafts never counted.

Later phases follow the brief's order (2: intake, templates, workload, files, reviews, assignment actions; 3: portals, creator workflow, purchasing; 4: people, margins, retainers, automations). See `Delivery-Checklist.md`.

## Rules kept
- Additive migrations only; each has rollback steps.
- No live records patched; data repairs are previews.
- No outbound messages from tests; synthetic fixtures only.
