import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ActionForm } from "@/components/crm/action-form";
import { Card, Field, PageHead, Select } from "@/components/crm/ui";
import { EarningsFields } from "@/components/crm/salary-slip-view";
import { money } from "@/lib/crm/catalog";
import { PAID_VIA, sumLines } from "@/lib/crm/payroll";
import { getEmployee } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";

import { saveEmployeeAction } from "../../../../actions/payroll";
import { MoneyTabs } from "../../../tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Salary structure" };

/** One person's details and salary structure. New slips start from it; old slips keep what they were. */
export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const p = await getEmployee((await params).id);
  if (!p) notFound();
  return (
    <>
      <PageHead kicker="Salary slips" title={p.name} sub={`${p.designation ?? "No designation"} · ${money(sumLines(p.earnings))} a month`}>
        <Link href="/admin/expenses/salaries" className="crm-btn crm-btn-secondary crm-btn-sm">← Salary slips</Link>
      </PageHead>
      <MoneyTabs active="salaries" />
      <Card title="Details and salary structure" fold={false}>
        <ActionForm action={saveEmployeeAction} submit="Save">
          <input type="hidden" name="id" value={p.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input name="name" required defaultValue={p.name} className="crm-input" /></Field>
            <Field label="Designation"><input name="designation" defaultValue={p.designation ?? ""} className="crm-input" /></Field>
            <Field label="Location"><input name="location" defaultValue={p.location ?? ""} className="crm-input" /></Field>
            <Field label="Joining date"><input name="joiningDate" type="date" defaultValue={p.joiningDate ?? ""} className="crm-input" /></Field>
            <Field label="Email" hint="Where their slip is sent."><input name="email" type="email" defaultValue={p.email ?? ""} className="crm-input" /></Field>
            <Field label="Paid via"><Select name="paidVia" required defaultValue={p.paidVia ?? "Bank transfer"} options={PAID_VIA.map((v) => [v, v] as const)} /></Field>
            <Field label="Status" hint="Someone who has left gets no new slips; their old ones stay.">
              <Select name="active" required defaultValue={p.active ? "on" : "off"} options={[["on", "On the payroll"], ["off", "Left"]]} />
            </Field>
          </div>
          <EarningsFields lines={p.earnings} />
          <p className="text-[0.75rem] text-faint">Changing the structure changes slips made from now on. A slip already made keeps its figures until you edit it.</p>
        </ActionForm>
      </Card>
    </>
  );
}
