import Link from "next/link";

/** Expenses, salary slips, rent, subscriptions and GST: one section, five tabs. */
export function MoneyTabs({ active }: { active: "expenses" | "salaries" | "rent" | "subscriptions" | "gst" }) {
  const tabs = [
    ["expenses", "/admin/expenses", "Expenses & salaries"],
    ["salaries", "/admin/expenses/salaries", "Salary slips"],
    ["rent", "/admin/expenses/rent", "Office rent & rentals"],
    ["subscriptions", "/admin/expenses/subscriptions", "Our subscriptions"],
    ["gst", "/admin/expenses/gst", "GST"],
  ] as const;
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Expenses sections">
      {tabs.map(([key, href, label]) => (
        <Link key={key} href={href} aria-current={active === key ? "page" : undefined} className={`crm-btn crm-btn-sm ${active === key ? "crm-btn-primary" : "crm-btn-secondary"}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
