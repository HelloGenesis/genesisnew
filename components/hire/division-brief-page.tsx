import Image from "next/image";
import Link from "next/link";

import { BriefForm } from "@/components/hire/brief-form";
import { findCaseStudyPage } from "@/lib/case-study-pages";
import { DIVISION_ORDER, divisions, isDivision, type BriefReference, type DivisionKey } from "@/lib/hire/briefs";
import { findSubscription } from "@/lib/hire/subscriptions";

/**
 * PAGE TWO OF EVERY DIVISION — /<division>/start-a-project, and the general
 * /start-a-project once a choice is made (Genesis, 20 Dec 2026). A full page,
 * not a modal: the brief on the left, what happens next and real examples on
 * the right.
 *
 * WHAT THE URL MAY CARRY. Only non-personal context: `also` (other services
 * chosen on /start-a-project), `help` (Help me decide), `from` (a case study
 * slug) with `clip`, or `sub` (a subscription slug). Never a name, contact or
 * brief text.
 */

export type BriefSearch = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

export function referenceFrom(params: Record<string, string | string[] | undefined>): BriefReference | null {
  const from = one(params.from);
  if (from) {
    const study = findCaseStudyPage(from);
    if (study) {
      const clip = one(params.clip);
      return {
        kind: "case",
        id: study.slug,
        label: [study.copy.brand, study.copy.campaign].filter(Boolean).join(" · ") || study.copy.headline,
        clip: clip && /^[a-z0-9-]{1,40}$/i.test(clip) ? clip : undefined,
      };
    }
  }
  const sub = findSubscription(one(params.sub) ?? "");
  return sub ? { kind: "subscription", id: sub.slug, label: sub.name } : null;
}

export function chosenFrom(base: DivisionKey | null, params: Record<string, string | string[] | undefined>): DivisionKey[] {
  const also = (one(params.also) ?? "").split(",").filter(isDivision);
  const list = [...(base ? [base] : []), ...also];
  return DIVISION_ORDER.filter((d) => list.includes(d));
}

export async function DivisionBriefPage({ division, searchParams }: { division: DivisionKey; searchParams: BriefSearch }) {
  const params = await searchParams;
  const d = divisions[division];
  const chosen = chosenFrom(division, params);
  const reference = referenceFrom(params);
  const helpDecide = one(params.help) === "1";

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pb-[var(--section-pad)] pt-40 sm:px-6 sm:pt-36">
      <nav aria-label="Breadcrumb" className="mb-6 text-small text-faint">
        <Link href={d.path} className="hover:text-bone">
          {d.name}
        </Link>
        <span aria-hidden> / </span>
        <span className="text-ash">Start a Project</span>
      </nav>
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-16">
        <div>
          <h1 className="text-balance text-h2 font-normal leading-[1.05] tracking-tight text-bone">{d.briefTitle}</h1>
          <p className="mt-4 max-w-2xl text-pretty text-lead text-ash">{d.briefIntro}</p>
          <div className="mt-10">
            <BriefForm initial={chosen} reference={reference} helpDecide={helpDecide} sourcePath={d.briefPath} />
          </div>
        </div>
        <aside className="space-y-8 lg:pt-2">
          <section>
            <h2 className="text-small uppercase tracking-[0.14em] text-faint">What happens next</h2>
            <ol className="mt-4 space-y-3 text-small text-ash">
              <li><span className="text-bone">1.</span> You send the brief. No payment, no account.</li>
              <li><span className="text-bone">2.</span> {d.next}</li>
              <li><span className="text-bone">3.</span> If it&apos;s a fit, we agree scope and start.</li>
            </ol>
          </section>
          <section>
            <h2 className="text-small uppercase tracking-[0.14em] text-faint">Work like this</h2>
            <ul className="mt-4 space-y-4">
              {d.examples.map((example) => (
                <li key={example.slug}>
                  <Link href={`/case-studies/${example.slug}`} className="group flex gap-3">
                    <span className="relative block h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-raised">
                      <Image src={example.poster} alt="" fill sizes="96px" className="object-cover transition group-hover:scale-105" />
                    </span>
                    <span>
                      <span className="block text-small text-bone group-hover:underline">{example.title}</span>
                      <span className="block text-small text-faint">{example.note}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {d.quietLinks && (
            <section className="border-t border-bone/10 pt-6">
              <ul className="space-y-2">
                {d.quietLinks.map((link) => (
                  <li key={link.slug}>
                    <Link href={`/subscriptions/${link.slug}`} className="text-small text-ash underline decoration-bone/25 underline-offset-4 hover:text-bone">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
