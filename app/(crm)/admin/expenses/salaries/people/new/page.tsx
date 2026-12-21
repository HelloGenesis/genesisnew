import Link from "next/link";
import { redirect } from "next/navigation";

import { Card, Field, PageHead, Select } from "@/components/crm/ui";
import { EarningsFields, StatutoryFields } from "@/components/crm/salary-slip-view";
import { SalaryTotal } from "@/components/crm/salary-total";
import { StepForm } from "@/components/crm/step-form";
import { PAID_VIA } from "@/lib/crm/payroll";
import { requireStaff } from "@/lib/crm/session";

import { saveEmployeeAction } from "../../../../actions/payroll";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add a person · payroll" };

const BASE = "/admin/expenses/salaries";

/**
 * ADD A PERSON in four steps (Genesis, 21 Dec 2026, after Zoho's "Add
 * employee"): basic details, salary, personal, payment. Saved once at the
 * end; their page opens next.
 */
export default async function NewPersonPage() {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");

  const steps = [
    {
      title: "Basic details",
      body: (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name *"><input name="name" required autoFocus className="crm-input" placeholder="As on their bank account" /></Field>
          <Field label="Designation"><input name="designation" className="crm-input" placeholder="Influencer Marketing Executive" /></Field>
          <Field label="Department"><input name="department" className="crm-input" placeholder="Influence" /></Field>
          <Field label="Work location"><input name="location" className="crm-input" defaultValue="Mumbai" /></Field>
          <Field label="Date of joining"><input name="joiningDate" type="date" className="crm-input" /></Field>
          <Field label="Work email" hint="Their payslip is emailed here."><input name="email" type="email" className="crm-input" placeholder="name@genesismedia.co" /></Field>
          <Field label="Mobile number"><input name="phone" type="tel" className="crm-input" /></Field>
          <Field label="Gender" hint="Sets the professional tax slab."><Select name="sex" defaultValue="" options={[["M", "Male"], ["F", "Female"]]} placeholder="Select" /></Field>
        </div>
      ),
    },
    {
      title: "Salary details",
      body: (
        <div className="space-y-5">
          <p className="text-[0.875rem] text-ash">The monthly salary structure. Each month&apos;s slip starts from it; half days, absences and claims are added on the slip.</p>
          <EarningsFields lines={[]} />
          <SalaryTotal />
          <StatutoryFields />
        </div>
      ),
    },
    {
      title: "Personal details",
      body: (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="PAN" hint="10 characters, like ABCDE1234F."><input name="pan" className="crm-input uppercase" maxLength={10} pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" /></Field>
          <Field label="UAN (PF)" hint="Only if they're on PF."><input name="uan" className="crm-input" maxLength={12} inputMode="numeric" /></Field>
          <Field label="Paid leave a year" hint="April to March."><input name="leavePaid" defaultValue="12" inputMode="numeric" className="crm-input" /></Field>
          <Field label="Sick leave a year"><input name="leaveSick" defaultValue="6" inputMode="numeric" className="crm-input" /></Field>
        </div>
      ),
    },
    {
      title: "Payment information",
      body: (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Paid via"><Select name="paidVia" required defaultValue="Bank transfer" options={PAID_VIA.map((p) => [p, p] as const)} /></Field>
            <Field label="Account holder name"><input name="holder" className="crm-input" /></Field>
            <Field label="Account number"><input name="account" inputMode="numeric" autoComplete="off" className="crm-input" pattern="[0-9 ]{6,22}" /></Field>
            <Field label="IFSC" hint="11 characters, like HDFC0001234."><input name="ifsc" className="crm-input uppercase" maxLength={11} pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" /></Field>
            <Field label="UPI ID" hint="If paid by UPI."><input name="upi" className="crm-input" placeholder="name@okhdfcbank" /></Field>
          </div>
          <p className="text-[0.75rem] text-faint">You can add or change any of this later on their page.</p>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHead kicker="Payroll · People" title="Add a person">
        <Link href={`${BASE}/people`} className="crm-btn crm-btn-secondary crm-btn-sm">Cancel</Link>
      </PageHead>
      <Card fold={false} className="max-w-4xl">
        <StepForm action={saveEmployeeAction} steps={steps} submit="Save person" />
      </Card>
    </>
  );
}
