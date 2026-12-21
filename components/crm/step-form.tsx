"use client";

import { useActionState, useRef, useState } from "react";

import type { ActionState } from "@/lib/crm/form-state";

/**
 * One form in steps (Genesis, 21 Dec 2026, after Zoho's "Add employee"): a
 * numbered header, one step showing at a time, Back / Next, and a
 * single submit at the end so nothing is half-saved. Each step's body comes
 * from the server page; this only moves between them and checks the step's
 * own fields before going on.
 */
export function StepForm({ action, steps, submit }: { action: (state: ActionState, form: FormData) => Promise<ActionState>; steps: { title: string; body: React.ReactNode }[]; submit: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [at, setAt] = useState(0);
  const parts = useRef<(HTMLFieldSetElement | null)[]>([]);
  const last = at === steps.length - 1;

  /** The first field that isn't filled in right in step `i`, if any. */
  const firstBad = (i: number) =>
    [...(parts.current[i]?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea") ?? [])].find((el) => !el.checkValidity());
  /** Shows step `i` and points at what needs fixing there. */
  const show = (i: number, el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => {
    setAt(i);
    requestAnimationFrame(() => el.reportValidity());
  };
  const go = (i: number) => {
    for (let s = at; s < i; s++) {
      const bad = firstBad(s);
      if (bad) return show(s, bad);
    }
    setAt(i);
  };
  const checkAll = (e: React.MouseEvent) => {
    for (let s = 0; s < steps.length; s++) {
      const bad = firstBad(s);
      if (bad) {
        e.preventDefault();
        return show(s, bad);
      }
    }
  };

  return (
    <form action={formAction} className="space-y-6">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-3" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-2">
            <button type="button" onClick={() => go(i)} aria-current={i === at ? "step" : undefined} className="flex items-center gap-2 text-[0.875rem]">
              <span className={`grid h-7 w-7 place-items-center rounded-full text-[0.8125rem] font-semibold ${i === at ? "bg-[#ffc516] text-[#141216]" : i < at ? "bg-[#16a34a] text-white" : "border border-[var(--glass-border)] text-ash"}`}>{i < at ? "✓" : i + 1}</span>
              <span className={i === at ? "font-medium text-bone" : "text-ash"}>{s.title}</span>
            </button>
            {i < steps.length - 1 && <span aria-hidden className="hidden h-px w-10 bg-[var(--glass-border)] sm:block" />}
          </li>
        ))}
      </ol>

      {steps.map((s, i) => (
        <fieldset key={s.title} ref={(el) => { parts.current[i] = el; }} hidden={i !== at} className="space-y-4">
          <legend className="sr-only">{s.title}</legend>
          {s.body}
        </fieldset>
      ))}

      {state && <p role="status" className={`text-[0.875rem] ${state.ok ? "text-[#16a34a]" : "text-[#f87171]"}`}>{state.message}</p>}

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--glass-border)] pt-4">
        {at > 0 && <button type="button" onClick={() => setAt(at - 1)} className="crm-btn crm-btn-secondary">Back</button>}
        {last ? (
          <button type="submit" disabled={pending} className="crm-btn crm-btn-primary" onClick={checkAll}>
            {pending ? "Saving…" : submit}
          </button>
        ) : (
          <button type="button" onClick={() => go(at + 1)} className="crm-btn crm-btn-primary">Next: {steps[at + 1]?.title} →</button>
        )}
        <span className="ml-auto text-[0.75rem] text-faint">Step {at + 1} of {steps.length}</span>
      </div>
    </form>
  );
}
