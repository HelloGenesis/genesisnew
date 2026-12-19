import Image from "next/image";
import Link from "next/link";

import { Atmosphere } from "@/components/genesis/atmosphere";
import { GenesisMark } from "@/components/genesis/genesis-mark";
import { SocialStars } from "@/components/genesis/social-stars";
import { Reveal } from "@/components/genesis/reveal";
import { footerCta } from "@/lib/home-content";
import { footerNav, siteConfig, telHref } from "@/lib/site-config";

/**
 * The site footer — contact sheet, navigation, copyright, ghosted wordmark.
 *
 * IT LIVED INSIDE FooterCta, WHICH IS WHY EIGHT PAGES HAD NONE. FooterCta is
 * the homepage's closing pitch: a headline, a promise and the brand enquiry
 * form. The footer happened to be printed underneath it, so every route that
 * was not the homepage — Careers, I'm a Creator, Portfolio, Team, the Journal,
 * the four division pages — simply ended. Genesis reported it on the two they
 * were looking at; it was true of all eight.
 *
 * Split out, it renders once from the (home) layout and every page in the
 * group closes the same way. The pitch above it stays where it belongs, on
 * the page that makes it.
 */
export function SiteFooter() {
  return (
    <Atmosphere
      /*
        A REAL <footer>, WHICH THE SITE DID NOT HAVE. This block is the
        outermost element of every page's closing section, so rendering it as
        a div left the document with no `contentinfo` landmark anywhere —
        nothing for a screen reader to jump to, and nothing telling it where
        the page's content ends and its boilerplate begins. Putting a
        <footer> INSIDE would have covered only part of what the footer is.
      */
      as="footer"
      tone="brand"
      origin="bottom"
      intensity={0.24}
      className="relative overflow-hidden pt-14"
    >
      <div className="mx-auto w-full max-w-6xl px-6">
        {/*
          THE 15-MINUTE CALL, ON EVERY PAGE — "ADD A CALENDAR ON ALL THE
          FOOTERS (KEEP THIS SAME EVERYWHERE)". At the head of the footer, so
          it is the last thing a reader meets before the boilerplate. See
          BookingCalendar for what a pick does while the real calendar link
          is still to come.
        */}
        {/*
          THE TWO WAYS TO HIRE, AT THE HEAD OF EVERY FOOTER (Genesis, 20 Dec
          2026, the redesign). This replaces the 15-minute call calendar:
          neither path needs a call any more. The calendar component is kept
          (booking-calendar.tsx) in case a real booking link arrives.
        */}
        <Reveal>
          <div className="glass glass-strong glass-lit mb-6 grid gap-6 rounded-panel p-6 sm:p-10 xl:-mx-16 lg:grid-cols-[1.2fr_1fr] lg:items-center">
            <div>
              <p className="text-h3 font-normal leading-tight text-bone">Ready when you are.</p>
              <p className="mt-2 text-body text-ash">Choose a monthly plan and pay online, or send a project brief. Neither needs a call.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
              <Link href="/pricing" className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand px-7 font-medium text-on-brand transition hover:bg-brand-soft">
                Explore Subscriptions
              </Link>
              <Link href="/start-a-project" className="inline-flex min-h-12 items-center justify-center rounded-full border border-bone/30 px-7 text-bone transition hover:border-brand">
                Start a Project
              </Link>
            </div>
          </div>
        </Reveal>

        {/*
          Contact details + navigation, on a single sheet of liquid glass —
          the spec marks the footer "//liquid glass". Heavier blur and a lit
          top edge, so it reads as one pane the content sits inside rather
          than a row of boxes.
        */}
        {/*
          THE COLUMN COUNT HAS TO MATCH THE GROUP COUNT. The mark's block plus
          the nav's groups fill this grid exactly — three columns for the mark
          and the two remaining groups. It was four while the ecosystem column
          existed; with that gone, four would leave a quarter of the panel
          empty. Add a group and raise this number with it rather than letting
          the last one wrap underneath on its own.
        */}
        <div className="glass glass-strong glass-lit grid gap-12 rounded-panel p-8 sm:grid-cols-2 sm:p-12 xl:-mx-16 lg:grid-cols-3">
          <Reveal>
            <GenesisMark />
            {/*
              NO "ABOUT GENESIS" PARAGRAPH. Genesis asked for it off. It was
              siteConfig.description — "a Gen Z-led full-service agency where
              strategy, content and technology come together" — which is the
              page's own opening argument restated in four lines of small grey
              type at the bottom of it. The column keeps what a footer is
              actually for: the mark, the address, and the social accounts.
            */}
            {/*
              TWO WAYS TO REACH A PERSON, not one. The footer had an email
              address and nothing else — and Genesis asked for the business
              line added and made "clickable on mobile", which is the part
              that matters: a printed number on a phone is a number you have
              to memorise and retype, and a tel: link is one tap.

              IT IS CLICKABLE EVERYWHERE, not only on mobile. A desktop
              browser hands tel: to whatever the reader has set up — FaceTime,
              Skype, Teams, nothing — and a link that occasionally does
              nothing is a better failure than a number that never does
              anything. `telHref` strips it to the plus and the digits; the
              readable spacing stays on screen.
            */}
            <div className="mt-6 flex flex-col">
              <a
                href={`mailto:${footerCta.email}`}
                className="inline-flex min-h-10 w-fit items-center text-small text-bone underline-offset-4 transition-colors hover:text-brand-ink hover:underline"
              >
                {footerCta.email}
              </a>
              {telHref() && (
                <a
                  href={telHref()}
                  className="inline-flex min-h-10 w-fit items-center text-small text-bone underline-offset-4 transition-colors hover:text-brand-ink hover:underline"
                >
                  {siteConfig.phone}
                </a>
              )}
            </div>

            {/* The two offices (Genesis, 28 Sep 2026), each a link to the map. */}
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              {siteConfig.offices.map((office) => (
                <address key={office.label} className="not-italic">
                  <p className="micro-label">{office.label}</p>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(office.lines.join(", "))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 block text-small leading-relaxed text-ash transition-colors hover:text-bone"
                  >
                    {office.lines.map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </a>
                </address>
              ))}
            </div>

            {/* "Social Media Icons (like stars)" — the lockup's star, repeated. */}
            <SocialStars className="mt-6 -ml-3" />
          </Reveal>

          {footerNav.map((group, index) => (
            <Reveal key={group.heading} delay={0.05 * (index + 1)}>
              <p className="micro-label">{group.heading}</p>
              <ul className="mt-6 flex flex-col gap-3">
                {group.items.map((item) => (
                  /*
                    Keyed on the LABEL, not the href. Two entries in a nav
                    group can legitimately point at the same place — "Contact"
                    and "Start a Project" both go to /#contact — and keying on
                    the destination made React see them as the same child.
                  */
                  <li key={item.label}>
                    {/*
                      One link in this footer leaves the site — "Build Your AI
                      Avatar" opens WhatsApp — and next/link would try to
                      route it. An external item renders as a plain anchor
                      with the usual pair of rel tokens and its own tab, so a
                      visitor's session on the site is not replaced by
                      WhatsApp Web with the back button as their only way
                      back.
                    */}
                    {item.external ? (
                      <a
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-contact-cta={item.contact ? "" : undefined}
                        className="inline-flex min-h-8 items-center text-small text-ash transition-colors hover:text-bone"
                      >
                        {item.label}
                      </a>
                    ) : (
                      <Link
                        href={item.href}
                        className="inline-flex min-h-8 items-center text-small text-ash transition-colors hover:text-bone"
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-white/10 py-8 text-small text-faint sm:flex-row sm:items-center sm:justify-between">
          <p>
            {siteConfig.legalName}
          </p>
          {/*
            LINKS NOW, NOT PRINTED WORDS. This read "Privacy · Terms" as plain
            text with nothing behind it, which is the one thing a footer must
            not do — a visitor looking for a policy found the word and no page.
            The terms and the refund policy returned on 28 Sep 2026, when the
            site began taking payment; see lib/legal-commerce.
          */}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {[
              ["/privacy", "Privacy Policy"],
              ["/terms", "Terms & Conditions"],
              ["/refund-policy", "Cancellation & Refunds"],
            ].map(([href, label]) => (
              <Link key={href} href={href} className="inline-flex min-h-10 items-center transition-colors hover:text-bone">
                {label}
              </Link>
            ))}
          </p>
        </div>
      </div>

      {/*
        THE REAL MARK, oversized, bleeding off the bottom edge.

        IT WAS THE WORD "GENESIS" SET IN THE UI TYPEFACE, outlined with
        -webkit-text-stroke. Genesis asked for the actual logo here, and they
        are right that it was the wrong thing: those are not the brand's
        letterforms — the wordmark's N carries a yellow wedge and its own
        drawing, neither of which a system font has.

        "JUST GENESIS", NOT "GENESIS MEDIA". The line it replaces said
        GENESIS, and the full lockup is already at the top of this same panel;
        printing it twice, once small and once enormous, is the stutter this
        codebase keeps having to fix. So the wordmark is cropped at the gap
        between the two words — see public/brand/genesis-only-*.png — which is
        the same composition the outlined text had, in the real letterforms.

        THE FIRST ATTEMPT AT THIS RENDERED NOTHING, and the reason is worth
        writing down. It reused <GenesisMark> with `h-auto w-full`. GenesisMark
        positions its two images with `fill`, so they are absolutely positioned
        and contribute NO height to their parent — `h-auto` therefore resolved
        to zero and the mark was a full-width box zero pixels tall. A `fill`
        image needs a box that is sized by something other than its contents,
        which is what the aspect ratio below is for. Genesis reported this as
        the footer having been deleted, and from the page that is exactly what
        it looked like.

        IT FOLLOWS THE THEME, like every other instance of the mark. The old
        outlined version was a white stroke at 8% in BOTH themes, so on the
        light theme it was white-on-white and genuinely invisible — a bug that
        was there before this and would have survived the swap unnoticed.
      */}
      {/*
        AIR ABOVE IT. Genesis asked for more space between the footer's
        content and the mark; it was sitting close under the copyright line.
      */}
      <div
        aria-hidden
        className="pointer-events-none relative mt-14 select-none overflow-hidden px-4 sm:mt-20 lg:mt-24"
      >
        {/*
          The ratio is the cropped artwork's own, 1025x200. Height follows
          width from it, so the mark spans the footer at every viewport and
          the box is never zero.
        */}
        <div className="relative aspect-[1025/200] w-full translate-y-[14%] opacity-[0.13]">
          <Image
            src="/brand/genesis-only-light.png"
            alt=""
            fill
            sizes="100vw"
            className="object-contain"
            style={{ opacity: "calc(1 - var(--logo-invert, 0))" }}
          />
          <Image
            src="/brand/genesis-only-dark.png"
            alt=""
            fill
            sizes="100vw"
            className="object-contain"
            style={{ opacity: "var(--logo-invert, 0)" }}
          />
        </div>
      </div>
    </Atmosphere>
  );
}
