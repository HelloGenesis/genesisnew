"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Finance's sections, one row (scrolls on a phone). Payroll lives at /admin/expenses/salaries. */
export function FinanceTabs({ approvals }: { approvals: number }) {
  const path = usePathname();
  const tabs = [
    ["/admin/finance", "Overview", (p: string) => p === "/admin/finance"],
    ["/admin/expenses/salaries", "Payroll", (p: string) => p.startsWith("/admin/expenses/salaries")],
    ["/admin/finance/expenses", "Expenses", (p: string) => p.startsWith("/admin/finance/expenses")],
    ["/admin/finance/payables", "Payables", (p: string) => p.startsWith("/admin/finance/payables")],
    ["/admin/finance/receivables", "Receivables", (p: string) => p.startsWith("/admin/finance/receivables")],
    ["/admin/finance/accounts", "Accounts", (p: string) => p.startsWith("/admin/finance/accounts")],
    ["/admin/finance/reports", "Reports", (p: string) => p.startsWith("/admin/finance/reports")],
  ] as const;
  return (
    <nav aria-label="Finance" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {tabs.map(([href, label, on]) => {
        const active = on(path);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[0.875rem] font-semibold transition-colors ${active ? "bg-bone text-[var(--crm-bg)]" : "text-ash hover:bg-[var(--hover-wash)] hover:text-bone"}`}>
            {label}
            {label === "Expenses" && approvals > 0 && <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--crm-bg)] text-bone" : "bg-[#ffc516] text-black"}`}>{approvals}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
