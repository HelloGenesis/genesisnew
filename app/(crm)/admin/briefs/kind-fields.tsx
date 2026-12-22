"use client";

import { useState } from "react";

import { BRIEF_TYPES, briefType } from "@/lib/crm/brief-types";

/** The brief's type, and that type's own questions (only those show). */
export function KindFields({ kind, answers }: { kind?: string | null; answers?: Record<string, string> | null }) {
  const [k, setK] = useState(kind ?? "");
  const t = briefType(k);
  return (
    <fieldset className="space-y-3 rounded-xl border border-[var(--glass-border)] p-4">
      <legend className="px-1 text-[0.8125rem] font-semibold text-bone">Kind of work</legend>
      <select name="kind" value={k} onChange={(e) => setK(e.target.value)} className="crm-input sm:max-w-xs" aria-label="Kind of work">
        <option value="">General</option>
        {BRIEF_TYPES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
      </select>
      {t && (
        <div className="grid gap-3 sm:grid-cols-2">
          {t.questions.map((q) => {
            const v = answers?.[q.key] ?? "";
            const label = `${q.label}${q.required ? " *" : ""}`;
            return (
              <label key={`${t.key}.${q.key}`} className={`block ${q.kind === "textarea" ? "sm:col-span-2" : ""}`}>
                <span className="crm-label">{label}</span>
                {q.kind === "textarea" ? (
                  <textarea name={`a.${q.key}`} defaultValue={v} className="crm-input mt-1 !min-h-16" />
                ) : q.kind === "yesno" ? (
                  <select name={`a.${q.key}`} defaultValue={v} className="crm-input mt-1">
                    <option value="">Not yet</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                ) : (
                  <input name={`a.${q.key}`} type={q.kind === "date" ? "date" : "text"} defaultValue={v} className="crm-input mt-1" />
                )}
                {q.hint && <span className="mt-1 block text-[0.75rem] text-faint">{q.hint}</span>}
              </label>
            );
          })}
        </div>
      )}
      <p className="text-[0.75rem] text-faint">Starred questions are needed before the brief can be marked ready for a quote. You can save and come back.</p>
    </fieldset>
  );
}
