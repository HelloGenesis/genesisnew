import assert from "node:assert/strict";
import { test } from "node:test";

import { type CalcAccount, type CalcDue, type CalcEntry, addDays, canPay, cashOn, dayInMonth, groupDues, outstanding, project, splitExactly, statusAfter } from "../lib/crm/finance-calc";

/* The brief's acceptance cases, fictional figures, frozen on 21 Dec 2026. */
const TODAY = "2026-12-21";
const WEEK = addDays(TODAY, 7);
const L = (rupees: number) => rupees * 100;

const accounts: CalcAccount[] = [{ id: "bank", openingPaise: L(200_000), openingDate: "2026-12-01", division: "MEDIA" }];
const due = (id: string, direction: "IN" | "OUT", kind: string, rupees: number, dueDate: string, extra: Partial<CalcDue> = {}): CalcDue => ({ id, direction, kind, title: id, division: "MEDIA", dueDate, amountPaise: L(rupees), status: "OPEN", ...extra });
const base: CalcDue[] = [
  due("salaries", "OUT", "SALARY", 60_000, "2026-12-24"),
  due("salary-2", "OUT", "SALARY", 60_000, "2026-12-24"),
  due("rent", "OUT", "RENT", 35_000, "2026-12-26"),
  due("creator", "OUT", "CREATOR", 40_000, "2026-12-27"),
  due("software", "OUT", "SOFTWARE", 10_000, "2026-12-28"),
];

test("1. ₹2,00,000 cash, ₹2,05,000 due this week: projected −₹5,000, gap ₹5,000", () => {
  const p = project({ accounts, entries: [], dues: base, today: TODAY, until: WEEK, withCollections: false });
  assert.equal(p.cash, L(200_000));
  assert.equal(p.commitments, L(205_000));
  assert.equal(p.projected, L(-5_000));
  assert.equal(p.gap, L(5_000));
  assert.equal(p.firstShortfall?.day, "2026-12-28");
});

const invoice = due("invoice", "IN", "CLIENT", 80_000, "2026-12-31", { expectedDate: "2026-12-26" });
const received: CalcEntry = { id: "r1", accountId: "bank", date: TODAY, direction: "IN", amountPaise: L(30_000), dueId: "invoice", division: "MEDIA" };

test("2. an ₹80,000 invoice expected this week; ₹30,000 received", () => {
  const dues = [...base, invoice];
  const before = project({ accounts, entries: [], dues, today: TODAY, until: WEEK, withCollections: true });
  assert.equal(before.cash, L(200_000), "an unpaid invoice is not cash");
  assert.equal(before.projected, L(75_000));
  const after = project({ accounts, entries: [received], dues, today: TODAY, until: WEEK, withCollections: true });
  assert.equal(after.cash, L(230_000));
  assert.equal(outstanding(dues, [received], TODAY).find((d) => d.id === "invoice")!.left, L(50_000));
  assert.equal(after.projected, L(75_000));
});

test("3. ₹25,000 paid toward one ₹60,000 salary", () => {
  const paid: CalcEntry = { id: "p1", accountId: "bank", date: TODAY, direction: "OUT", amountPaise: L(25_000), dueId: "salaries", division: "MEDIA" };
  const entries = [received, paid];
  const dues = [...base, invoice];
  const rows = outstanding(dues, entries, TODAY);
  assert.equal(rows.find((d) => d.id === "salaries")!.left, L(35_000));
  assert.equal(rows.filter((d) => d.kind === "SALARY").reduce((n, d) => n + d.left, 0), L(95_000));
  const p = project({ accounts, entries, dues, today: TODAY, until: WEEK, withCollections: false });
  assert.equal(p.cash, L(205_000));
  assert.equal(p.commitments, L(180_000));
  assert.equal(p.projected, L(25_000));
  assert.equal(statusAfter(L(60_000), L(25_000), "OPEN"), "PARTIAL");
  /* Paying the rest is fine; a rupee more is refused. */
  assert.equal(canPay({ amountPaise: L(60_000), status: "PARTIAL" }, L(25_000), L(35_000)), null);
  assert.match(canPay({ amountPaise: L(60_000), status: "PARTIAL" }, L(25_000), L(35_001)) ?? "", /more than/);
});

test("a reversal undoes a payment without editing it", () => {
  const pay: CalcEntry = { id: "p", accountId: "bank", date: TODAY, direction: "OUT", amountPaise: L(10_000), dueId: "rent", division: "MEDIA" };
  const back: CalcEntry = { ...pay, id: "rev", direction: "IN" };
  assert.equal(cashOn(accounts, [pay, back], TODAY), L(200_000));
  assert.equal(outstanding(base, [pay, back], TODAY).find((d) => d.id === "rent")!.left, L(35_000));
});

test("a transfer between accounts cancels out in total cash", () => {
  const two: CalcAccount[] = [...accounts, { id: "petty", openingPaise: 0, openingDate: "2026-12-01", division: "SHARED" }];
  const out: CalcEntry = { id: "t1", accountId: "bank", date: TODAY, direction: "OUT", amountPaise: L(5_000), division: "MEDIA", transferId: "t" };
  const inn: CalcEntry = { id: "t2", accountId: "petty", date: TODAY, direction: "IN", amountPaise: L(5_000), division: "SHARED", transferId: "t" };
  assert.equal(cashOn(two, [out, inn], TODAY), L(200_000));
});

test("entries before an account's opening date don't count", () => {
  const old: CalcEntry = { id: "o", accountId: "bank", date: "2026-11-30", direction: "OUT", amountPaise: L(1_000), division: "MEDIA" };
  assert.equal(cashOn(accounts, [old], TODAY), L(200_000));
});

test("an overdue invoice with no promised date is never assumed in", () => {
  const late = due("late", "IN", "CLIENT", 50_000, "2026-12-01");
  const p = project({ accounts, entries: [], dues: [late], today: TODAY, until: WEEK, withCollections: true });
  assert.equal(p.expected, 0);
  assert.equal(p.overdueReceivable, L(50_000));
});

test("cancelled and paid dues leave nothing outstanding; overdue is counted once", () => {
  const rows = outstanding([due("x", "OUT", "RENT", 100, "2026-12-01"), due("y", "OUT", "RENT", 100, "2026-12-01", { status: "CANCELLED" })], [], TODAY);
  assert.deepEqual(rows.map((r) => [r.left, r.overdue]), [[L(100), true], [0, false]]);
  const g = groupDues(outstanding(base, [], TODAY), TODAY);
  assert.equal(g.week.length, 5);
});

test("monthly items land on the right day at month end", () => {
  assert.equal(dayInMonth("2027-02", 31), "2027-02-28");
  assert.equal(dayInMonth("2028-02", 30), "2028-02-29");
  assert.equal(dayInMonth("2026-11", 31), "2026-11-30");
  assert.equal(dayInMonth("2026-12", 5), "2026-12-05");
});

test("a shared cost split across businesses adds up to exactly the whole", () => {
  const parts = splitExactly(L(1_000) + 1, [{ division: "MEDIA", percent: 1 }, { division: "ESTATE", percent: 1 }, { division: "COWORKING", percent: 1 }]);
  assert.equal(parts.reduce((n, p) => n + p.paise, 0), L(1_000) + 1);
});
