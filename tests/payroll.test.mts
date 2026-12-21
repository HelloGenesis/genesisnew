/**
 * SALARY SLIPS (no database needed): the working matches Genesis's own
 * October 2024 slip to the paisa, the amount in words, and the exports
 * never carry the per-day reference figures.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { type Slip, financialYear, monthWorkbook, payrollBook, professionalTax, rupeesInWords, slipFigures, slipSheet } from "../lib/crm/payroll";
import { xlsxFormatted } from "../lib/xlsx";

const rs = (n: number) => Math.round(n * 100);
const october: Slip = {
  month: "2024-10",
  employeeId: "e1",
  person: { name: "Ayaan Shaikh", designation: "Influencer Marketing Executive", location: "Mumbai", joiningDate: "2024-01-24" },
  earnings: [
    { head: "Basic", amount: rs(13000) },
    { head: "HRA", amount: rs(1000) },
    { head: "Conveyance", amount: rs(1000) },
    { head: "Special Pay", amount: rs(1000) },
    { head: "Performance Incentive", amount: 0 },
  ],
  halfDays: 3,
  absences: 12,
  otherDeductions: [],
  paidLeave: 0,
  sickLeave: 0,
  paidVia: "Bank Transfer",
};

test("the October 2024 slip, as Genesis's sheet", () => {
  const f = slipFigures(october);
  assert.equal(f.gross, rs(16000));
  assert.equal(f.days, 31);
  assert.equal(f.halfDayCut, rs(774.19));
  assert.equal(f.absenceCut, rs(6193.55));
  assert.equal(f.totalDeductions, rs(6967.74));
  assert.equal(f.net, rs(9032));
  assert.equal(f.workingDays, 19);
  assert.deepEqual(f.deductions.map((d) => d.head), ["Half Day (3)", "Unexcused Absence (12)"]);
  /* The reference figures in the sheet's margin. */
  assert.equal((f.perDay30 / 100).toFixed(4), "533.3333");
  assert.equal((f.perDay31 / 100).toFixed(4), "516.1290");
  assert.equal((f.perHalfDay / 100).toFixed(4), "258.0645");
});

test("a 30-day month uses ÷ 30", () => {
  const f = slipFigures({ ...october, month: "2024-11", halfDays: 0, absences: 1 });
  assert.equal(f.absenceCut, rs(533.33));
  assert.equal(f.workingDays, 29);
});

test("amount in words, lakh and crore", () => {
  assert.equal(rupeesInWords(rs(9032)), "Nine Thousand Thirty Two Rupees Only");
  assert.equal(rupeesInWords(rs(125000)), "One Lakh Twenty Five Thousand Rupees Only");
  assert.equal(rupeesInWords(rs(10500007)), "One Crore Five Lakh Seven Rupees Only");
  assert.equal(rupeesInWords(0), "Zero Rupees Only");
});

test("exports never carry the per-day reference", () => {
  const all = JSON.stringify([slipSheet(october), ...monthWorkbook("2024-10", [october], "2026-12-21"), ...payrollBook([october], "2026-12-21")]);
  assert.ok(!/per day|per half day|533\.33|516\.12|258\.06/i.test(all), "no per-day figures in any export");
  assert.ok(all.includes("Nine Thousand Thirty Two Rupees Only"));
  assert.ok(all.includes("This payslip is computer generated"));
});

test("a month's workbook: Summary, then one tab per person", () => {
  const second: Slip = { ...october, employeeId: "e2", person: { ...october.person, name: "Tanvi Rao" }, halfDays: 0, absences: 0 };
  const book = monthWorkbook("2024-10", [second, october], "2026-12-21");
  assert.deepEqual(book.map((s) => s.name), ["Summary", "Ayaan Shaikh", "Tanvi Rao"]);
  const file = xlsxFormatted(book);
  assert.equal(file.subarray(0, 2).toString(), "PK");
});

test("PF on the Basic earned, capped at ₹15,000; the employer pays the same", () => {
  const full = slipFigures({ ...october, halfDays: 0, absences: 0, earnings: [{ head: "Basic", amount: rs(20000) }, { head: "HRA", amount: rs(8000) }], statutory: { pf: true } });
  assert.equal(full.pf, rs(1800));
  assert.equal(full.employerPf, rs(1800));
  const uncapped = slipFigures({ ...october, halfDays: 0, absences: 0, earnings: [{ head: "Basic", amount: rs(20000) }], statutory: { pf: true, pfCap: false } });
  assert.equal(uncapped.pf, rs(2400));
  /* October's 12 absences and 3 half days: Basic earned is 13,000 × 9,032.26/16,000. */
  assert.equal(slipFigures({ ...october, statutory: { pf: true } }).pf, rs(881));
});

test("ESI only up to ₹21,000 gross, rounded up; employer 3.25%", () => {
  const f = slipFigures({ ...october, halfDays: 0, absences: 0, statutory: { esi: true } });
  assert.equal(f.esi, rs(120));
  assert.equal(f.employerEsi, rs(520));
  const over = slipFigures({ ...october, halfDays: 0, absences: 0, earnings: [{ head: "Basic", amount: rs(22000) }], statutory: { esi: true } });
  assert.equal(over.esi, 0);
});

test("Maharashtra professional tax", () => {
  assert.equal(professionalTax(rs(7500), "M", "2026-10"), 0);
  assert.equal(professionalTax(rs(9000), "M", "2026-10"), rs(175));
  assert.equal(professionalTax(rs(16000), "M", "2026-10"), rs(200));
  assert.equal(professionalTax(rs(16000), "M", "2027-02"), rs(300));
  assert.equal(professionalTax(rs(24000), "F", "2026-10"), 0);
  assert.equal(professionalTax(rs(30000), "F", "2026-10"), rs(200));
});

test("advance recovery and reimbursements: net = earnings + claims − deductions", () => {
  const f = slipFigures({ ...october, halfDays: 0, absences: 0, advance: rs(2000), reimbursements: [{ head: "Cab to shoot", amount: rs(650) }], statutory: { pt: true, tds: rs(500), sex: "M" } });
  assert.equal(f.gross, rs(16000));
  assert.equal(f.totalEarnings, rs(16650));
  assert.deepEqual(f.deductions.map((d) => d.head), ["Professional Tax", "TDS", "Advance recovery"]);
  assert.equal(f.net, rs(16650 - 200 - 500 - 2000));
  assert.equal(f.cost, rs(16650));
});

test("financial year", () => {
  assert.deepEqual(financialYear("2026-10"), { from: "2026-04", to: "2027-03", label: "FY 2026-27" });
  assert.equal(financialYear("2027-02").from, "2026-04");
});
