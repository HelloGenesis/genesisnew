import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { BOOK_COOKIE } from "@/lib/crm/finance-book";
import { financeReports } from "@/lib/crm/finance-reports";
import { can, getViewer, staffAccess } from "@/lib/crm/session";

export const dynamic = "force-dynamic";

const cell = (v: string | number) => {
  const s = String(v);
  /* Quote everything; neutralise formulas a spreadsheet would run. */
  return `"${(/^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** One Finance report as CSV, finance and owners only. */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (staffAccess(viewer) !== "granted" || !can(viewer, "finance") || viewer!.workspaceId) return new NextResponse("Not found", { status: 404 });
  const key = new URL(request.url).searchParams.get("r");
  const demo = (await cookies()).get(BOOK_COOKIE)?.value === "demo";
  const report = (await financeReports(demo)).find((r) => r.key === key);
  if (!report) return new NextResponse("Not found", { status: 404 });
  const body = [report.head, ...report.rows].map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(`﻿${body}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${report.key}${demo ? "-demo" : ""}.csv"`, "Cache-Control": "private, no-store" } });
}
