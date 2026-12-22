import assert from "node:assert/strict";
import { test } from "node:test";

import { readAnswers } from "../lib/crm/brief-types";
import { type CheckData, findIssues } from "../lib/crm/data-checks";
import { type CalcDue, canCredit, canPay, outstanding, statusAfter } from "../lib/crm/finance-calc";
import { approvedDelta, approvedOf } from "../lib/crm/quote-family";
import { type Version, isOverLimit, roundSummary, roundsUsed, sendBlocked } from "../lib/crm/review-rounds";
import { ageBucket, balanceAfter, dateProblem, deadline, deadlineCounts, istDay } from "../lib/crm/schedule";
import { type Booking, addWeeks, weekLoad, weekOf, wouldOverload } from "../lib/crm/workload";

/* The unified brief's acceptance scenarios, synthetic figures only. */
const TODAY = "2026-12-21";
const L = (rupees: number) => rupees * 100;
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const money = (p: number) => `₹${(p / 100).toLocaleString("en-IN")}`;

test("scenario 1: a follow-up near midnight IST falls on the Indian business day", () => {
  /* 23:50 IST on 21 Dec is 18:20 UTC on 21 Dec; 00:10 IST on 22 Dec is 18:40 UTC on 21 Dec. */
  assert.equal(istDay(new Date("2026-12-21T18:20:00Z")), "2026-12-21");
  assert.equal(istDay(new Date("2026-12-21T18:40:00Z")), "2026-12-22");
  const lead = (at: string) => ({ id: at, name: "Test", company: null, status: "CONTACTED", valuePaise: L(1000), nextFollowUp: new Date(at), quotes: [] });
  const data: CheckData = { leads: [lead("2026-12-20T18:40:00Z"), lead("2026-12-21T18:20:00Z")], projects: [], briefs: [], quotes: [], invoices: [] };
  const due = findIssues(data, TODAY, money).filter((i) => i.check === "follow-up-due").map((i) => i.id);
  /* 00:10 IST on the 21st is today, not overdue; 23:50 IST on the 21st is also today. */
  assert.deepEqual(due, []);
  assert.deepEqual(findIssues(data, "2026-12-22", money).filter((i) => i.check === "follow-up-due").length, 2);
});

test("scenario 2: R1 at ₹90,000 leaves billing at ₹75,000 until accepted, then adds ₹15,000 once", () => {
  const v0 = { id: "q0", status: "ACCEPTED", acceptedAt: D("2026-12-01"), revision: 0, totalPaise: L(75_000) };
  const r1 = { id: "q1", status: "DRAFT", acceptedAt: null, revision: 1, totalPaise: L(90_000) };
  assert.equal(approvedOf([v0, r1])?.totalPaise, L(75_000));
  const accepted = { ...r1, status: "ACCEPTED", acceptedAt: D("2026-12-10") };
  assert.equal(approvedOf([v0, accepted])?.id, "q1");
  assert.equal(approvedDelta(v0.totalPaise, accepted.totalPaise), L(15_000));
});

test("scenario 2: a newer draft revision of an accepted quote is flagged; the approved value is kept", () => {
  const q = (id: string, revision: number, status: string, rupees: number) => ({ id, number: 40 + revision, baseNumber: revision ? 40 : null, revision, revisionOfId: revision ? "q0" : null, title: "Launch film", status, totalPaise: L(rupees) });
  const data: CheckData = { leads: [], projects: [{ id: "p1", number: 1, name: "Launch film", status: "ACTIVE", startDate: D("2026-12-01"), dueDate: D("2027-01-10"), leadId: null, quoteId: "q0" }], briefs: [], quotes: [q("q0", 0, "ACCEPTED", 75_000), q("q1", 1, "DRAFT", 90_000)], invoices: [] };
  const issues = findIssues(data, TODAY, money);
  const flag = issues.find((i) => i.check === "newer-revision");
  assert.ok(flag);
  assert.match(flag!.detail, /stays ₹75,000/);
  assert.equal(issues.filter((i) => i.check === "accepted-unlinked").length, 0);
});

test("scenario 3: ten undated active jobs show 10 missing dates with zero late", () => {
  const rows = Array.from({ length: 10 }, () => ({ status: "ACTIVE", dueDate: null }));
  assert.deepEqual(deadlineCounts(rows, TODAY), { undated: 10, late: 0, soon: 0, ok: 0 });
  assert.equal(deadline({ status: "ACTIVE", dueDate: D("2026-12-20") }, TODAY), "late");
  assert.equal(deadline({ status: "ACTIVE", dueDate: D("2026-12-23") }, TODAY), "soon");
  assert.equal(deadline({ status: "DELIVERED", dueDate: null }, TODAY), "done");
});

test("scenario 3: due before start is refused, and brief/date conflicts go to review", () => {
  assert.ok(dateProblem(D("2026-12-10"), D("2026-12-01")));
  assert.equal(dateProblem(D("2026-12-01"), D("2026-12-01")), null);
  assert.equal(dateProblem(null, D("2026-12-01")), null);
  const data: CheckData = {
    leads: [],
    projects: [
      { id: "p1", number: 1, name: "Job", status: "ACTIVE", startDate: D("2026-12-10"), dueDate: D("2026-12-05"), leadId: "l1", quoteId: null },
      { id: "p2", number: 2, name: "Done job", status: "DELIVERED", startDate: D("2026-11-10"), dueDate: D("2026-11-01"), leadId: null, quoteId: null },
    ],
    briefs: [{ id: "b1", title: "Brief", leadId: "l1", deadline: D("2026-12-08") }],
    quotes: [],
    invoices: [],
  };
  const issues = findIssues(data, TODAY, money);
  assert.deepEqual(issues.filter((i) => i.check === "due-before-start").map((i) => i.id).sort(), ["p1", "p2"]);
  assert.equal(issues.filter((i) => i.check === "brief-before-start").length, 1);
});

test("sales checks: proposal sent without a quote out, unknown value kept apart from zero", () => {
  const data: CheckData = {
    leads: [
      { id: "a", name: "A", company: null, status: "PROPOSAL_SENT", valuePaise: 0, nextFollowUp: null, quotes: [{ status: "DRAFT" }] },
      { id: "b", name: "B", company: null, status: "PROPOSAL_SENT", valuePaise: L(5000), nextFollowUp: null, quotes: [{ status: "SENT" }] },
      { id: "c", name: "C", company: null, status: "WON", valuePaise: 0, nextFollowUp: null, quotes: [] },
    ],
    projects: [], briefs: [], quotes: [], invoices: [],
  };
  const issues = findIssues(data, TODAY, money);
  assert.deepEqual(issues.filter((i) => i.check === "proposal-no-quote").map((i) => i.id), ["a"]);
  assert.deepEqual(issues.filter((i) => i.check === "lead-no-value").map((i) => i.id), ["a"]);
});

test("scenario 7: ₹1,00,000 issued less ₹35,000 received and ₹5,000 credit leaves ₹60,000", () => {
  assert.equal(balanceAfter(L(100_000), L(35_000), L(5_000)), L(60_000));
  const due: CalcDue = { id: "inv", direction: "IN", kind: "INVOICE", title: "INV-1", division: "MEDIA", dueDate: "2026-12-01", amountPaise: L(100_000), status: "PARTIAL", creditPaise: L(5_000) };
  const [row] = outstanding([due], [{ id: "r", accountId: "bank", date: "2026-12-05", direction: "IN", amountPaise: L(35_000), dueId: "inv", division: "MEDIA" }], TODAY);
  assert.equal(row.left, L(60_000));
  assert.equal(row.overdue, true);
  /* Can't receive or credit more than is left; a credit that settles it marks it paid. */
  assert.ok(canPay(due, L(35_000), L(60_001)));
  assert.equal(canPay(due, L(35_000), L(60_000)), null);
  assert.ok(canCredit(due, L(35_000), L(60_001)));
  assert.equal(statusAfter(L(100_000), L(35_000), "PARTIAL", L(65_000)), "PAID");
});

test("scenario 7: a separate draft never becomes an overdue invoice", () => {
  const inv = (id: string, status: string, rupees: number) => ({ id, number: id, billToName: "Client", status, issueDate: D("2026-11-01"), dueDate: D("2026-11-15"), paymentTermDays: 0, totalPaise: L(rupees) });
  const data: CheckData = { leads: [], projects: [], briefs: [], quotes: [], invoices: [inv("INV-1", "SENT", 100_000), inv("DRAFT-1", "DRAFT", 11_800_000)] };
  const issues = findIssues(data, TODAY, money).filter((i) => i.check === "invoice-overdue");
  assert.deepEqual(issues.map((i) => i.id), ["INV-1"]);
});

test("ageing buckets by due date never overlap", () => {
  const cases: [string, string][] = [["2026-12-21", "current"], ["2026-12-25", "current"], ["2026-12-20", "1-7"], ["2026-12-14", "1-7"], ["2026-12-13", "8-15"], ["2026-12-06", "8-15"], ["2026-12-05", "16-30"], ["2026-11-21", "16-30"], ["2026-11-20", "31-60"], ["2026-10-22", "31-60"], ["2026-10-21", "61-90"], ["2026-09-22", "61-90"], ["2026-09-21", "90+"]];
  for (const [due, want] of cases) assert.equal(ageBucket(due, TODAY), want, due);
  assert.equal(ageBucket(null, TODAY), "nodue");
});

/* --- Phase 2 ------------------------------------------------------------------ */

const bk = (hours: number, extra: Partial<Booking> = {}): Booking => ({ userId: "u", weekStart: "2026-12-21", kind: "WORK", tenths: hours * 10, tentative: false, projectId: "p", ...extra });

test("scenario 3: a 40-hour worker booked 44 hours shows a four-hour overload", () => {
  const l = weekLoad(40, [bk(24), bk(20)]);
  assert.equal(l.booked, 44);
  assert.equal(l.over, 4);
  assert.equal(Math.round(l.utilisation! * 100), 110);
  /* The warning before saving: 36 booked, adding 8 → 4 over. */
  assert.equal(wouldOverload(40, [bk(36)], { hours: 8, kind: "WORK", tentative: false }), 4);
  assert.equal(wouldOverload(40, [bk(30)], { hours: 8, kind: "WORK", tentative: false }), 0);
});

test("workload: leave comes off available hours; tentative doesn't count; no divide by zero", () => {
  const l = weekLoad(40, [bk(16, { kind: "LEAVE", projectId: null }), bk(20), bk(10, { tentative: true })]);
  assert.deepEqual([l.available, l.booked, l.tentative, l.over], [24, 20, 10, 0]);
  const away = weekLoad(40, [bk(40, { kind: "HOLIDAY", projectId: null })]);
  assert.equal(away.available, 0);
  assert.equal(away.utilisation, null);
  assert.equal(weekLoad(0, []).utilisation, null);
});

test("workload: weeks start on Monday", () => {
  assert.equal(weekOf("2026-12-21"), "2026-12-21"); // Monday
  assert.equal(weekOf("2026-12-27"), "2026-12-21"); // Sunday
  assert.equal(weekOf("2027-01-01"), "2026-12-28");
  assert.equal(addWeeks("2026-12-21", 2), "2027-01-04");
});

test("scenario 4: rounds — one decision is one round; past the contract the next version waits", () => {
  const v = (version: number, roundUsed: boolean, overLimit = false, extra: Date | null = null): Version => ({ id: `v${version}`, title: "Hero film", version, status: roundUsed ? "CHANGES_REQUESTED" : "IN_REVIEW", roundUsed, overLimit, extraApprovedAt: extra });
  /* Two rounds included. V1 → changes (round 1), V2 → changes (round 2), V3 → changes = round 3, over. */
  assert.equal(isOverLimit(2, 0), false);
  assert.equal(isOverLimit(2, 1), false);
  assert.equal(isOverLimit(2, 2), true);
  assert.equal(isOverLimit(null, 9), false);
  const three = [v(1, true), v(2, true), v(3, true, true)];
  assert.equal(roundsUsed(three, "Hero film"), 3);
  assert.match(sendBlocked(three, "Hero film")!, /v3/);
  assert.equal(sendBlocked([v(1, true), v(2, true), v(3, true, true, new Date())], "Hero film"), null);
  assert.equal(roundSummary(2, 3), "3 of 2 rounds used · 1 extra");
  assert.equal(roundSummary(2, 1), "1 of 2 rounds used · 1 left");
});

test("intake: required answers per brief type, saved half-done", () => {
  const form = new Map([["a.avatar", "Founder"], ["a.likenessConsent", "no"]]);
  const r = readAnswers("ai-video", (n) => form.get(n) ?? null);
  assert.deepEqual(r.answers, { avatar: "Founder", likenessConsent: "no" });
  assert.deepEqual(r.missing, ["Consent for likeness and voice is signed"]);
  form.set("a.likenessConsent", "yes");
  assert.deepEqual(readAnswers("ai-video", (n) => form.get(n) ?? null).missing, []);
  assert.deepEqual(readAnswers("unknown", () => "x"), { answers: {}, missing: [] });
});
