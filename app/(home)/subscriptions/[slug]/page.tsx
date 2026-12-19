import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SubscribeButton } from "@/components/hire/subscribe-button";
import { WaitlistForm } from "@/components/hire/waitlist-form";
import { TrackView } from "@/components/hire/track-view";
import { availability } from "@/lib/hire/capacity";
import { divisions } from "@/lib/hire/briefs";
import { findSubscription, rupee, subscriptions } from "@/lib/hire/subscriptions";
import { mediaUrl } from "@/lib/media-url";
import { pageMetadata } from "@/lib/seo";

/**
 * /subscriptions/<slug> — one subscription, to the point where a buyer can
 * pay without a call (Genesis, 20 Dec 2026): what a month includes, what
 * they provide, what isn't included, how it runs, the terms that apply, and
 * Subscribe. When the month is full, the waitlist instead.
 */

/* Built once, then refreshed every minute so a full month (lib/hire/capacity) shows within a minute. Checkout re-checks anyway. */
export const revalidate = 60;

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return subscriptions.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = findSubscription((await params).slug);
  if (!item) return {};
  return pageMetadata({
    title: `${item.name} · ${rupee(item.monthly)}/month`,
    description: `${item.headline} ${item.intro}`.slice(0, 158),
    path: `/subscriptions/${item.slug}`,
  });
}

export default async function SubscriptionPage({ params }: Props) {
  const item = findSubscription((await params).slug);
  if (!item) notFound();
  const seat = (await availability())[item.slug];
  const custom = divisions[item.custom.division];

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pb-[var(--section-pad)] pt-40 sm:px-6 sm:pt-36">
      <TrackView event="subscription_view" props={{ product: item.slug }} />
      <nav aria-label="Breadcrumb" className="mb-6 text-small text-faint">
        <Link href="/pricing" className="hover:text-bone">Subscriptions & Pricing</Link>
        <span aria-hidden> / </span>
        <span className="text-ash">{item.name}</span>
      </nav>

      <div className="grid items-start gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
        <div>
          <p className="text-small uppercase tracking-[0.14em] text-faint">{item.name} · for {item.audience.toLowerCase()}</p>
          <h1 className="mt-3 text-balance text-h2 font-normal leading-[1.05] tracking-tight text-bone">{item.headline}</h1>
          <p className="mt-4 max-w-xl text-pretty text-lead text-ash">{item.intro}</p>
          <p className="mt-8 text-bone">
            <span className="text-h2 font-normal tracking-tight">{rupee(item.monthly)}</span>
            <span className="text-body text-ash"> per month + GST</span>
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <SubscribeButton product={item} open={seat.open} />
            <Link href={`${custom.briefPath}?sub=${item.slug}`} className="text-small text-ash underline underline-offset-4 hover:text-bone">
              {item.custom.label}
            </Link>
          </div>
          <p className="mt-3 text-small text-faint">Renews monthly until you cancel. Stop any time before the next billing cycle.</p>
        </div>
        <figure className="overflow-hidden rounded-panel border border-bone/10 bg-raised">
          <div className={item.sample2 ? "grid grid-cols-2 gap-px bg-bone/10" : ""}>
            {[item.sample, item.sample2].filter((s): s is NonNullable<typeof s> => Boolean(s)).map((sample) => (
              <div key={sample.poster} className="bg-raised">
                <video className="aspect-[9/16] max-h-[34rem] w-full bg-black object-cover" poster={sample.poster} controls muted playsInline preload="none" aria-label={sample.caption}>
                  {sample.video && <source src={mediaUrl(sample.video)} type="video/mp4" />}
                </video>
                <figcaption className="px-4 py-3 text-small text-faint">{sample.caption}</figcaption>
              </div>
            ))}
          </div>
        </figure>
      </div>

      <div className="mt-20 grid gap-12 md:grid-cols-2">
        <Block title="What you get each month" items={item.includes} />
        <Block title="What you provide" items={item.inputs} />
        <Block title="Not included" items={item.excludes} />
        <Block title="How the month works" items={item.schedule} />
      </div>

      <section className="mt-16 rounded-panel border border-bone/10 bg-raised/40 p-6 sm:p-8" aria-labelledby="terms">
        <h2 id="terms" className="text-lead text-bone">Revisions, cancelling and refunds</h2>
        <ul className="mt-4 space-y-2 text-small text-ash">
          <li>{item.revisions}</li>
          <li>Stop any time before the next billing cycle; the subscription ends at the end of the month already paid for.</li>
          <li>
            Cancel within 48 hours of paying, before onboarding or any work starts, for a full refund. Full details in our{" "}
            <Link href="/terms" className="underline underline-offset-4">Terms & Conditions</Link> and{" "}
            <Link href="/refund-policy" className="underline underline-offset-4">Cancellation & Refund Policy</Link>.
          </li>
          <li>Unused capacity in a month doesn&apos;t carry over.</li>
        </ul>
      </section>

      {!seat.open && (
        <section id="waitlist" className="mt-16 scroll-mt-28" aria-labelledby="waitlist-h">
          <h2 id="waitlist-h" className="text-h3 font-normal text-bone">{item.name} is full this month.</h2>
          <p className="mt-2 text-body text-ash">Leave your name and email and we&apos;ll tell you when a place opens. Joining the waitlist costs nothing.</p>
          <div className="mt-6">
            <WaitlistForm slug={item.slug} name={item.name} />
          </div>
        </section>
      )}

      <section className="mt-16 flex flex-col items-start gap-4 border-t border-bone/10 pt-10 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-lead text-bone">Ready when you are.</p>
        <div className="flex flex-wrap items-center gap-4">
          <SubscribeButton product={item} open={seat.open} />
          <Link href="/pricing" className="text-small text-ash underline underline-offset-4 hover:text-bone">Compare all three</Link>
        </div>
      </section>
    </main>
  );
}

function Block({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <section>
      <h2 className="text-lead text-bone">{title}</h2>
      <ul className="mt-4 space-y-2 text-small text-ash">
        {items.map((line) => (
          <li key={line} className="border-l-2 border-brand/60 pl-3">{line}</li>
        ))}
      </ul>
    </section>
  );
}
