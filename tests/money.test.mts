/**
 * THE MONEY MATHS (no database needed): invoice totals and GST, financial
 * years, rupee parsing and formatting, GSTIN states, brand-name matching.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { brandKey } from "../lib/crm/brand-name";
import { moneyIn, toPaise } from "../lib/crm/catalog";
import { stateFromGstin } from "../lib/crm/gst-states";
import { financialYear, invoiceTotals } from "../lib/crm/invoice-math";

test("CGST + SGST inside Maharashtra: 9% + 9%", () => {
  const t = invoiceTotals([{ qty: 4, unitPaise: 45_000_00 }], 0, false);
  assert.deepEqual(t, { subtotal: 180_000_00, discount: 0, taxable: 180_000_00, cgst: 16_200_00, sgst: 16_200_00, igst: 0, total: 212_400_00 });
});

test("IGST outside Maharashtra: 18%, no CGST/SGST", () => {
  const t = invoiceTotals([{ qty: 1, unitPaise: 100_000_00 }], 0, true);
  assert.equal(t.igst, 18_000_00);
  assert.equal(t.cgst + t.sgst, 0);
  assert.equal(t.total, 118_000_00);
});

test("odd paise: CGST and SGST always add up to the whole tax", () => {
  for (const unit of [1, 3, 7, 99, 12_345, 99_999]) {
    const t = invoiceTotals([{ qty: 1, unitPaise: unit }], 0, false);
    assert.equal(t.cgst + t.sgst, Math.round((unit * 18) / 100), `unit ${unit}`);
    assert.equal(t.total, t.taxable + t.cgst + t.sgst);
  }
});

test("discount: taken before GST, never negative, never more than the subtotal", () => {
  assert.equal(invoiceTotals([{ qty: 1, unitPaise: 10_000 }], 2_000, false).taxable, 8_000);
  assert.equal(invoiceTotals([{ qty: 1, unitPaise: 10_000 }], -500, false).discount, 0);
  const all = invoiceTotals([{ qty: 1, unitPaise: 10_000 }], 50_000, false);
  assert.equal(all.discount, 10_000);
  assert.equal(all.total, 0);
});

test("several lines add up", () => {
  const t = invoiceTotals([{ qty: 2, unitPaise: 1_000 }, { qty: 3, unitPaise: 500 }], 0, false);
  assert.equal(t.subtotal, 3_500);
});

test("financial year turns over on 1 April", () => {
  assert.equal(financialYear(new Date("2026-03-31T12:00:00Z")), "2025-26");
  assert.equal(financialYear(new Date("2026-04-01T00:00:00Z")), "2026-27");
  assert.equal(financialYear(new Date("2099-12-01T00:00:00Z")), "2099-00");
});

test("rupees typed in a form become paise", () => {
  assert.equal(toPaise("24,999"), 2_499_900);
  assert.equal(toPaise("₹ 24999.50"), 2_499_950);
  assert.equal(toPaise("0.1"), 10);
  assert.equal(toPaise(""), null);
  assert.equal(toPaise("-5"), null);
  assert.equal(toPaise("abc"), null);
});

test("money shows in the right currency", () => {
  assert.equal(moneyIn(212_400_00, "INR", true), "₹2,12,400.00");
  assert.equal(moneyIn(null), "—");
  assert.match(moneyIn(120_050, "USD"), /^\$1,200\.50$/);
});

test("GSTIN's first two digits give the state", () => {
  assert.equal(stateFromGstin("27ABCDE1234F1Z5"), "Maharashtra");
  assert.equal(stateFromGstin(""), undefined);
  assert.equal(stateFromGstin(null), undefined);
});

test("brand names match however they're written", () => {
  assert.equal(brandKey("Aditya Birla Sun Life Insurance Co. Ltd."), brandKey("aditya birla sun life insurance"));
  assert.equal(brandKey("Bloom & Co Pvt. Ltd"), brandKey("Bloom and Co"));
  assert.notEqual(brandKey("Aditya Birla Health Insurance"), brandKey("Aditya Birla Sun Life Insurance"));
  assert.equal(brandKey("  "), "");
});
