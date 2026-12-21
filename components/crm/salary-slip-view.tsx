import { COMPANY, DEFAULT_HEADS, ESI_GROSS_LIMIT, type Line, type Slip, type Statutory, monthName, rupeesInWords, slipFigures } from "@/lib/crm/payroll";

/**
 * A salary slip on screen, laid out as Genesis's own sheet, with the per-day
 * working beside it. The working is for reference only: it never goes into
 * the Excel, the Google Sheet or the email.
 */

const inr = (paise: number, decimals = 2) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
const exact = (paise: number) => (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 4 });
const joined = (iso?: string) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : "—");

const cell = "border border-[var(--crm-line)] px-3 py-1.5";
const band = `${cell} bg-[#cfe2f3] font-semibold text-[#111] text-center`;

export function SalarySlipView({ slip }: { slip: Slip }) {
  const f = slipFigures(slip);
  const earnings = f.earningsLines;
  const rows = Math.max(earnings.length, f.deductions.length, 1);
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[44rem] rounded-lg bg-white p-1 text-[0.875rem] text-[#111]">
        <div className={`${cell} bg-[#d9ead3] text-center font-semibold`}>{COMPANY}</div>
        <div className={band}>Salary Slip for {monthName(slip.month)}</div>
        <dl className="grid grid-cols-[9rem_1fr] gap-y-1 px-3 py-3">
          <dt className="font-semibold">Name :</dt><dd>{slip.person.name}</dd>
          <dt className="font-semibold">Designation :</dt><dd>{slip.person.designation || "—"}</dd>
          <dt className="font-semibold">Location :</dt><dd>{slip.person.location || "—"}</dd>
          <dt className="font-semibold">Joining Date :</dt><dd>{joined(slip.person.joiningDate)}</dd>
          {slip.person.pan && (<><dt className="font-semibold">PAN :</dt><dd>{slip.person.pan}</dd></>)}
          {slip.person.uan && (<><dt className="font-semibold">UAN :</dt><dd>{slip.person.uan}</dd></>)}
        </dl>
        <table className="w-full border-collapse">
          <thead>
            <tr><th colSpan={3} className={band}>Earnings · {monthName(slip.month)}</th><th colSpan={3} className={band}>Deductions</th></tr>
            <tr>{["Serial No.", "Salary Head", "Amount (₹)", "Serial No.", "Salary Head", "Amount (₹)"].map((h, i) => <th key={i} className={band}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, i) => {
              const e: Line | undefined = earnings[i];
              const d: Line | undefined = f.deductions[i];
              return (
                <tr key={i}>
                  <td className={`${cell} text-center`}>{e ? i + 1 : ""}</td>
                  <td className={`${cell} text-center`}>{e?.head}</td>
                  <td className={`${cell} text-right tabular-nums`}>{e ? inr(e.amount, 0) : ""}</td>
                  <td className={`${cell} text-center`}>{d ? i + 1 : ""}</td>
                  <td className={`${cell} text-center`}>{d?.head}</td>
                  <td className={`${cell} text-right tabular-nums`}>{d ? inr(d.amount) : ""}</td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={2} className={band}>Total</td>
              <td className={`${band} !text-right tabular-nums`}>{inr(f.totalEarnings, 0)}</td>
              <td colSpan={2} className={band}>Total</td>
              <td className={`${band} !text-right tabular-nums`}>{inr(f.totalDeductions)}</td>
            </tr>
            <tr>
              <td className={`${cell} font-semibold`}>Net Pay :</td>
              <td colSpan={2} className={`${cell} text-center text-[1rem] font-semibold tabular-nums`}>{inr(f.net, 0)}</td>
              <td colSpan={2} className={band}>Total Working Days</td>
              <td className={`${cell} text-center font-semibold`}>{f.workingDays}</td>
            </tr>
          </tbody>
        </table>
        <dl className="grid grid-cols-[10rem_1fr] gap-y-1 px-3 py-3">
          <dt className="font-semibold">Amount in Words:</dt><dd>{rupeesInWords(f.net)}</dd>
          <dt className="font-semibold">Mode of Payment :</dt><dd>{slip.paidVia}</dd>
          <dt>Paid Leave:</dt><dd>{slip.paidLeave}</dd>
          <dt>Sick Leave:</dt><dd>{slip.sickLeave}</dd>
        </dl>
        <p className="px-3 pb-3 text-[0.8125rem] text-[#444]">&quot;This payslip is computer generated, hence no signature is required&quot;</p>
      </div>
    </div>
  );
}

/** The per-day working: on screen only. */
export function SlipWorking({ slip }: { slip: Slip }) {
  const f = slipFigures(slip);
  return (
    <div className="rounded-lg border border-dashed border-[var(--brand-ink)] p-4 text-[0.875rem]">
      <p className="micro-label !text-brand-ink">For our reference · not in the export or email</p>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 tabular-nums">
        <dt className="text-ash">Per day for 30 days</dt><dd className="text-right text-bone">{exact(f.perDay30)}</dd>
        <dt className="text-ash">Per day for 31 days</dt><dd className="text-right text-bone">{exact(f.perDay31)}</dd>
        <dt className="text-ash">Per day for {f.days} days ({monthName(slip.month)})</dt><dd className="text-right text-bone">{exact(f.perDay)}</dd>
        <dt className="text-ash">Per half day for {f.days} days</dt><dd className="text-right text-bone">{exact(f.perHalfDay)}</dd>
        {slip.halfDays > 0 && (<><dt className="text-ash">Half days: {slip.halfDays} × {exact(f.perHalfDay)}</dt><dd className="text-right text-bone">{inr(f.halfDayCut)}</dd></>)}
        {slip.absences > 0 && (<><dt className="text-ash">Absences: {slip.absences} × {exact(f.perDay)}</dt><dd className="text-right text-bone">{inr(f.absenceCut)}</dd></>)}
        {f.pf > 0 && (<><dt className="text-ash">PF: 12% of Basic earned{slip.statutory?.pfCap === false ? "" : " (at most ₹15,000)"}</dt><dd className="text-right text-bone">{inr(f.pf)}</dd></>)}
        {f.esi > 0 && (<><dt className="text-ash">ESI: 0.75% of {inr(f.earnedGross)}</dt><dd className="text-right text-bone">{inr(f.esi)}</dd></>)}
        {slip.statutory?.esi && f.gross > ESI_GROSS_LIMIT && (<><dt className="text-ash">ESI: gross is over ₹21,000, so none</dt><dd className="text-right text-bone">—</dd></>)}
        {f.reimbursed > 0 && (<><dt className="text-ash">Reimbursements (outside the gross)</dt><dd className="text-right text-bone">+{inr(f.reimbursed)}</dd></>)}
        <dt className="text-ash">Earnings − deductions, to the rupee</dt><dd className="text-right font-semibold text-bone">{inr(f.net, 0)}</dd>
        {(f.employerPf > 0 || f.employerEsi > 0) && (<><dt className="text-ash">Genesis also pays: PF {inr(f.employerPf, 0)}{f.employerEsi ? `, ESI ${inr(f.employerEsi, 0)}` : ""}</dt><dd className="text-right text-bone">Cost {inr(f.cost, 0)}</dd></>)}
      </dl>
    </div>
  );
}

/** The salary heads: the five fixed ones, then up to three of your own. */
export function EarningsFields({ lines }: { lines: Line[] }) {
  const fixed = DEFAULT_HEADS as readonly string[];
  const extra = lines.filter((l) => !fixed.includes(l.head));
  const amount = (head: string) => {
    const l = lines.find((x) => x.head === head);
    return l ? String(l.amount / 100) : "";
  };
  return (
    <fieldset className="space-y-2">
      <legend className="crm-label">Earnings (₹ a month)</legend>
      <div className="grid gap-2 sm:grid-cols-5">
        {DEFAULT_HEADS.map((h) => (
          <label key={h} className="block">
            <span className="mb-1 block text-[0.75rem] text-ash">{h}</span>
            <input name={`earn.${h}`} defaultValue={amount(h)} inputMode="decimal" className="crm-input" placeholder="0" />
          </label>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-2">
            <input name={`earnHead.${i}`} defaultValue={extra[i]?.head ?? ""} className="crm-input" placeholder="Other head (Bonus…)" aria-label="Other earning head" />
            <input name={`earnAmount.${i}`} defaultValue={extra[i] ? String(extra[i]!.amount / 100) : ""} inputMode="decimal" className="crm-input max-w-[7rem]" placeholder="₹" aria-label="Amount" />
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** PF, ESI, professional tax and TDS: on a person (their default) or on one slip. */
export function StatutoryFields({ value }: { value?: Statutory }) {
  const v = value ?? {};
  const box = "flex items-center gap-2 text-[0.875rem] text-bone";
  return (
    <fieldset className="space-y-2">
      <legend className="crm-label">Statutory deductions</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className={box}><input type="checkbox" name="pf" defaultChecked={Boolean(v.pf)} /> PF (12% of Basic)</label>
        <label className={box}><input type="checkbox" name="pfFull" defaultChecked={v.pfCap === false} /> PF on full Basic (no ₹15,000 cap)</label>
        <label className={box}><input type="checkbox" name="esi" defaultChecked={Boolean(v.esi)} /> ESI (gross up to ₹21,000)</label>
        <label className={box}><input type="checkbox" name="pt" defaultChecked={Boolean(v.pt)} /> Professional tax (Maharashtra)</label>
      </div>
      <label className="block max-w-[14rem]">
        <span className="mb-1 block text-[0.75rem] text-ash">TDS a month (₹)</span>
        <input name="tds" defaultValue={v.tds ? String(v.tds / 100) : ""} inputMode="decimal" className="crm-input" placeholder="0" />
      </label>
    </fieldset>
  );
}
