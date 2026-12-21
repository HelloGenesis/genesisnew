import { NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { todayIst } from "@/lib/crm/catalog";
import { monthName, monthWorkbook, payrollBook, slipFigures, slipSheet } from "@/lib/crm/payroll";
import { listEmployees, listSlips } from "@/lib/crm/payroll-store";
import { can, getViewer, staffAccess } from "@/lib/crm/session";
import { isDatabaseConfigured } from "@/lib/db";
import { xlsxFormatted } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

/**
 * SALARY SLIPS AS EXCEL, laid out as Genesis's own slip. `?month=2026-10&person=<id>`
 * for one slip; `?month=2026-10` for the month (a Summary, then a tab per
 * person); `?all=1` for every month (a Summary, then a tab per month). The
 * per-day reference figures are never in it. Finance and owners only.
 */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (staffAccess(viewer) !== "granted" || !can(viewer, "finance") || viewer!.workspaceId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isDatabaseConfigured()) return NextResponse.json({ error: "No database" }, { status: 503 });
  const params = new URL(request.url).searchParams;
  const month = params.get("month");
  const person = params.get("person");
  const today = todayIst();
  /* The bank transfer file: one row a person, net pay, from their saved bank details. */
  if (params.get("format") === "bank" && month && /^\d{4}-\d{2}$/.test(month)) {
    const [slips, people] = await Promise.all([listSlips(month), listEmployees()]);
    if (!slips.length) return NextResponse.json({ error: "No slips this month" }, { status: 404 });
    const q = (v: string | number | undefined) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Name", "Account holder", "Account number", "IFSC", "UPI", "Amount", "Narration"].map(q).join(",")];
    for (const s of slips.sort((a, b) => a.person.name.localeCompare(b.person.name))) {
      const p = people.find((x) => x.id === s.employeeId);
      lines.push([s.person.name, p?.bank?.holder ?? s.person.name, p?.bank?.account ? `'${p.bank.account}` : "", p?.bank?.ifsc, p?.bank?.upi, (slipFigures(s).net / 100).toFixed(2), `Salary ${monthName(month)}`].map(q).join(","));
    }
    await recordAuditLog({ action: "payroll.bank_file", entity: "payroll", actorId: viewer!.id, metadata: { month } });
    const name = `Salary transfers ${monthName(month)}.csv`;
    return new NextResponse(`\ufeff${lines.join("\r\n")}\r\n`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  }
  let book;
  let name;
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const slips = await listSlips(month);
    const one = person ? slips.find((s) => s.employeeId === person) : null;
    if (person && !one) return NextResponse.json({ error: "No such slip" }, { status: 404 });
    if (!slips.length) return NextResponse.json({ error: "No slips this month" }, { status: 404 });
    book = one ? [slipSheet(one)] : monthWorkbook(month, slips, today);
    name = one ? `Salary slip ${monthName(month)} - ${one.person.name}` : `Genesis salaries ${monthName(month)}`;
  } else {
    const slips = await listSlips();
    if (!slips.length) return NextResponse.json({ error: "No slips yet" }, { status: 404 });
    book = payrollBook(slips, today);
    name = `Genesis salaries all months (${today})`;
  }
  await recordAuditLog({ action: "payroll.exported", entity: "payroll", actorId: viewer!.id, metadata: { month: month ?? "all", person: person ?? null } });
  return new NextResponse(new Uint8Array(xlsxFormatted(book)), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "")}.xlsx"; filename*=UTF-8''${encodeURIComponent(`${name}.xlsx`)}`, "Cache-Control": "no-store" },
  });
}
