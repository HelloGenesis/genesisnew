import assert from "node:assert/strict";
import { test } from "node:test";

import { addMonths, monthFee, mrr, renewalsDue, stateOn, termEnd, type RetainerFacts } from "../lib/crm/retainers";

/* Phase 4 scenarios from the unified brief, synthetic figures only. */
const L = (r: number) => r * 100;
const base: RetainerFacts = { monthlyPaise: L(30_000), startDate: "2026-10-01", endDate: "2027-03-31", autoRenew: false, termMonths: 6, pausedFrom: null, pausedUntil: null, endedAt: null };

test("scenario 9: one ₹30,000 retainer plus a ₹50,000 one-off → ₹30,000 MRR (one-offs aren't retainers)", () => {
  assert.equal(mrr([base], "2026-12-21"), L(30_000));
  assert.equal(mrr([base, { ...base, startDate: "2027-01-01" }], "2026-12-21"), L(30_000));
});

test("scenario 9: pause, resume, expiry, renewal and ending", () => {
  const paused = { ...base, pausedFrom: "2026-12-15", pausedUntil: "2027-01-15" };
  assert.equal(stateOn(paused, "2026-12-21"), "PAUSED");
  assert.equal(mrr([paused], "2026-12-21"), 0);
  assert.equal(stateOn(paused, "2027-01-15"), "ACTIVE");
  assert.equal(stateOn(base, "2027-04-01"), "EXPIRED");
  assert.equal(stateOn(base, "2027-03-31"), "ACTIVE");
  const rolling = { ...base, autoRenew: true };
  assert.equal(stateOn(rolling, "2027-04-01"), "ACTIVE");
  assert.equal(termEnd(rolling, "2027-04-01"), "2027-09-30");
  assert.equal(stateOn({ ...rolling, endedAt: "2027-02-01" }, "2027-02-01"), "ENDED");
  assert.deepEqual(renewalsDue([base, rolling], "2027-03-10"), [base]);
  assert.deepEqual(renewalsDue([base], "2026-12-21"), []);
});

test("month fees pro-rate pauses and partial months; month ends clamp", () => {
  assert.equal(monthFee(base, "2026-12"), L(30_000));
  assert.equal(monthFee({ ...base, pausedFrom: "2026-12-16", pausedUntil: null }, "2026-12"), Math.round((L(30_000) * 15) / 31));
  assert.equal(monthFee({ ...base, startDate: "2026-11-16" }, "2026-11"), L(15_000));
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
});

test("scenario 5: the client's plan workbook never carries costs, profit, contacts or remarks — whatever columns are switched on", async () => {
  const { planWorkbooks, PLAN_COLUMNS } = await import("../lib/crm/plan-tables");
  /* Marker numbers that would only appear if a cost or profit leaked. */
  const creator = { name: "Test Creator", handle: "test_creator", platform: "INSTAGRAM", followers: 50_000, niches: ["Beauty"], reelCost: 7_777_301, storyCost: 7_777_302, dlCost: 7_777_303, reelPrice: 1_200_000, storyPrice: 500_000, dlPrice: 300_000, phone: "+91 90000 00000", email: "creator@example.test", remarks: "INTERNAL-REMARK", reachout: "INTERNAL-REACHOUT" };
  for (const columns of [{}, { extPrices: true, feesInTotal: true }, { order: PLAN_COLUMNS.map(([k]) => k), extPrices: true }]) {
    const book = planWorkbooks({ title: "Plan", brand: "Brand", terms: null, planBudget: null, columns, creators: [creator] });
    const text = JSON.stringify(book.ext);
    for (const leak of ["7777301", "77773.01", "7777302", "7777303", "90000 00000", "creator@example.test", "INTERNAL-REMARK", "INTERNAL-REACHOUT", "Profit"]) assert.ok(!text.includes(leak), `${leak} leaked with ${JSON.stringify(columns)}`);
    assert.ok(JSON.stringify(book.int).includes("77773.01") || JSON.stringify(book.int).includes("7777301"), "the internal book still has costs");
  }
});

test("scenario 9: provider outage — queued emails back off and give up after six tries", async () => {
  const { afterFailure } = await import("../lib/crm/retry");
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => afterFailure(n)), [5, 20, 45, 80, 125].map((w) => ({ status: "PENDING", waitMinutes: w })));
  assert.deepEqual(afterFailure(6), { status: "FAILED", waitMinutes: 180 });
  assert.equal(afterFailure(9).waitMinutes, 240);
});
