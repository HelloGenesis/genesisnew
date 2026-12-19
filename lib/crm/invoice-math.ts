/**
 * INVOICE ARITHMETIC, ON ITS OWN (no database), so it can be tested
 * (tests/invoice-math.test.mts) and every invoice adds up the same way.
 * All amounts in paise.
 */
export const GST_RATE = 18;

/** India's financial year (April to March) for a date: "2026-27". */
export function financialYear(d: Date) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}

/** Subtotal, discount (never more than the subtotal), GST 18% as CGST + SGST or IGST, and the total. */
export function invoiceTotals(lines: { qty: number; unitPaise: number }[], discountPaise: number, igst: boolean) {
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unitPaise, 0);
  const discount = Math.min(Math.max(0, discountPaise), subtotal);
  const taxable = subtotal - discount;
  const tax = Math.round((taxable * GST_RATE) / 100);
  const cgst = igst ? 0 : Math.round(tax / 2);
  const sgst = igst ? 0 : tax - cgst;
  return { subtotal, discount, taxable, cgst, sgst, igst: igst ? tax : 0, total: taxable + tax };
}
