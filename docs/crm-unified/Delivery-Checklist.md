# Delivery checklist (01–16)

Checked only when verified. Each item: evidence · tests · outstanding · next action.

- [ ] **01 Founder dashboard** — Every metric opens its matching records. Missing deadlines, collections and cash commitments are visible.
  - Phase 1 done: `/admin/checks` (read-only queue, scoped per role); dashboard "Active projects" shows "N missing a due date" and opens `/admin/projects?filter=undated`. Finance overview (live) covers cash and commitments.
  - Next: date/division/owner filters with previous-period comparison, My Day, cash buffer, 7/30/90 view.
- [ ] **02 Sales pipeline** — One lead can produce independent deals. Proposal activity and follow-ups reconcile.
  - Phase 1 done: checks for proposal-sent without a quote out, unknown (not zero) values, overdue follow-ups on the IST business day. Tests: scenario 1 (midnight IST), sales checks.
  - Next: opportunities separate from leads (one lead → many deals), external-proposal evidence.
- [ ] **03 Accounts and contacts**
- [ ] **04 Creative intake**
  - Phase 2 done: six brief types (AI video with likeness/voice consent, influencer, production, social, design, event) with their own questions; save half-done and resume; required answers gate Quoted/Won; every change saved as a version (who, when). Brief edits now checked against the person's scope. Tests: required answers.
  - Next: client-side intake in the portal, uploads, triage/SLA, approved snapshot attached to the quote and job.
- [ ] **05 Estimates and commercial approval**
  - Phase 1 done: acceptance is one atomic status change (client link and staff "record accepted"); a revision accepted later updates the same project and logs the approved delta; newer revisions show the still-approved value; a second quote on a won lead no longer takes over the first deal's project. DB check: 3 parallel accepts → 1; retries → 1 project; R1 ₹90,000 → +₹15,000 note once.
  - Next: cost/margin approvals, side-by-side revision diff, change orders.
- [ ] **06 Project workspace**
  - Phase 2: "Who's working on it" with three separate actions — Assign team (bookings), Assign vendor, Assign creator (any project, not just influence; never as a vendor). "Setup needed" when producer or due date is missing. Add-creators now checked against project and creator scope.
  - Phase 1 done: start date editable; start ≤ due enforced; first due date kept (migration 34 back-fills it); moving a set due date needs a reason, logged on the timeline; Late / Due in 3 days / Missing dates filters with counts. Tests: scenario 3 dates.
  - Next: templates per division with roles, durations, dependencies; master/adaptation deliverables.
- [ ] **07 Capacity planning**
  - Phase 2 done: `/admin/planner` — people × 6 weeks, booked vs free hours (capacity less leave/holidays), tentative apart, overload in red with hours over, utilisation undefined when nothing is free; filter by division and skill; week drawer to add/remove; hours/skills editable by admins only; no pay data. Warns before overbooking; "book anyway" logs it. Browser check: 44h on a 40h week shows "4h over". Tests: scenario 3 overload, leave, Mondays.
  - Next: drag/keyboard reschedule with affected deadlines, logged hours from tasks.
- [ ] **08 Asset library**
- [ ] **09 Proofing**
  - Phase 2 done: review page per version — version picker, side-by-side compare, Drive/YouTube/video playback, comments at a time or range ("Now" grabs the video time), internal vs client, replies, resolve/reopen; client decision shown with who/when for that exact version; a round = one client decision (double clicks counted once); rounds included per project; past the limit the next version is blocked until the extra round's approval and cost are recorded (task created); email review links can be turned off (page, action and file stream all refuse). Round's comments → tasks once. DB check: full scenario 4 path.
  - Next: image pins, client comments in the portal, billing draft on final approval.
- [ ] **10 Client portal**
- [ ] **11 Vendor portal**
- [ ] **12 Creator discovery and tracking**
  - Phase 3 done (12A bookings): booking separate from shortlist; eight engagement types (influencer, UGC, celebrity, actor/model, event, barter, affiliate, AI avatar) each with its own completion rule; booking / production / settlement states; confirmation gated on availability, final fee (blank ≠ zero), rights, consent (avatars), exclusivity conflict, brand approval. Drafts from an approved plan keyed per project + plan line — replays only fill gaps, each row stands alone. Replacement keeps history and earned fee, moves open work to a fresh draft (consent/rights start over). Rights end date and brand/channel/window reuse check. Creator portal `/portal/creator` (verified email granted by staff, revocable): own bookings, fee only if allowed, usage terms, hand in files/links, send a bill if allowed — never client price, margin or other creators. Nothing contacts anyone.
  - DB check (synthetic, cleaned): 30-row plan, 3 broken → 27 drafts; parallel import → still 27; repair + replay → 30 unique.
  - Next: CSV/XLSX row-level import screen, performance metrics feed, briefs to creators.
- [ ] **13 Invoices and collections**
  - Phase 3: creator/agency bills (`/admin/creator-bills`) split across bookings; payee rules (agency bills only its creators; creator can't bill what the agency bills); bill number unique per payee; verified bills flow into Finance payables (incl. tax), paying them marks bill and bookings paid. Final approval of every piece creates one "Ready to bill" task (no invoice auto-issued — GST numbers are consumed on creation).
  - Phase 1 done: credit notes / write-offs / TDS against a due (lower what's owed, no cash, reversible, idempotent); ageing by due date in 7 non-overlapping buckets, each opens its records; drafts never become dues. Tests + DB check: scenario 7 (₹1,00,000 − ₹35,000 − ₹5,000 = ₹60,000).
  - Next: reminders with escalation that stop on settlement or dispute; disputes and promise history.
- [ ] **14 People and expenses** — Finance payroll and claims live (PR #78).
- [ ] **15 Profitability and retainers**
  - Phase 3: project creator/vendor cost split committed vs actual (confirmed fee commits; verified bill makes actual; paying changes neither; earned fees on cancelled/replaced bookings stay committed); creator margin shown staff-only; missing fees flagged as incomplete cost. Pure: profit, margin, markup (null on zero base), affiliate commission net of returns.
- [ ] **16 Rules and access**
- [ ] **Creator assignments**

## Acceptance scenarios

| # | Scenario | State |
|---|---|---|
| 1 | Two brands, separate deals | partial (IST follow-ups verified; separate deals pending) |
| 2 | Accept ₹75,000 once; R1 ₹90,000 delta | verified (unit + local DB) |
| 3 | Missing dates, outputs, overload | partial (dates, overload verified; master/adaptation outputs pending) |
| 4 | Review rounds | verified (final approval → one "Ready to bill" task, locked per project) |
| 5 | Rate and file isolation | untouched |
| 6 | Creator view import | untouched |
| 7 | Invoice less receipt and credit | partial (balance, drafts, idempotent credit verified; reminders pending) |
| 8 | PO, bill, margin | partial: committed/actual/paid rules verified for creator bills (tests + DB); vendor POs still use existing assignments |
| 9 | Retainer MRR | untouched |
| 10 | Regressions, build | Phase 1: 49/49 tests, tsc, eslint clean; production build not yet run |
| 11 | Team-only, vendor-only, creator-only, mixed | partial (three separate actions; per-type tabs pending) |
| 12 | 300-row plan, 3 failures, replay | verified (tests at 300 rows; DB at 30 rows, parallel + replay) |
| 13 | UGC: 5 files, no posts, 2-month rights | verified (tests; browser: done on approval + handover, rights to 20 Feb 2027) |
| 14 | Influencer: live link + tag; event: attendance | verified (tests) |
| 15 | Agency bill ₹15k + ₹20k once, + ₹5k vendor | verified (tests; DB: parallel bills → one, direct claim blocked, payables once, double payment → one, paid status) |
| 16 | Barter, affiliate, avatar consent, replacement | verified (tests; DB: replacement keeps ₹5,000 earned) |

## Cross-cutting fix (Phase 2)
- `components/crm/action-form.tsx`: forms no longer clear what people typed when the server rejects a submit (React 19 resets forms after `<form action>`); they clear only on success where `reset` is set. Affects every CRM form.
- `lib/security-headers.ts`: `frame-src` allows `drive.google.com` for version previews. External images are still blocked and open as links.

## Cross-cutting fix (Phase 3)
- `lib/crm/finance-store.ts` `recordEntry`: the same payment sent twice at once returned "already paid in full" for the second; the key is now re-checked under the row lock so the second returns the first payment.

## Phase 4 — paused part-way (22 Dec 2026)
- Done: retainers and MRR (`/admin/retainers`: add, pause, resume, renew, end; one-offs never count); project profit across every quote revision with committed vs actual cost, margin and markup (Finance report + finance-only card on the project); outbox retry schedule pulled into `lib/crm/retry.ts` and tested; booking actions now refuse staff who can't see creators.
- Checked: scenario 8 on the local DB; scenario 9 MRR/renew/pause/expiry (tests + browser) and retry schedule (test only, no live provider outage simulated); scenario 5 by direct ID as a producer and as an unrelated client (pay, bills, profit, projects, files, vendor jobs all refused) and a client-workbook cost-leak test; migrations 34–37 applied and rolled back on a throwaway DB; production build on a clean copy.
- Widths: 768 and 1440 clean on 12 pages. At 390 the shared top bar overflowed; fix applied, re-check pending.
- Known, older: migrations can't build a brand-new database in Prisma's default order (`15_` runs before `2_`); existing databases are unaffected.
- Not started: retainers in the cash forecast, people/expense links, integration reconnect, automation, AI suggestions, role walkthroughs, keyboard and slow-network checks.
