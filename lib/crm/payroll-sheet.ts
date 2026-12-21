import "server-only";

import { todayIst } from "./catalog";
import { payrollBook } from "./payroll";
import { listSlips } from "./payroll-store";
import { writeBook } from "./sheet-book";

/**
 * THE SALARY SLIPS, KEPT IN GOOGLE SHEETS (Genesis, 21 Dec 2026: "a Google
 * Sheet that is properly maintained with summary"). "Genesis CRM · Salaries":
 * a Summary of every slip, month by month with totals, then one tab per month
 * with each person's slip laid out as Genesis's own. Rewritten within a minute
 * of a slip being made, changed or emailed. The per-day reference figures are
 * never written (lib/crm/payroll).
 */
export async function syncPayrollSheet({ force = false } = {}) {
  const slips = await listSlips();
  if (!slips.length) return { skipped: "No salary slips yet" };
  return writeBook({ key: "salaries", name: "Salaries", book: payrollBook(slips, todayIst()), force });
}
