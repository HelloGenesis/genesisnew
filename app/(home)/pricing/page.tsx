import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { SubscriptionCards } from "@/components/hire/subscription-cards";
import { availability } from "@/lib/hire/capacity";
import { rupee, subscriptionPath, subscriptions } from "@/lib/hire/subscriptions";
import { pageMetadata } from "@/lib/seo";

/**
 * /pricing — the one place the three monthly subscriptions are compared
 * (Genesis, 20 Dec 2026). /subscriptions redirects here. Division pricing is
 * gone; a project of any other shape starts as a brief, never a price grid.
 */

/* Built once, then refreshed every minute so a full month (lib/hire/capacity) shows within a minute. Checkout re-checks anyway. */
export const revalidate = 60;

export const metadata: Metadata = pageMetadata({
  title: "Subscriptions & Pricing",
  description: "Three monthly creative subscriptions: AI Founder Branding ₹29,999, Performance Ad Creatives ₹49,999, White-label AI Production ₹44,999. Per month, before GST.",
  path: "/pricing",
});

const ROWS: { label: string; get: (item: (typeof subscriptions)[number]) => ReactNode }[] = [
  { label: "Best for", get: (item) => item.job },
  { label: "Each month", get: (item) => item.includes.join(" · ") },
  { label: "An example month", get: (item) => item.example },
  { label: "What you provide", get: (item) => item.inputs.join(" ") },
  { label: "Not included", get: (item) => item.excludes.join(" ") },
  { label: "Price", get: (item) => `${rupee(item.monthly)} per month + GST` },
];

const FAQ = [
  { q: "Is there a contract?", a: "No fixed term. A monthly subscription can be stopped any time before the next billing cycle and ends at the end of the month already paid for, as in our Terms & Conditions." },
  { q: "What if I need something these don't cover?", a: "Start a project instead. Tell us what you need and we'll come back with scope, timing and cost. No payment is needed to send a brief." },
  { q: "Why is there a monthly limit?", a: "We take on a small number of new subscribers each month so every one gets proper attention. If a plan is full, join its waitlist and we'll tell you when a place opens." },
  { q: "Are prices inclusive of GST?", a: "No. Prices are in INR, per month, before taxes. GST at the applicable rate is added at checkout for clients in India." },
];

export default async function PricingPage() {
  const open = await availability();
  return (
    <main className="mx-auto w-full max-w-6xl px-5 pb-[var(--section-pad)] pt-40 sm:px-6 sm:pt-36">
      <h1 className="text-balance text-h2 font-normal leading-[1.05] tracking-tight text-bone">Choose what you need every month.</h1>
      <p className="mt-4 max-w-2xl text-pretty text-lead text-ash">
        Three fixed monthly plans, each with one price. Subscribe online in a few minutes. No call needed.
      </p>
      <div className="mt-12">
        <SubscriptionCards availability={open} headingLevel="h2" />
      </div>

      <section className="mt-20" aria-labelledby="compare">
        <h2 id="compare" className="text-h3 font-normal text-bone">Compare the plans</h2>
        {/* A table on wide screens; on phones each plan's rows stack under its name. */}
        <div className="mt-8 hidden overflow-hidden rounded-panel border border-bone/10 md:block">
          <table className="w-full table-fixed text-left text-small">
            <thead>
              <tr className="border-b border-bone/10 bg-raised/50">
                <th scope="col" className="w-44 p-4 font-normal text-faint"><span className="sr-only">Detail</span></th>
                {subscriptions.map((item) => (
                  <th key={item.slug} scope="col" className="p-4 font-normal text-bone">
                    <Link href={subscriptionPath(item.slug)} className="hover:underline">{item.name}</Link>
                    <span className="block text-faint">For {item.audience.toLowerCase()}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.label} className="border-b border-bone/10 last:border-0 align-top">
                  <th scope="row" className="p-4 font-normal text-faint">{row.label}</th>
                  {subscriptions.map((item) => (
                    <td key={item.slug} className="p-4 text-ash">{row.get(item)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-8 space-y-6 md:hidden">
          {subscriptions.map((item) => (
            <section key={item.slug} className="rounded-panel border border-bone/10 p-5" aria-label={item.name}>
              <h3 className="text-lead text-bone">{item.name}</h3>
              <dl className="mt-3 divide-y divide-bone/10">
                {ROWS.map((row) => (
                  <div key={row.label} className="py-3">
                    <dt className="text-small text-faint">{row.label}</dt>
                    <dd className="mt-1 text-small text-ash">{row.get(item)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </section>

      <section className="mt-20 grid gap-10 lg:grid-cols-[1fr_1.2fr]" aria-labelledby="faq">
        <div>
          <h2 id="faq" className="text-h3 font-normal text-bone">Questions</h2>
          <div className="mt-6 rounded-panel border border-bone/10 bg-raised/40 p-6">
            <p className="text-lead text-bone">Need something custom?</p>
            <p className="mt-2 text-small text-ash">A campaign, a shoot, a new identity, or a mix. Tell us about it and we&apos;ll scope it.</p>
            <Link href="/start-a-project" className="mt-5 inline-flex min-h-11 items-center rounded-full border border-bone/25 px-5 text-small text-bone hover:border-brand">
              Start a Project
            </Link>
          </div>
        </div>
        <div className="divide-y divide-bone/10 border-y border-bone/10">
          {FAQ.map((item) => (
            <details key={item.q} className="group py-4">
              <summary className="cursor-pointer list-none text-body text-bone marker:hidden">{item.q}</summary>
              <p className="mt-2 text-small text-ash">{item.a}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
