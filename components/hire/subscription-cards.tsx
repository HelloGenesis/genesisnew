import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";

import type { Availability } from "@/lib/hire/capacity";
import { rupee, subscriptionPath, subscriptions } from "@/lib/hire/subscriptions";
import { cn } from "@/lib/utils";

/**
 * THE THREE SUBSCRIPTIONS, side by side — the homepage's "What do you need
 * each month?" and the top of /pricing. One price each, no toggles.
 */
export function SubscriptionCards({ availability, headingLevel = "h3" }: { availability?: Availability; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel;
  return (
    <ul className="grid gap-4 md:grid-cols-3">
      {subscriptions.map((item) => {
        const full = availability && !availability[item.slug].open;
        return (
          <li key={item.slug} className="flex flex-col rounded-panel border border-bone/12 bg-raised/50 p-6 sm:p-7">
            <p className="text-small uppercase tracking-[0.14em] text-faint">For {item.audience.toLowerCase()}</p>
            <Heading className="mt-3 text-[1.5rem] font-normal leading-tight text-bone">{item.name}</Heading>
            <p className="mt-2 text-small text-ash">{item.job}</p>
            <p className="mt-5 text-bone">
              <span className="text-h3 font-normal tracking-tight">{rupee(item.monthly)}</span>
              <span className="text-small text-ash"> /month + GST</span>
            </p>
            <ul className="mt-5 space-y-2 text-small text-ash">
              {item.includes.slice(0, 4).map((line) => (
                <li key={line} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
                  {line}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-6">
              {full && <p className="mb-2 text-small text-faint">Full this month: waitlist open</p>}
              <Link
                href={subscriptionPath(item.slug)}
                className={cn("group inline-flex min-h-11 items-center gap-2 rounded-full border border-bone/20 px-5 text-small text-bone transition hover:border-brand")}
              >
                See what&apos;s included<span className="sr-only">: {item.name}</span>
                <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
