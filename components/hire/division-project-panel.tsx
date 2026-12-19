import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { divisions, type DivisionKey } from "@/lib/hire/briefs";
import { cn } from "@/lib/utils";

/**
 * WHERE A DIVISION PAGE'S PRICE GRID WAS (the redesign, Genesis, 20 Dec
 * 2026): the way into the division's own Start a Project page, with the
 * question it opens on, two real examples and, where one fits, a quiet link
 * to a monthly subscription.
 */
export function DivisionProjectPanel({ division, className }: { division: DivisionKey; className?: string }) {
  const d = divisions[division];
  return (
    <div className={cn("mx-auto mt-[var(--block-gap)] grid w-full max-w-5xl gap-8 rounded-panel border border-bone/12 bg-raised/40 p-6 sm:p-10 lg:grid-cols-[1.2fr_1fr]", className)}>
      <div>
        <p className="text-small uppercase tracking-[0.14em]" style={{ color: d.accent }}>{d.name}</p>
        <p className="mt-3 text-h3 font-normal leading-tight text-bone">{d.briefTitle}</p>
        <p className="mt-3 text-body text-ash">{d.briefIntro}</p>
        <Link href={d.briefPath} className="mt-7 inline-flex min-h-12 items-center gap-2 rounded-full bg-brand px-7 font-medium text-on-brand transition hover:bg-brand-soft">
          Start a Project <ArrowRight className="size-4" aria-hidden />
        </Link>
        {d.quietLinks && (
          <ul className="mt-6 space-y-1.5">
            {d.quietLinks.map((link) => (
              <li key={link.slug}>
                <Link href={`/subscriptions/${link.slug}`} className="text-small text-ash underline decoration-bone/25 underline-offset-4 hover:text-bone">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-4">
        {d.examples.map((example) => (
          <li key={example.slug}>
            <Link href={`/case-studies/${example.slug}`} className="group block">
              <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-raised">
                <Image src={example.poster} alt="" fill sizes="(min-width:1024px) 220px, 45vw" className="object-cover transition group-hover:scale-[1.03]" />
              </span>
              <span className="mt-2 block text-small text-bone group-hover:underline">{example.title}</span>
              <span className="block text-small text-faint">{example.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
