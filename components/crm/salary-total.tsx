"use client";

import { useEffect, useRef, useState } from "react";

const inr = (rupees: number) => `₹${rupees.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The salary heads above, added up as you type: a month and a year (CTC before employer PF/ESI). */
export function SalaryTotal() {
  const box = useRef<HTMLParagraphElement>(null);
  const [month, setMonth] = useState(0);
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const add = () => {
      let n = 0;
      for (const el of form.querySelectorAll<HTMLInputElement>('input[name^="earn."], input[name^="earnAmount."]')) {
        const v = Number(el.value.replace(/[,₹\s]/g, ""));
        if (Number.isFinite(v)) n += v;
      }
      setMonth(Math.round(n * 100) / 100);
    };
    add();
    form.addEventListener("input", add);
    return () => form.removeEventListener("input", add);
  }, []);
  return (
    <p ref={box} className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg border border-[var(--glass-border)] px-4 py-3 text-[0.875rem]">
      <span className="text-ash">Gross a month <span className="ml-1 font-semibold text-bone">{inr(month)}</span></span>
      <span className="text-ash">A year <span className="ml-1 font-semibold text-bone">{inr(month * 12)}</span></span>
    </p>
  );
}
