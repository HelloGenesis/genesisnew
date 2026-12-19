"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { DIVISION_ORDER, divisions, type DivisionKey } from "@/lib/hire/briefs";
import { hireEvent } from "@/lib/hire/events";
import { cn } from "@/lib/utils";

/**
 * "WHAT ARE YOU PLANNING?" — the general entry (Genesis, 20 Dec 2026). One
 * choice opens that division's own brief page with the choice already made;
 * "A mix" lets the visitor tick several and carries them over; "Help me
 * decide" opens the brief with nothing preselected.
 */

const PLAIN: Record<DivisionKey, { label: string; hint: string }> = {
  influence: { label: "Creator campaigns", hint: "Influencers, celebrities, UGC, regional creators" },
  studios: { label: "Video production", hint: "Shoots, editing, brand films, events" },
  "ai-lab": { label: "AI content", hint: "AI avatars, AI films, localisation, automation" },
  "brand-design": { label: "Brand design", hint: "Identity, refresh, campaign design, decks" },
};

export function PlanningPicker({ carry }: { carry: string }) {
  const router = useRouter();
  const [mix, setMix] = useState(false);
  const [picked, setPicked] = useState<DivisionKey[]>([]);

  function open(list: DivisionKey[]) {
    const [first, ...rest] = list;
    if (!first) return;
    list.forEach((division) => hireEvent("project_division_selected", { division, from: "general" }));
    const params = new URLSearchParams(carry);
    if (rest.length) params.set("also", rest.join(","));
    const query = params.toString();
    router.push(`${divisions[first].briefPath}${query ? `?${query}` : ""}`);
  }

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        {DIVISION_ORDER.map((key) =>
          mix ? (
            <label
              key={key}
              className={cn(
                "flex min-h-20 cursor-pointer items-start gap-3 rounded-panel border p-5 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/50",
                picked.includes(key) ? "border-brand bg-brand/10" : "border-bone/15 hover:border-bone/30",
              )}
            >
              <input
                type="checkbox"
                className="mt-1 size-4 accent-[#ffc516]"
                checked={picked.includes(key)}
                onChange={() => setPicked((list) => (list.includes(key) ? list.filter((d) => d !== key) : [...list, key]))}
              />
              <span>
                <span className="block text-lead text-bone">{PLAIN[key].label}</span>
                <span className="mt-1 block text-small text-faint">{PLAIN[key].hint}</span>
              </span>
            </label>
          ) : (
            <button
              key={key}
              type="button"
              onClick={() => open([key])}
              className="group flex min-h-20 items-start justify-between gap-3 rounded-panel border border-bone/15 p-5 text-left transition hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"
            >
              <span>
                <span className="block text-lead text-bone">{PLAIN[key].label}</span>
                <span className="mt-1 block text-small text-faint">{PLAIN[key].hint}</span>
              </span>
              <ArrowRight className="mt-1 size-5 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-brand" aria-hidden />
            </button>
          ),
        )}
      </div>
      {mix ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!picked.length}
            onClick={() => open(picked)}
            className="inline-flex min-h-12 items-center rounded-full bg-brand px-7 font-medium text-on-brand disabled:opacity-50"
          >
            Continue with {picked.length || "these"} service{picked.length === 1 ? "" : "s"}
          </button>
          <button type="button" onClick={() => { setMix(false); setPicked([]); }} className="min-h-12 px-3 text-small text-ash underline underline-offset-4">
            Pick just one instead
          </button>
        </div>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setMix(true)} className="min-h-14 rounded-panel border border-dashed border-bone/25 px-5 text-left text-body text-bone hover:border-brand">
            A mix of these
          </button>
          <a href="?help=1" className="flex min-h-14 items-center rounded-panel border border-dashed border-bone/25 px-5 text-body text-bone hover:border-brand">
            Help me decide
          </a>
        </div>
      )}
    </div>
  );
}
