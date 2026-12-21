"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAuditLog } from "@/lib/audit";
import { toPaise, todayIst } from "@/lib/crm/catalog";
import { type ActionState, fail, isEmail, ok, text } from "@/lib/crm/form-state";
import { emailConfigured, sendNow } from "@/lib/crm/notify";
import { DEFAULT_HEADS, type Employee, type Line, type Sex, type Slip, type Statutory, monthName, slipEmail, slipSheet, sumLines } from "@/lib/crm/payroll";
import { syncPayrollSheet } from "@/lib/crm/payroll-sheet";
import {
  type ClaimStatus,
  advanceBalance,
  deleteAdvance,
  deleteClaim,
  deleteSlip,
  getClaim,
  getEmployee,
  getRun,
  getSlip,
  listAdvances,
  listClaims,
  listEmployees,
  listSlips,
  markRunPaid,
  markSlipSent,
  payrollSettings,
  saveAdvance,
  saveClaim,
  saveEmployee,
  savePayrollSettings,
  saveRun,
  saveSlip,
  settleClaims,
} from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";
import { xlsxFormatted } from "@/lib/xlsx";

/**
 * Salary structures, slips, the month's payroll run, advances, reimbursement
 * claims and emailing slips. Finance and owners, Genesis's own people only
 * (never an agency's).
 */

const done = () => revalidatePath("/admin/expenses", "layout");
const isMonth = (v: string | null): v is string => Boolean(v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v));
const isDay = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
const upToNow = (month: string) => month <= todayIst().slice(0, 7);
const rupees = (form: FormData, name: string) => {
  const raw = String(form.get(name) ?? "").trim();
  return raw === "" ? 0 : toPaise(raw);
};
const on = (form: FormData, name: string) => form.get(name) === "on";

async function staff() {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  return viewer;
}

/** A month whose run is approved or paid is locked until it's reopened. */
async function locked(month: string) {
  const run = await getRun(month);
  return run.status !== "draft" ? `${monthName(month)}'s payroll is ${run.status}. Reopen it to change slips.` : null;
}

/** The fixed heads (earn.Basic …) and up to three of your own (earnHead.N / earnAmount.N). */
function readEarnings(form: FormData): Line[] | "bad" {
  const lines: Line[] = [];
  for (const head of DEFAULT_HEADS) {
    const amount = rupees(form, `earn.${head}`);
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

function readStatutory(form: FormData): Statutory | "bad" {
  const tds = rupees(form, "tds");
  if (tds === null) return "bad";
  return { pf: on(form, "pf"), pfCap: !on(form, "pfFull"), esi: on(form, "esi"), pt: on(form, "pt"), tds };
}

const count = (form: FormData, name: string, max = 31) => {
  const n = Number(String(form.get(name) ?? "").trim() || 0);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 2) / 2 : null;
};

const personOf = (e: Employee): Slip["person"] => ({ name: e.name, designation: e.designation, location: e.location, joiningDate: e.joiningDate, email: e.email, sex: e.sex, pan: e.pan, uan: e.uan });

/* --- People ----------------------------------------------------------------- */

export async function saveEmployeeAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const name = text(form, "name", 120);
  if (!name) return fail("Add the person's name.");
  const email = text(form, "email", 200)?.toLowerCase() ?? null;
  if (email && !isEmail(email)) return fail("That email doesn't look right.");
  const joiningDate = text(form, "joiningDate", 10);
  if (joiningDate && !isDay(joiningDate)) return fail("Choose the joining date.");
  const exitDate = text(form, "exitDate", 10);
  if (exitDate && !isDay(exitDate)) return fail("Choose the last working day.");
  const earnings = readEarnings(form);
  if (earnings === "bad") return fail("Check the salary heads: a name and an amount in rupees each.");
  const statutory = readStatutory(form);
  if (statutory === "bad") return fail("TDS is an amount in rupees.");
  const ifsc = text(form, "ifsc", 11)?.toUpperCase() ?? null;
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return fail("An IFSC is 11 characters, like HDFC0001234.");
  const account = text(form, "account", 20)?.replace(/\s/g, "") ?? null;
  if (account && !/^\d{6,18}$/.test(account)) return fail("The account number is 6 to 18 digits.");
  const pan = text(form, "pan", 10)?.toUpperCase() ?? null;
  if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) return fail("A PAN is 10 characters, like ABCDE1234F.");
  const paidLeave = count(form, "leavePaid", 60);
  const sickLeave = count(form, "leaveSick", 60);
  if (paidLeave === null || sickLeave === null) return fail("Leave a year is a number of days.");
  const sex = text(form, "sex", 1);

  const id = text(form, "id", 60) ?? undefined;
  const before = id ? await getEmployee(id) : null;
  const gross = sumLines(earnings);
  const revisions = [...(before?.revisions ?? [])];
  if (before && sumLines(before.earnings) !== gross) {
    revisions.unshift({ from: todayIst().slice(0, 7), before: sumLines(before.earnings), after: gross, at: new Date().toISOString(), by: viewer.email ?? viewer.id, note: text(form, "revisionNote", 200) ?? undefined });
  }
  const saved = await saveEmployee({
    id,
    name,
    designation: text(form, "designation", 120) ?? undefined,
    department: text(form, "department", 80) ?? undefined,
    location: text(form, "location", 120) ?? undefined,
    joiningDate: joiningDate ?? undefined,
    exitDate: exitDate ?? undefined,
    email: email ?? undefined,
    phone: text(form, "phone", 20) ?? undefined,
    sex: sex === "F" || sex === "M" ? (sex as Sex) : undefined,
    pan: pan ?? undefined,
    uan: text(form, "uan", 12) ?? undefined,
    paidVia: text(form, "paidVia", 60) ?? "Bank transfer",
    bank: { holder: text(form, "holder", 120) ?? undefined, account: account ?? undefined, ifsc: ifsc ?? undefined, upi: text(form, "upi", 80) ?? undefined },
    earnings,
    statutory,
    leave: { paid: paidLeave, sick: sickLeave },
    revisions: revisions.slice(0, 30),
    active: form.get("active") !== "off" && !exitDate,
  } satisfies Omit<Employee, "id"> & { id?: string });
  await recordAuditLog({ action: id ? "payroll.person_updated" : "payroll.person_added", entity: "payroll", entityId: saved.id, actorId: viewer.id });
  done();
  if (!id) redirect(`/admin/expenses/salaries/person/${saved.id}?note=${encodeURIComponent(`${name} added.`)}`);
  return ok(before && sumLines(before.earnings) !== gross ? `${name} saved. Salary revision noted from ${monthName(todayIst().slice(0, 7))}.` : `${name} saved.`);
}

/* --- Slips ------------------------------------------------------------------ */

/** A new slip for a person and month, from their structure: their advance recovery and approved claims included. */
async function freshSlip(e: Employee, month: string, actor: string): Promise<Slip> {
  const [advances, slips, claims] = await Promise.all([listAdvances(e.id), listSlips(), listClaims({ employeeId: e.id, status: ["approved"] }).then((cs) => cs.filter((c) => c.via !== "direct" && c.paidBy !== "company"))]);
  return {
    month,
    employeeId: e.id,
    person: personOf(e),
    earnings: e.earnings,
    halfDays: 0,
    absences: 0,
    statutory: { ...(e.statutory ?? {}), sex: e.sex },
    advance: advanceBalance(advances, slips, e.id, month).suggested,
    reimbursements: claims.map((c) => ({ head: c.what, amount: c.amount, claimId: c.id })),
    otherDeductions: [],
    paidLeave: 0,
    sickLeave: 0,
    paidVia: e.paidVia ?? "Bank transfer",
    at: new Date().toISOString(),
    by: actor,
  };
}

/** Saves one person's slip for a month and keeps their salary row in Expenses in step. */
export async function saveSlipAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  const employeeId = text(form, "employeeId", 60);
  if (!isMonth(month) || !upToNow(month) || !employeeId) return fail("Choose a month up to this one.");
  const lock = await locked(month);
  if (lock) return fail(lock);
  const employee = await getEmployee(employeeId);
  if (!employee) return fail("That person isn't in the salary list.");
  const earnings = readEarnings(form);
  if (earnings === "bad") return fail("Check the earnings: a name and an amount in rupees each.");
  const statutory = readStatutory(form);
  if (statutory === "bad") return fail("TDS is an amount in rupees.");
  const [halfDays, absences, paidLeave, sickLeave] = ["halfDays", "absences", "paidLeave", "sickLeave"].map((n) => count(form, n));
  if ([halfDays, absences, paidLeave, sickLeave].some((v) => v === null)) return fail("Days are numbers from 0 to 31.");
  const advance = rupees(form, "advance");
  if (advance === null) return fail("Advance recovery is an amount in rupees.");
  const [advances, slips] = await Promise.all([listAdvances(employeeId), listSlips()]);
  const owed = advanceBalance(advances, slips, employeeId, month).balance;
  if (advance > owed) return fail(`Only ${(owed / 100).toLocaleString("en-IN")} is left to recover on advances.`);
  const otherDeductions: Line[] = [];
  for (let i = 0; i < 2; i++) {
    const head = text(form, `dedHead.${i}`, 60);
    const raw = String(form.get(`dedAmount.${i}`) ?? "").trim();
    if (!head && !raw) continue;
    const amount = toPaise(raw);
    if (!head || amount === null) return fail("Other deductions need a name and an amount.");
    otherDeductions.push({ head, amount });
  }
  /* Claims ticked to pay with this salary: approved ones, or ones already on it. */
  const ticked = form.getAll("claim").map(String);
  const claims = (await listClaims({ employeeId })).filter((c) => ticked.includes(c.id) && c.via !== "direct" && c.paidBy !== "company" && (c.status === "approved" || (c.status === "paid" && c.month === month)));
  const working = String(form.get("workingDays") ?? "").trim();
  const paidOn = text(form, "paidOn", 10);
  const previous = await getSlip(month, employeeId);
  const slip: Slip = {
    ...previous,
    month,
    employeeId,
    person: personOf(employee),
    earnings,
    halfDays: halfDays!,
    absences: absences!,
    statutory: { ...statutory, sex: employee.sex },
    advance,
    reimbursements: claims.map((c) => ({ head: c.what, amount: c.amount, claimId: c.id })),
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
  await settleClaims(employeeId, month, claims.map((c) => c.id));
  await recordAuditLog({ action: "payroll.slip_saved", entity: "payroll", entityId: `${month}:${employeeId}`, actorId: viewer.id });
  done();
  return ok(`${employee.name}'s ${monthName(month)} slip saved.`);
}

/** A slip for everyone on the payroll who hasn't one yet this month, from their structure. */
export async function makeMonthSlips(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  if (!isMonth(month) || !upToNow(month)) return fail("Choose a month up to this one.");
  const lock = await locked(month);
  if (lock) return fail(lock);
  const [people, have] = await Promise.all([listEmployees(), listSlips(month)]);
  const missing = people.filter((p) => p.active && !have.some((s) => s.employeeId === p.id));
  if (!missing.length) return ok(people.some((p) => p.active) ? "Everyone already has a slip this month." : "Add people first.");
  for (const p of missing) {
    const slip = await freshSlip(p, month, viewer.email ?? viewer.id);
    await saveSlip(slip, viewer.id);
    await settleClaims(p.id, month, (slip.reimbursements ?? []).map((r) => r.claimId!).filter(Boolean));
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
  const lock = await locked(month);
  if (lock) return fail(lock);
  await deleteSlip(month, employeeId);
  await recordAuditLog({ action: "payroll.slip_deleted", entity: "payroll", entityId: `${month}:${employeeId}`, actorId: viewer.id });
  done();
  redirect(`/admin/expenses/salaries?month=${month}`);
}

/* --- The month's run ---------------------------------------------------------- */

export async function approveRun(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  if (!isMonth(month)) return fail("Choose a month.");
  const [run, slips] = await Promise.all([getRun(month), listSlips(month)]);
  if (!slips.length) return fail("Make the slips first.");
  if (run.status !== "draft") return fail(`Already ${run.status}.`);
  await saveRun({ ...run, status: "approved", approvedAt: new Date().toISOString(), approvedBy: viewer.email ?? viewer.id });
  await recordAuditLog({ action: "payroll.run_approved", entity: "payroll", entityId: month, actorId: viewer.id, metadata: { slips: slips.length } });
  done();
  return ok(`${monthName(month)} approved: slips are locked. Pay from the bank file, then mark it paid.`);
}

export async function markRunPaidAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  const paidOn = text(form, "paidOn", 10);
  if (!isMonth(month) || !isDay(paidOn)) return fail("Choose the date salaries went out.");
  const run = await getRun(month);
  if (run.status === "draft") return fail("Approve the payroll first.");
  await markRunPaid(month, paidOn);
  await saveRun({ ...run, status: "paid", paidOn, paidAt: new Date().toISOString(), paidBy: viewer.email ?? viewer.id });
  await recordAuditLog({ action: "payroll.run_paid", entity: "payroll", entityId: month, actorId: viewer.id, metadata: { paidOn } });
  done();
  return ok(`${monthName(month)} marked paid on ${paidOn}.`);
}

export async function reopenRun(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const month = text(form, "month", 7);
  if (!isMonth(month)) return fail("Choose a month.");
  const run = await getRun(month);
  await saveRun({ month, status: "draft" });
  await recordAuditLog({ action: "payroll.run_reopened", entity: "payroll", entityId: month, actorId: viewer.id, metadata: { was: run.status } });
  done();
  return ok(`${monthName(month)} reopened: slips can be changed.`);
}

/* --- Advances ------------------------------------------------------------------ */

export async function addAdvanceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const employeeId = text(form, "employeeId", 60);
  const employee = employeeId ? await getEmployee(employeeId) : null;
  if (!employee) return fail("Choose the person.");
  const amount = toPaise(form.get("amount"));
  const monthly = rupees(form, "monthly");
  const date = text(form, "date", 10);
  if (!amount) return fail("Enter the amount given.");
  if (monthly === null || monthly > amount) return fail("The monthly recovery is at most the amount.");
  if (!isDay(date)) return fail("Choose the date it was given.");
  await saveAdvance({ employeeId: employee.id, date, amount, monthly: monthly || amount, note: text(form, "note", 200) ?? undefined, at: new Date().toISOString(), by: viewer.email ?? viewer.id });
  await recordAuditLog({ action: "payroll.advance_added", entity: "payroll", entityId: employee.id, actorId: viewer.id });
  done();
  return ok(`Advance noted. It comes off ${employee.name}'s next slips${monthly && monthly < amount ? ` at ${(monthly / 100).toLocaleString("en-IN")} a month` : ""}.`);
}

export async function deleteAdvanceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const id = text(form, "id", 60);
  if (!id) return fail("Nothing to delete.");
  await deleteAdvance(id);
  await recordAuditLog({ action: "payroll.advance_deleted", entity: "payroll", entityId: id, actorId: viewer.id });
  done();
  return ok("Advance removed.");
}

/* --- Reimbursement claims --------------------------------------------------------- */

export async function addClaimAction(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const employeeId = text(form, "employeeId", 60);
  const employee = employeeId ? await getEmployee(employeeId) : null;
  if (!employee) return fail("Choose the person.");
  const what = text(form, "what", 120);
  const amount = toPaise(form.get("amount"));
  const date = text(form, "date", 10);
  if (!what) return fail("Say what it was for.");
  if (!amount) return fail("Enter the amount.");
  if (!isDay(date)) return fail("Choose the date.");
  const status: ClaimStatus = on(form, "approve") ? "approved" : "pending";
  await saveClaim({ employeeId: employee.id, what, amount, date, category: text(form, "category", 40) ?? undefined, status, note: text(form, "note", 300) ?? undefined, at: new Date().toISOString(), by: viewer.email ?? viewer.id, decidedBy: status === "approved" ? (viewer.email ?? viewer.id) : undefined });
  await recordAuditLog({ action: "payroll.claim_added", entity: "payroll", entityId: employee.id, actorId: viewer.id });
  done();
  return ok(status === "approved" ? `Claim approved. It's paid with ${employee.name}'s next slip.` : "Claim added for approval.");
}

export async function decideClaim(_: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await staff();
  const id = text(form, "id", 60);
  const decision = text(form, "decision", 10);
  const claim = id ? await getClaim(id) : null;
  if (!claim) return fail("That claim is gone.");
  if (decision === "delete") {
    if (claim.status === "paid") return fail("It's been paid with a slip; take it off the slip first.");
    await deleteClaim(claim.id);
  } else {
    if (decision !== "approved" && decision !== "rejected" && decision !== "pending") return fail("Choose approve or reject.");
    if (claim.status === "paid") return fail("It's been paid with a slip already.");
    await saveClaim({ ...claim, status: decision, decidedBy: viewer.email ?? viewer.id });
  }
  await recordAuditLog({ action: `payroll.claim_${decision}`, entity: "payroll", entityId: claim.id, actorId: viewer.id });
  done();
  return ok(decision === "approved" ? "Approved: it's added to the next slip." : decision === "rejected" ? "Rejected." : decision === "delete" ? "Claim deleted." : "Back to pending.");
}

/* --- Email ---------------------------------------------------------------------- */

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
