import type { Metadata } from "next";

import { BriefForm } from "@/components/hire/brief-form";
import { referenceFrom, type BriefSearch } from "@/components/hire/division-brief-page";
import { PlanningPicker } from "@/components/hire/planning-picker";
import { pageMetadata } from "@/lib/seo";

/**
 * /start-a-project — the general way in, for a visitor who hasn't picked a
 * division (Genesis, 20 Dec 2026). "What are you planning?" One choice opens
 * that division's own brief page; "Help me decide" opens the brief here with
 * nothing preselected. Case-study and subscription context carries through.
 */

export const metadata: Metadata = pageMetadata({
  title: "Start a project",
  description: "Tell us what you're planning: a creator campaign, a shoot, AI content or brand design. No payment, no account, no call needed to send a brief.",
  path: "/start-a-project",
});

export default async function StartProjectPage({ searchParams }: { searchParams: BriefSearch }) {
  const params = await searchParams;
  const help = params.help === "1";
  const reference = referenceFrom(params);
  const carry = new URLSearchParams(
    Object.entries({ from: params.from, clip: params.clip, sub: params.sub }).filter((e): e is [string, string] => typeof e[1] === "string"),
  ).toString();

  return (
    <main className="mx-auto w-full max-w-4xl px-5 pb-[var(--section-pad)] pt-40 sm:px-6 sm:pt-36">
      <h1 className="text-balance text-h2 font-normal leading-[1.05] tracking-tight text-bone">
        {help ? "Tell us what you have in mind." : "What are you planning?"}
      </h1>
      <p className="mt-4 max-w-2xl text-pretty text-lead text-ash">
        {help
          ? "Tick whatever might be involved, or leave it to us. We'll recommend the right mix when we reply."
          : "Choose one and we'll ask only the questions that matter for it. No payment, no account."}
      </p>
      <div className="mt-10">
        {help ? <BriefForm initial={[]} helpDecide reference={reference} sourcePath="/start-a-project" /> : <PlanningPicker carry={carry} />}
      </div>
    </main>
  );
}
