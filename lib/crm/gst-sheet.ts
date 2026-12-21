import "server-only";

import { todayIst } from "./catalog";
import { gstSheets } from "./gst-book";
import { allGstPeriods, gstEntries, gstRows } from "./gst-summary";
import { writeBook } from "./sheet-book";

/**
 * THE GST BOOK, KEPT IN GOOGLE SHEETS (Genesis, 21 Dec 2026: "update a sheet
 * like this every time on google sheet"). "Genesis CRM · GST" in the company
 * Drive: a Summary tab laid out as the CA's, then one "<Month> GST Payable"
 * tab per month, every month from March 2026 to now. The job runner rebuilds
 * it each minute and writes only when something changed (a new invoice, an
 * expense, the CA's figures entered), so it is never more than a minute
 * behind. GST figures never go into the website's forms sheet, which more
 * people can open (lib/crm/sheet-book).
 */
export async function syncGstSheet({ force = false } = {}) {
  const entries = await gstEntries();
  const rows = await gstRows(await allGstPeriods(entries), entries);
  return writeBook({ key: "gst", name: "GST", book: gstSheets(rows, todayIst()), force });
}
