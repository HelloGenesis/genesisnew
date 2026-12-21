import Link from "next/link";
import { redirect } from "next/navigation";

import { Card, PageHead, Table } from "@/components/crm/ui";
import { money } from "@/lib/crm/catalog";
import { sumLines } from "@/lib/crm/payroll";
import { listEmployees } from "@/lib/crm/payroll-store";
import { requireStaff } from "@/lib/crm/session";


export const dynamic = "force-dynamic";
export const metadata = { title: "People · payroll" };

const BASE = "/admin/expenses/salaries";
const fmtDay = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** PEOPLE: everyone on the payroll (or who was), with search and what's missing for paying them. */
export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ show?: string; q?: string; missing?: string }> }) {
  const viewer = await requireStaff("finance");
  if (viewer.workspaceId) redirect("/admin");
  const { show = "active", q = "", missing } = await searchParams;
  const people = await listEmployees();
  const counts = { active: people.filter((p) => p.active).length, past: people.filter((p) => !p.active).length, all: people.length };
  const needle = q.trim().toLowerCase();
  const list = people
    .filter((p) => (show === "all" ? true : show === "past" ? !p.active : p.active))
    .filter((p) => !needle || [p.name, p.designation, p.department, p.email].some((v) => v?.toLowerCase().includes(needle)))
    .filter((p) => (missing === "bank" ? !p.bank?.account && !p.bank?.upi : missing === "email" ? !p.email : true));
  const link = (over: Record<string, string | undefined>) => {
    const qs = new URLSearchParams(Object.entries({ show, q: q || undefined, missing, ...over }).filter((e): e is [string, string] => Boolean(e[1])));
    return `${BASE}/people${qs.size ? `?${qs}` : ""}`;
  };

  return (
    <>
      <PageHead kicker="Payroll" title="People" sub={`${counts.active} on the payroll · ${counts.past} past`}>
        <Link href={`${BASE}/people/new`} className="crm-btn crm-btn-primary crm-btn-sm">+ Add a person</Link>
        <Link href={`${BASE}/import`} className="crm-btn crm-btn-secondary crm-btn-sm">Import</Link>
      </PageHead>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-2" aria-label="Who to show">
          {([["active", "On the payroll"], ["past", "Past"], ["all", "Everyone"]] as const).map(([key, label]) => (
            <Link key={key} href={link({ show: key })} aria-current={show === key ? "page" : undefined} className={`crm-btn crm-btn-sm ${show === key ? "crm-btn-primary" : "crm-btn-secondary"}`}>
              {label} <span className="opacity-70">{counts[key]}</span>
            </Link>
          ))}
          {missing && <Link href={link({ missing: undefined })} className="crm-btn crm-btn-sm crm-btn-secondary">Missing {missing} ✕</Link>}
        </nav>
        <form action={`${BASE}/people`} className="flex items-center gap-2">
          <input type="hidden" name="show" value={show} />
          <input name="q" defaultValue={q} placeholder="Search name, role, email" className="crm-input !w-64" aria-label="Search people" />
          <button className="crm-btn crm-btn-secondary crm-btn-sm">Search</button>
        </form>
      </div>

      <Card fold={false}>
        {people.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-[1.0625rem] font-semibold text-bone">Get your people onboard</p>
            <p className="mx-auto mt-1 max-w-md text-[0.875rem] text-ash">Add each person with their salary structure, bank details and email, and every month&apos;s slips make themselves.</p>
            <div className="mt-4 flex justify-center gap-2">
              <Link href={`${BASE}/people/new`} className="crm-btn crm-btn-primary crm-btn-sm">Add a person</Link>
              <Link href={`${BASE}/import`} className="crm-btn crm-btn-secondary crm-btn-sm">Import past salaries</Link>
            </div>
          </div>
        ) : list.length === 0 ? (
          <p className="text-[0.875rem] text-ash">No one matches. <Link href={`${BASE}/people?show=all`} className="underline">Show everyone</Link>.</p>
        ) : (
          <Table head={["Name", "Role", "Joined", "Gross a month", "Statutory", "Email · bank", ""]}>
            {list.map((p) => (
              <tr key={p.id} className={p.active ? "" : "opacity-70"}>
                <td>
                  <Link href={`${BASE}/person/${p.id}`} className="flex items-center gap-3 text-bone hover:underline">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--hover-wash)] text-[0.75rem] font-semibold text-bone" aria-hidden>
                      {p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                    </span>
                    <span>
                      {p.name}
                      {!p.active && <span className="block text-[0.75rem] text-faint">Left{p.exitDate ? ` ${fmtDay(p.exitDate)}` : ""}</span>}
                    </span>
                  </Link>
                </td>
                <td>{p.designation ?? "—"}{p.department && <span className="block text-[0.75rem] text-faint">{p.department}</span>}</td>
                <td className="whitespace-nowrap">{p.joiningDate ? fmtDay(p.joiningDate) : "—"}</td>
                <td className="whitespace-nowrap">{money(sumLines(p.earnings))}</td>
                <td className="text-[0.75rem]">{[p.statutory?.pf && "PF", p.statutory?.esi && "ESI", p.statutory?.pt && "PT", p.statutory?.tds && "TDS"].filter(Boolean).join(" · ") || "—"}</td>
                <td className="text-[0.75rem]">{p.email ? "✓ email" : <span className="text-faint">no email</span>} · {p.bank?.account || p.bank?.upi ? "✓ bank" : <span className="text-faint">no bank</span>}</td>
                <td className="text-right"><Link href={`${BASE}/person/${p.id}`} className="crm-btn crm-btn-secondary crm-btn-sm">Open</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
