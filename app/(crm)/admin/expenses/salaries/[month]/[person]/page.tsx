import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Card, Field, PageHead, Select } from "@/components/crm/ui";
import { EarningsFields, SalarySlipView, SlipWorking } from "@/components/crm/salary-slip-view";
import { todayIst } from "@/lib/crm/catalog";
import { emailConfigured } from "@/lib/crm/notify";
import { PAID_VIA, daysIn, monthName } from "@/lib/crm/payroll";
import { getEmployee, getSlip, payrollSettings } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";

import { deleteSlipAction, emailSlipAction, saveSlipAction } from "../../../../actions/payroll";
import { MoneyTabs } from "../../../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Salary slip" };

const BASE = "/admin/expenses/salaries";

/** One person's slip for a month: the slip as it goes out, the working for reference, and the form to change it. */
export default async function SlipPage({ params }: { params: Promise<{ month: string; person: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const { month, person } = await params;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > todayIst().slice(0, 7)) notFound();
  const [employee, saved, settings] = await Promise.all([getEmployee(person), getSlip(month, person), payrollSettings()]);
  if (!employee) notFound();
  /* Not made yet: start from their structure. */
  const slip = saved ?? {
    month,
    employeeId: employee.id,
    person: { name: employee.name, designation: employee.designation, location: employee.location, joiningDate: employee.joiningDate, email: employee.email },
    earnings: employee.earnings,
    halfDays: 0,
    absences: 0,
    otherDeductions: [],
    paidLeave: 0,
    sickLeave: 0,
    paidVia: employee.paidVia ?? "Bank transfer",
  };
  const to = employee.email ?? slip.person.email;
  const cc = settings.cc ?? [];
  const days = daysIn(month);

  return (
    <>
      <PageHead kicker={`Salary slip · ${monthName(month)}`} title={employee.name} sub={saved ? (saved.sentAt ? `Emailed ${saved.sentAt.slice(0, 10)} to ${saved.sentTo?.join(", ")}` : "Not emailed yet") : "Not saved yet: check the figures and save"}>
        <Link href={`${BASE}?month=${month}`} className="crm-btn crm-btn-secondary crm-btn-sm">← {monthName(month)}</Link>
        {saved && <a href={`${BASE}/export?month=${month}&person=${person}`} download className="crm-btn crm-btn-primary crm-btn-sm">Export Excel</a>}
      </PageHead>
      <MoneyTabs active="salaries" />

      <div className="grid gap-6 2xl:grid-cols-[1fr_20rem]">
        <SalarySlipView slip={slip} />
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-1 2xl:content-start">
          <SlipWorking slip={slip} />
          {saved && (
            <Card title="Send the slip" fold={false}>
              {!to ? (
                <p className="text-[0.875rem] text-ash">Add {employee.name}’s email on <Link href={`${BASE}/person/${person}`} className="underline">their details</Link> first.</p>
              ) : !emailConfigured() ? (
                <p className="text-[0.875rem] text-ash">Email isn’t set up on this server.</p>
              ) : (
                <>
                  <p className="mb-3 text-[0.875rem] text-ash">To {to}{cc.length ? `, copying ${cc.join(", ")}` : ""}, with the slip as Excel.</p>
                  <ActionForm action={emailSlipAction} submit={saved.sentAt ? "Send again" : "Send email"} tone={saved.sentAt ? "secondary" : "primary"} inline confirm={`Email ${employee.name}'s ${monthName(month)} salary slip to ${to}${cc.length ? ` (copy to ${cc.join(", ")})` : ""}?`}>
                    <input type="hidden" name="month" value={month} />
                    <input type="hidden" name="employeeId" value={person} />
                  </ActionForm>
                </>
              )}
            </Card>
          )}
        </div>
      </div>

      <Card title="Change this slip" fold={false}>
        <ActionForm action={saveSlipAction} submit={saved ? "Save slip" : "Make slip"}>
          <input type="hidden" name="month" value={month} />
          <input type="hidden" name="employeeId" value={person} />
          <EarningsFields lines={slip.earnings} />
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Half days"><input name="halfDays" defaultValue={slip.halfDays} inputMode="decimal" className="crm-input" /></Field>
            <Field label="Unexcused absences"><input name="absences" defaultValue={slip.absences} inputMode="decimal" className="crm-input" /></Field>
            <Field label="Paid leave"><input name="paidLeave" defaultValue={slip.paidLeave} inputMode="decimal" className="crm-input" /></Field>
            <Field label="Sick leave"><input name="sickLeave" defaultValue={slip.sickLeave} inputMode="decimal" className="crm-input" /></Field>
            <Field label="Working days" hint={`Blank: ${days} less absences.`}><input name="workingDays" defaultValue={slip.workingDays ?? ""} inputMode="decimal" className="crm-input" /></Field>
            <Field label="Paid on"><input name="paidOn" type="date" defaultValue={slip.paidOn ?? ""} className="crm-input" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Mode of payment"><Select name="paidVia" required defaultValue={slip.paidVia} options={[...new Set([...PAID_VIA, slip.paidVia])].map((v) => [v, v] as const)} /></Field>
            {[0, 1].map((i) => (
              <Field key={i} label={i ? "Another deduction" : "Other deduction (advance, TDS…)"}>
                <div className="flex gap-2">
                  <input name={`dedHead.${i}`} defaultValue={slip.otherDeductions[i]?.head ?? ""} className="crm-input" placeholder="What" />
                  <input name={`dedAmount.${i}`} defaultValue={slip.otherDeductions[i] ? String(slip.otherDeductions[i]!.amount / 100) : ""} inputMode="decimal" className="crm-input max-w-[7rem]" placeholder="₹" />
                </div>
              </Field>
            ))}
          </div>
          <p className="text-[0.75rem] text-faint">Half days and absences are taken off at the month’s gross ÷ {days} a day. Saving also records the net pay as {employee.name}’s salary in Expenses.</p>
        </ActionForm>
        {saved && (
          <div className="mt-4 border-t border-[var(--glass-border)] pt-4">
            <ActionForm action={deleteSlipAction} submit="Delete this slip" tone="danger" inline confirm={`Delete ${employee.name}'s ${monthName(month)} slip and its salary row in Expenses?`}>
              <input type="hidden" name="month" value={month} />
              <input type="hidden" name="employeeId" value={person} />
            </ActionForm>
          </div>
        )}
      </Card>
    </>
  );
}
