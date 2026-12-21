import { NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { todayIst } from "@/lib/crm/catalog";
import { gstSheets, monthTab } from "@/lib/crm/gst-book";
import { gstRows, gstSelection } from "@/lib/crm/gst-summary";
import { can, getViewer, staffAccess } from "@/lib/crm/session";
import { isDatabaseConfigured } from "@/lib/db";
import { xlsxFormatted } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

/**
 * GENESIS'S GST AS EXCEL, laid out as the CA's workbook: a Summary (output,
 * input, net payable, what the returns came to) and a "<Month> GST Payable"
 * tab per month. `?month=2026-03` for one month, `?from=2026-03&to=2026-06`
 * for several, `?all=1` (or nothing) for every month. Finance and owners;
 * Genesis's own books only, never an agency's.
 */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (staffAccess(viewer) !== "granted" || !can(viewer, "finance") || viewer!.workspaceId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isDatabaseConfigured()) return NextResponse.json({ error: "No database" }, { status: 503 });
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const pick = await gstSelection(params);
  if (!pick.periods.length) return NextResponse.json({ error: "No months to export" }, { status: 404 });
  const rows = await gstRows(pick.periods);
  const today = todayIst();
  const file = xlsxFormatted(gstSheets(rows, today));
  await recordAuditLog({ action: "gst.exported", entity: "gst", actorId: viewer!.id, metadata: { months: pick.periods.length, from: pick.periods[0], to: pick.periods.at(-1) } });
  const a = monthTab(pick.periods[0]!);
  const b = monthTab(pick.periods.at(-1)!);
  const name = `Genesis GST ${pick.all ? "all months" : a === b ? a : `${a} to ${b}`} (${today})`;
  return new NextResponse(new Uint8Array(file), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"`, "Cache-Control": "no-store" },
  });
}
