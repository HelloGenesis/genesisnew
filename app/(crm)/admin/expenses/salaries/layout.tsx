import { FinanceTabs } from "@/components/crm/finance-tabs";
import { PayrollNav } from "@/components/crm/payroll-nav";
import { listClaims } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";

/** Every payroll page sits beside the payroll menu. */
export default async function PayrollLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireStaff("finance");
  const waiting = viewer.workspaceId ? 0 : (await listClaims({ status: ["pending"] })).length;
  return (
    <div className="space-y-6">
      {/* Payroll is a Finance section (Genesis, 21 Dec 2026). */}
      {!viewer.workspaceId && <FinanceTabs approvals={waiting} />}
      <div className="grid gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        <PayrollNav waiting={waiting} />
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </div>
  );
}
