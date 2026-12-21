"use client";

import { BarChart3, CheckSquare, History, LayoutDashboard, PlayCircle, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const BASE = "/admin/expenses/salaries";

/**
 * The payroll section's own menu (Genesis, 21 Dec 2026, after Zoho Payroll):
 * Overview, Pay runs, History, People, claims to approve, Reports, Import.
 * A rail beside the page on wide screens, a scrolling row on phones.
 */
export function PayrollNav({ waiting }: { waiting: number }) {
  const path = usePathname();
  const items = [
    { href: BASE, label: "Overview", icon: LayoutDashboard, exact: true },
    { href: `${BASE}/run`, label: "Run payroll", icon: PlayCircle, also: [/^\/admin\/expenses\/salaries\/\d{4}-\d{2}\//] },
    { href: `${BASE}/history`, label: "Payroll history", icon: History },
    { href: `${BASE}/people`, label: "People", icon: Users, also: [/\/salaries\/person\//] },
    { href: "/admin/finance/expenses?view=approvals", label: "Claims to approve", icon: CheckSquare, count: waiting },
    { href: "/admin/finance/reports?r=payroll", label: "Reports", icon: BarChart3 },
    { href: `${BASE}/import`, label: "Import past salaries", icon: Settings },
  ];
  const isOn = (i: (typeof items)[number]) =>
    i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`) || Boolean(i.also?.some((re) => re.test(path)));

  return (
    <nav aria-label="Payroll" className="lg:sticky lg:top-4 lg:self-start">
      <p className="micro-label mb-2 hidden !font-semibold !text-ash lg:block">Payroll</p>
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {items.map((i) => {
          const Icon = i.icon;
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={isOn(i) ? "page" : undefined} className="crm-nav-link whitespace-nowrap">
                <Icon size={17} strokeWidth={1.8} aria-hidden />
                <span className="flex-1">{i.label}</span>
                {i.count ? <span className="rounded-full bg-[#f2607e] px-1.5 text-[0.6875rem] font-semibold leading-5 text-white">{i.count}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
