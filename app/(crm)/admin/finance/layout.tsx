import { FinanceTabs } from "@/components/crm/finance-tabs";
import { BOOK_COOKIE } from "@/lib/crm/finance-book";
import { listClaims } from "@/lib/crm/payroll-store";
import { can, requireStaff } from "@/lib/crm/session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { BookSwitch } from "./book-switch";

/**
 * FINANCE (Genesis, 21 Dec 2026): one place for cash, payroll, expenses, what
 * we owe and what's owed to us. Finance and owners see it all; everyone else
 * only their own expense claims (each page checks for itself too).
 */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireStaff();
  if (viewer.workspaceId) redirect("/admin");
  const finance = can(viewer, "finance");
  const demo = finance && (await cookies()).get(BOOK_COOKIE)?.value === "demo";
  const approvals = finance ? (await listClaims({ status: ["pending"] })).filter((c) => c.byUserId !== viewer.id).length : 0;
  return (
    <div className="space-y-6">
      {finance && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FinanceTabs approvals={approvals} />
          <BookSwitch demo={demo} />
        </div>
      )}
      {demo && (
        <p className="rounded-xl border border-[#ffc516]/40 bg-[#ffc516]/10 px-4 py-2.5 text-[0.8125rem] text-bone">
          <strong>Demo book.</strong> Fictional figures, frozen on 21 Dec 2026, kept apart from your real books. Expense claims and payroll always show the real records. Reset the demo any time from Accounts.
        </p>
      )}
      {children}
    </div>
  );
}
