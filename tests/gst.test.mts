/**
 * GENESIS'S GST BOOK (no database needed): the CA's March–June 2026 figures
 * come out exactly as the CA's workbook, CRM months fill in around them,
 * and the Excel export is a real workbook.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { type CrmMonth, GST_HISTORY, combineMonth, gstSheets, monthTab, monthsBetween, sumHeads, totals, zeroHeads } from "../lib/crm/gst-book";
import { xlsxFormatted } from "../lib/xlsx";

const EMPTY: CrmMonth = { taxable: 0, output: zeroHeads(), input: zeroHeads(), invoices: 0 };
const caRows = () => monthsBetween("2026-03", "2026-06").map((p) => combineMonth(p, EMPTY, undefined, "2026-12-21"));

test("the CA's summary, March to June 2026, to the rupee", () => {
  const rows = caRows();
  assert.deepEqual(rows.map((r) => r.taxable / 100), [160000, 290000, 300000, 309000]);
  assert.deepEqual(rows.map((r) => r.net.cgst / 100), [14400, 26100, 27000, 27810]);
  assert.deepEqual(rows.map((r) => (r.taxable + sumHeads(r.output)) / 100), [188800, 342200, 354000, 364620]);
  const t = totals(rows);
  assert.equal(t.taxable / 100, 1059000);
  assert.equal(t.output.cgst / 100, 95310);
  assert.equal(sumHeads(t.input), 0);
  assert.equal(sumHeads(t.net) / 100, 190620);
  assert.ok(rows.every((r) => r.source.output === "ca" && r.source.input === "ca"));
});

test("March's return: RCM, interest, late fees and cash ledger as the CA's tab", () => {
  const march = caRows()[0]!;
  assert.equal(march.ret.cgst.total / 100, 14990);
  assert.equal(march.ret.sgst.total / 100, 14996);
  assert.equal(march.ret.cgst.balance / 100, 14210);
  assert.equal(march.ret.sgst.balance / 100, 14210);
  assert.equal((march.ret.cgst.balance + march.ret.sgst.balance + march.ret.igst.balance) / 100, 28420);
  /* Other than RCM + RCM is the net payable. */
  assert.equal(march.ret.cgst.otherThanRcm + march.ret.cgst.rcm, march.net.cgst);
});

test("after June, a month comes from the CRM; this month is marked as so far", () => {
  const crm: CrmMonth = { taxable: 50000_00, output: { igst: 0, cgst: 4500_00, sgst: 4500_00 }, input: { igst: 0, cgst: 1000_00, sgst: 1000_00 }, invoices: 3 };
  const july = combineMonth("2026-07", crm, undefined, "2026-12-21");
  assert.equal(july.source.output, "crm");
  assert.equal(sumHeads(july.net) / 100, 7000);
  assert.equal(july.ret.cgst.balance / 100, 3500);
  assert.equal(july.partial, false);
  assert.equal(combineMonth("2026-12", crm, undefined, "2026-12-21").partial, true);
});

test("figures entered for a month win, part by part", () => {
  const crm: CrmMonth = { taxable: 100_00, output: { igst: 0, cgst: 9_00, sgst: 9_00 }, input: zeroHeads(), invoices: 1 };
  const row = combineMonth("2026-08", crm, { input: { igst: 0, cgst: 2_00, sgst: 2_00 } }, "2026-12-21");
  assert.equal(row.source.output, "crm");
  assert.equal(row.source.input, "ca");
  assert.equal(sumHeads(row.net) / 100, 14);
  /* An entry for a CA month keeps the CA's other parts. */
  const march = combineMonth("2026-03", EMPTY, { input: { igst: 0, cgst: 400_00, sgst: 400_00 } }, "2026-12-21");
  assert.equal(march.output.cgst, GST_HISTORY["2026-03"]!.output!.cgst);
  assert.equal(march.net.cgst / 100, 14000);
});

test("months and tab names", () => {
  assert.deepEqual(monthsBetween("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(monthsBetween("2026-05", "2026-04"), []);
  assert.equal(monthTab("2026-03"), "March 26");
});

test("the Excel export is a workbook with a Summary and a tab per month", () => {
  const sheets = gstSheets(caRows(), "2026-12-21");
  assert.deepEqual(sheets.map((s) => s.name), ["Summary", "March 26 GST Payable", "April 26 GST Payable", "May 26 GST Payable", "June 26 GST Payable"]);
  const file = xlsxFormatted(sheets);
  assert.equal(file.subarray(0, 2).toString(), "PK");
  const text = file.toString("latin1");
  assert.ok(text.includes("<f>SUM(C7:C10)</f><v>1059000</v>"), "taxable grand total is a live formula");
  assert.ok(text.includes("GENESIS EVENTS AND MEDIA GROUP"));
});
