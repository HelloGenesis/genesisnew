import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { Spectrum } from "@/components/genesis/atmosphere";
import { DivisionBoard } from "@/components/genesis/division-board";
import { SubscriptionCards } from "@/components/hire/subscription-cards";
import { TrackedLink } from "@/components/hire/tracked-link";
import { findCaseStudyPage } from "@/lib/case-study-pages";
import { DIVISION_ORDER, divisions } from "@/lib/hire/briefs";

/**
 * THE REDESIGNED HOMEPAGE (Genesis, 20 Dec 2026): two clear ways to hire.
 * Hero → selected work → "What do you need each month?" → "Planning a larger
 * project?" → how we work. The work library wall, the calendar and the CRM
 * pitch are off the homepage.
 */

export const solid =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand px-7 text-body font-medium text-on-brand transition hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
export const outline =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-bone/30 px-7 text-body text-bone transition hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function HomeHero() {
  return (
    <section id="top" className="scene-charcoal grain relative isolate overflow-hidden pb-16 pt-40 sm:pt-36 lg:flex lg:min-h-[92dvh] lg:items-center lg:pb-20">
      <Spectrum />
      <div className="relative z-[2] mx-auto grid w-full max-w-7xl items-center gap-6 px-5 sm:px-6 lg:grid-cols-[55fr_45fr] lg:gap-10">
        <div>
          <h1 className="text-balance text-[clamp(2.4rem,6.2vw,4.5rem)] font-normal leading-[1.02] tracking-tight text-bone">
            Creative work for your next campaign. <span className="text-brand-ink">Or every month.</span>
          </h1>
          <p className="mt-6 max-w-xl text-pretty text-lead text-ash">
            Genesis Media brings creators, film production, AI and design together. Choose a monthly content plan or tell us what you want to launch.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <TrackedLink href="/pricing" event="hero_explore_subscriptions" className={solid}>
              Explore Subscriptions
            </TrackedLink>
            <TrackedLink href="/start-a-project" event="hero_start_project" className={outline}>
              Start a Project
            </TrackedLink>
          </div>
          <p className="mt-4 text-small text-faint">Monthly plans from ₹29,999. Project briefs need no payment or call.</p>
        </div>
        <nav aria-label="Our four services">
          <DivisionBoard compact />
        </nav>
      </div>
    </section>
  );
}

const WORK = [
  { slug: "mahindra-finance-shubh-utsav", outcome: "130+ creator videos live in 3 days, 20M+ views" },
  { slug: "abhi-activ-yuva-adi-and-diya", outcome: "Two AI avatars launched a product to 17M+ views" },
  { slug: "abhi-world-menopause-day", outcome: "Three films, 1.2M+ views on a sensitive subject" },
  { slug: "tripgate", outcome: "A new identity, carried through social, events and stationery" },
] as const;

export function SelectedWork() {
  const items = WORK.map((w) => ({ ...w, study: findCaseStudyPage(w.slug) })).filter((w) => w.study);
  return (
    <section id="work" aria-labelledby="work-h" className="mx-auto w-full max-w-7xl px-5 py-[var(--section-pad)] sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="work-h" className="text-h2 font-normal leading-tight tracking-tight text-bone">Selected work</h2>
        <Link href="/case-studies" className="text-small text-ash underline underline-offset-4 hover:text-bone">
          See all case studies
        </Link>
      </div>
      <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ slug, outcome, study }) => (
          <li key={slug}>
            <Link href={`/case-studies/${slug}`} className="group block">
              <span className="relative block aspect-[4/5] overflow-hidden rounded-panel bg-raised">
                <Image src={study!.poster} alt="" fill sizes="(min-width:1024px) 25vw, (min-width:640px) 50vw, 100vw" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
              </span>
              <span className="mt-4 block text-lead leading-snug text-bone">{outcome}</span>
              <span className="mt-1 block text-small text-faint">
                {study!.copy.brand} · {study!.copy.division}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MonthlyPlans() {
  return (
    <section id="subscriptions" aria-labelledby="monthly-h" className="mx-auto w-full max-w-7xl px-5 py-[var(--section-pad)] sm:px-6">
      <h2 id="monthly-h" className="text-h2 font-normal leading-tight tracking-tight text-bone">What do you need each month?</h2>
      <p className="mt-3 max-w-2xl text-lead text-ash">Three fixed plans, one price each. Subscribe online, no call needed.</p>
      <div className="mt-10">
        <SubscriptionCards />
      </div>
      <Link href="/pricing" className="mt-6 inline-flex items-center gap-2 text-small text-ash underline underline-offset-4 hover:text-bone">
        Compare all three plans <ArrowRight className="size-4" aria-hidden />
      </Link>
    </section>
  );
}

const PROJECT_CTA = {
  influence: "Plan a creator campaign",
  studios: "Plan a shoot or edit",
  "ai-lab": "Plan an AI project",
  "brand-design": "Plan a brand project",
} as const;

export function LargerProjects() {
  return (
    <section id="projects" aria-labelledby="projects-h" className="mx-auto w-full max-w-7xl px-5 py-[var(--section-pad)] sm:px-6">
      <h2 id="projects-h" className="text-h2 font-normal leading-tight tracking-tight text-bone">Planning a larger project?</h2>
      <p className="mt-3 max-w-2xl text-lead text-ash">Tell us what you want to launch. We&apos;ll come back about scope, timing and cost. No payment needed.</p>
      <ul className="mt-10 grid gap-4 sm:grid-cols-2">
        {DIVISION_ORDER.map((key) => {
          const d = divisions[key];
          return (
            <li key={key} className="flex flex-col rounded-panel border border-bone/12 p-6 sm:p-7">
              <p className="text-small uppercase tracking-[0.14em]" style={{ color: d.accent }}>{d.name}</p>
              <p className="mt-3 text-lead text-bone">{d.line}</p>
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
                <TrackedLink href={d.briefPath} event="project_division_selected" props={{ division: key, from: "home" }} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-bone/25 px-5 text-small text-bone transition hover:border-brand">
                  {PROJECT_CTA[key]} <ArrowRight className="size-4" aria-hidden />
                </TrackedLink>
                <Link href={d.path} className="text-small text-ash underline underline-offset-4 hover:text-bone">
                  See {d.short} work
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      <Link href="/start-a-project" className="mt-4 flex min-h-14 items-center justify-between rounded-panel border border-dashed border-bone/25 px-6 text-body text-bone transition hover:border-brand">
        I need a mix of services <ArrowRight className="size-5" aria-hidden />
      </Link>
    </section>
  );
}

export function HowWeWork() {
  return (
    <section id="how" aria-labelledby="how-h" className="mx-auto w-full max-w-7xl px-5 pt-[var(--section-pad)] sm:px-6">
      <h2 id="how-h" className="text-h2 font-normal leading-tight tracking-tight text-bone">How we work</h2>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div className="rounded-panel bg-raised/50 p-6 sm:p-8">
          <p className="text-lead text-bone">Monthly subscription</p>
          <p className="mt-2 text-body text-ash">Pick a plan, pay online and we start on your first month&apos;s content after a short onboarding. It renews monthly until you stop it.</p>
          <Link href="/pricing" className="mt-6 inline-flex text-small text-bone underline underline-offset-4">Explore Subscriptions</Link>
        </div>
        <div className="rounded-panel bg-raised/50 p-6 sm:p-8">
          <p className="text-lead text-bone">Project</p>
          <p className="mt-2 text-body text-ash">Send a short brief, with no payment or account. We reply about scope, timing and cost, and start once you approve.</p>
          <Link href="/start-a-project" className="mt-6 inline-flex text-small text-bone underline underline-offset-4">Start a Project</Link>
        </div>
      </div>
    </section>
  );
}
