"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAuditLog } from "@/lib/audit";
import { toPaise, todayIst } from "@/lib/crm/catalog";
import { type ActionState, fail, isEmail, ok, text } from "@/lib/crm/form-state";
import { emailConfigured, sendNow } from "@/lib/crm/notify";
import { DEFAULT_HEADS, type Employee, type Line, type Slip, monthName, slipEmail, slipSheet } from "@/lib/crm/payroll";
import { syncPayrollSheet } from "@/lib/crm/payroll-sheet";
import { deleteSlip, getEmployee, getSlip, listEmployees, listSlips, markSlipSent, payrollSettings, saveEmployee, savePayrollSettings, saveSlip } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";
import { xlsxFormatted } from "@/lib/xlsx";

/**
 * Salary structures, slips and emailing them. Finance and owners, Genesis's
 * own people only (never an agency's).
 */

const BASE = "/admin/expenses/salaries";
const done = () => revalidatePath("/admin/expenses", "layout");
const isMonth = (v: string | null): v is string => Boolean(v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v));
const isDay = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

async function staff() {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  return viewer;
}

/** The fixed heads (earn.Basic …) and up to three of your own (earnHead.N / earnAmount.N). */
function readEarnings(form: FormData): Line[] | "bad" {
  const lines: Line[] = [];
  for (const head of DEFAULT_HEADS) {
    const raw = String(form.get(`earn.${head}`) ?? "").trim();
    const amount = raw === "" ? 0 : toPaise(raw);
    if (amount === null) return "bad";
    lines.push({ head, amount });
  }
  for (let i = 0; i < 3; i++) {
    const head = text(form, `earnHead.${i}`, 60);
    const raw = String(form.get(`earnAmount.${i}`) ?? "").trim();
    if (!head && !raw) continue;
    const amount = raw === "" ? 0 : toPaise(raw);
    if (!head || amount === null) return "bad";
    lines.push({ head, amount });
  }
  return lines;
}

const count = (form: FormData, name: string, max = 31) => {
  const n = Number(String(form.get(name) ?? "").trim() || 0);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 2) / 2 : null;
};

export async function saveEmployeeAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const name = text(form, "name", 120);
  if (!name) return fail("Add the person's name.");
  const email = text(form, "email", 200)?.toLowerCase() ?? null;
  if (email && !isEmail(email)) return fail("That email doesn't look right.");
  const joiningDate = text(form, "joiningDate", 10);
  if (joiningDate && !isDay(joiningDate)) return fail("Choose the joining date.");
  const earnings = readEarnings(form);
  if (earnings === "bad") return fail("Check the salary heads: a name and an amount in rupees each.");
  const id = text(form, "id", 60) ?? undefined;
  const saved = await saveEmployee({
    id,
    name,
    designation: text(form, "designation", 120) ?? undefined,
    location: text(form, "location", 120) ?? undefined,
    joiningDate: joiningDate ?? undefined,
    email: email ?? undefined,
    paidVia: text(form, "paidVia", 60) ?? "Bank transfer",
    earnings,
    active: form.get("active") !== "off",
  } satisfies Omit<Employee, "id"> & { id?: string });
  await recordAuditLog({ action: id ? "payroll.person_updated" : "payroll.person_added", entity: "payroll", entityId: saved.id, actorId: viewer.id });
  done();
  return ok(id ? `${name} saved.` : `${name} added. Make their slip from the month below.`);
}

/** Saves one person's slip for a month and keeps their salary row in Expenses in step. */
export async function saveSlipAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  const employeeId = text(form, "employeeId", 60);
  if (!isMonth(month) || month > todayIst().slice(0, 7) || !employeeId) return fail("Choose a month up to this one.");
  const employee = await getEmployee(employeeId);
  if (!employee) return fail("That person isn't in the salary list.");
  const earnings = readEarnings(form);
  if (earnings === "bad") return fail("Check the earnings: a name and an amount in rupees each.");
  const [halfDays, absences, paidLeave, sickLeave] = ["halfDays", "absences", "paidLeave", "sickLeave"].map((n) => count(form, n));
  if ([halfDays, absences, paidLeave, sickLeave].some((v) => v === null)) return fail("Days are numbers from 0 to 31.");
  const otherDeductions: Line[] = [];
  for (let i = 0; i < 2; i++) {
    const head = text(form, `dedHead.${i}`, 60);
    const raw = String(form.get(`dedAmount.${i}`) ?? "").trim();
    if (!head && !raw) continue;
    const amount = toPaise(raw);
    if (!head || amount === null) return fail("Other deductions need a name and an amount.");
    otherDeductions.push({ head, amount });
  }
  const working = String(form.get("workingDays") ?? "").trim();
  const paidOn = text(form, "paidOn", 10);
  const previous = await getSlip(month, employeeId);
  const slip: Slip = {
    ...previous,
    month,
    employeeId,
    person: { name: employee.name, designation: employee.designation, location: employee.location, joiningDate: employee.joiningDate, email: employee.email },
    earnings,
    halfDays: halfDays!,
    absences: absences!,
    otherDeductions,
    paidLeave: paidLeave!,
    sickLeave: sickLeave!,
    workingDays: working === "" ? undefined : (count(form, "workingDays") ?? undefined),
    paidVia: text(form, "paidVia", 60) ?? employee.paidVia ?? "Bank transfer",
    paidOn: isDay(paidOn) ? paidOn : undefined,
    at: new Date().toISOString(),
    by: viewer.email ?? viewer.id,
  };
  await saveSlip(slip, viewer.id);
  await recordAuditLog({ action: "payroll.slip_saved", entity: "payroll", entityId: `${month}:${employeeId}`, actorId: viewer.id });
  done();
  return ok(`${employee.name}'s ${monthName(month)} slip saved.`);
}

/** A slip for everyone active who hasn't one yet this month, from their structure, with no absences. */
export async function makeMonthSlips(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  if (!isMonth(month) || month > todayIst().slice(0, 7)) return fail("Choose a month up to this one.");
  const [people, have] = await Promise.all([listEmployees(), listSlips(month)]);
  const missing = people.filter((p) => p.active && !have.some((s) => s.employeeId === p.id));
  if (!missing.length) return ok(people.some((p) => p.active) ? "Everyone already has a slip this month." : "Add people first.");
  for (const p of missing) {
    await saveSlip(
      {
        month,
        employeeId: p.id,
        person: { name: p.name, designation: p.designation, location: p.location, joiningDate: p.joiningDate, email: p.email },
        earnings: p.earnings,
        halfDays: 0,
        absences: 0,
        otherDeductions: [],
        paidLeave: 0,
        sickLeave: 0,
        paidVia: p.paidVia ?? "Bank transfer",
        at: new Date().toISOString(),
        by: viewer.email ?? viewer.id,
      },
      viewer.id,
    );
  }
  await recordAuditLog({ action: "payroll.month_made", entity: "payroll", entityId: month, actorId: viewer.id, metadata: { slips: missing.length } });
  done();
  return ok(`${missing.length} slip${missing.length === 1 ? "" : "s"} made for ${monthName(month)}. Add half days and absences on each.`);
}

export async function deleteSlipAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  const employeeId = text(form, "employeeId", 60);
  if (!isMonth(month) || !employeeId) return fail("Nothing to delete.");
  await deleteSlip(month, employeeId);
  await recordAuditLog({ action: "payroll.slip_deleted", entity: "payroll", entityId: `${month}:${employeeId}`, actorId: viewer.id });
  done();
  redirect(`${BASE}?month=${month}`);
}

async function send(slip: Slip, cc: string[]) {
  const to = slip.person.email;
  if (!to) return false;
  const mail = slipEmail(slip);
  const file = xlsxFormatted([slipSheet(slip)]);
  await sendNow([to], mail.subject, mail.text, {
    cc: cc.filter((c) => c !== to),
    attachments: [{ filename: `Salary slip ${monthName(slip.month)} - ${slip.person.name}.xlsx`, content: Buffer.from(file) }],
  });
  await markSlipSent(slip, [to, ...cc]);
  return true;
}

/** Emails one person their slip (the Excel attached), copying whoever is set under "Also send to". */
export async function emailSlipAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  if (!emailConfigured()) return fail("Email isn't set up on this server.");
  const month = text(form, "month", 7);
  const employeeId = text(form, "employeeId", 60);
  const slip = isMonth(month) && employeeId ? await getSlip(month, employeeId) : null;
  if (!slip) return fail("Save the slip first.");
  /* Their email as it is now, in case it was added after the slip. */
  const current = await getEmployee(slip.employeeId);
  const withEmail = { ...slip, person: { ...slip.person, email: current?.email ?? slip.person.email } };
  if (!withEmail.person.email) return fail(`Add ${slip.person.name}'s email first.`);
  const { cc = [] } = await payrollSettings();
  try {
    await send(withEmail, cc);
  } catch (error) {
    return fail(`Not sent: ${String((error as Error).message).slice(0, 160)}`);
  }
  await recordAuditLog({ action: "payroll.slip_emailed", entity: "payroll", entityId: `${slip.month}:${slip.employeeId}`, actorId: viewer.id, metadata: { cc: cc.length } });
  done();
  return ok(`Sent to ${withEmail.person.email}${cc.length ? ` (copy to ${cc.join(", ")})` : ""}.`);
}

/** Emails every slip of the month that hasn't gone out yet. */
export async function emailMonthSlips(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  if (!emailConfigured()) return fail("Email isn't set up on this server.");
  const month = text(form, "month", 7);
  if (!isMonth(month)) return fail("Choose a month.");
  const [slips, people, { cc = [] }] = await Promise.all([listSlips(month), listEmployees(), payrollSettings()]);
  let sent = 0;
  const skipped: string[] = [];
  for (const slip of slips.filter((s) => !s.sentAt)) {
    const email = people.find((p) => p.id === slip.employeeId)?.email ?? slip.person.email;
    if (!email) {
      skipped.push(slip.person.name);
      continue;
    }
    try {
      await send({ ...slip, person: { ...slip.person, email } }, cc);
      sent++;
    } catch {
      skipped.push(slip.person.name);
    }
  }
  await recordAuditLog({ action: "payroll.month_emailed", entity: "payroll", entityId: month, actorId: viewer.id, metadata: { sent, skipped: skipped.length } });
  done();
  if (!sent && !skipped.length) return ok("Every slip this month has already gone out.");
  return ok(`${sent} slip${sent === 1 ? "" : "s"} sent.${skipped.length ? ` Not sent (no email or it failed): ${skipped.join(", ")}.` : ""}`);
}

/** Who gets a copy of every slip (an accountant, HR). */
export async function savePayrollCc(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const cc = [...new Set((text(form, "cc", 600) ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const bad = cc.find((e) => !isEmail(e));
  if (bad) return fail(`${bad} doesn't look like an email.`);
  if (cc.length > 5) return fail("Five people at most.");
  await savePayrollSettings({ cc });
  await recordAuditLog({ action: "payroll.cc_saved", entity: "payroll", actorId: viewer.id, metadata: { count: cc.length } });
  done();
  return ok(cc.length ? `Every slip will be copied to ${cc.join(", ")}.` : "No copies will be sent.");
}

export async function syncPayrollNow(): Promise<ActionState> {
  await staff();
  try {
    const r = await syncPayrollSheet({ force: true });
    if ("skipped" in r) return fail(`Not written: ${r.skipped}.`);
    done();
    return ok("Google Sheet updated.");
  } catch (error) {
    return fail(`Couldn't write the sheet: ${String((error as Error).message).slice(0, 200)}`);
  }
}
