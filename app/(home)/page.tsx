import type { Metadata } from "next";

import { pageMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site-config";
import { ClientLogos } from "./components/client-logos";
import { HomeHero, HowWeWork, LargerProjects, MonthlyPlans, SelectedWork } from "./components/hire-home";
import { FaqBlock } from "./components/offer/blocks";

/*
  THE HOMEPAGE, REDESIGNED (Genesis, 20 Dec 2026): two ways to hire, said
  plainly. A monthly subscription, payable online, or a project brief, with
  no payment or call. Work first, then the two paths, then how it works.
  The work library wall, the booking calendar and the CRM pitch are off the
  homepage (the library lives at /case-studies; Nova keeps /resellers).
*/

const HOME_FAQ = [
  { q: "What's the difference between a subscription and a project?", a: ["A subscription is a fixed monthly plan with one price, which you can buy online. A project is anything of its own shape (a campaign, a shoot, an identity) that starts with a short brief and a quote."] },
  { q: "Do I need to pay or book a call to send a project brief?", a: ["No. Send the brief and we'll get back to you about scope, timing and cost. You only pay once you approve a quote."] },
  { q: "Can I cancel a subscription?", a: ["Yes. Stop it any time before the next billing cycle and it ends at the end of the month already paid for."] },
  { q: "Where are you based?", a: [`In Mumbai. We work with brands across India and abroad; shoots are in Mumbai for now.`] },
];

export const metadata: Metadata = pageMetadata({
  title: "Genesis Media | Influencer, Content & AI Agency in Mumbai",
  absoluteTitle: true,
  /*
    THE FULL OFFERING, NOT THE OLD POSITIONING. This said "a Gen Z-led agency
    in Mumbai for influencer marketing, UGC, video production, AI avatars and
    brand design" — a description of the company as it was two divisions ago.
    Genesis asked for it replaced: the business is broader now, and events,
    automation, games and apps were all invisible to anyone reading this in a
    result.

    Mumbai stays. It is the one thing in here that is a ranking signal rather
    than a claim, and the address in siteConfig backs it.

    Kept under 160 characters: Google cuts a snippet around there, and at
    169 the list lost its last item — "events" — in every result.
  */
  description:
    "Genesis Media is a Mumbai creative company: influencer marketing, content production, AI avatars and content, brand design, automation, games, apps and events.",
  /*
    WHAT A PERSON READS WHEN THE LINK IS FORWARDED — Genesis's own tagline,
    which is also the line on the share card itself.

    The description above is written for a search result: it names the ten
    things the business sells, because that is what a query is matched
    against. In a WhatsApp preview it is given about sixty characters and cut
    at "influencer marketing,…", so what a forwarded link actually said was
    the beginning of a list. Genesis: "Empowering brands wala jo tha na pehle
    woh chahiye." It is theirs, it is one sentence, and it survives the
    truncation.
  */
  shareDescription: siteConfig.tagline,
  path: "/",
});

/**
 * Homepage — the Genesis ecosystem, in the order the brief asks for.
 *
 * THE BRAIN IS THE HERO. The old opening was a lit room with a standing
 * figure and a headline over it: a picture of nobody, in front of nothing,
 * saying what Genesis does in words. It has been removed. The first thing a
 * visitor now meets is the orb with the four verticals around it, which says
 * the same thing as a diagram and lets them click straight into whichever
 * part they came for.
 *
 * WORK IS SECOND, and that is the point of the whole reorder. The old page
 * spent its first three screens explaining Genesis before showing anything it
 * had made. A visitor deciding whether to hire a creative company is looking
 * for the work; everything else is a caption on it.
 *
 * THE FOUR VERTICALS ARE THE SPINE. Influence, Studios, AI Labs and Brand &
 * Design each get their own block with their own work and their own call to
 * action, so the site reads as one ecosystem with four parts rather than as
 * fifteen unrelated services.
 *
 * WHAT LEFT THE PAGE.
 *   - The Journal teaser. There are no published articles, and a "coming
 *     soon" editorial shelf makes a launch look unfinished. The route still
 *     exists; it comes back when there is a pipeline behind it.
 *   - The Insider teaser. Genesis Insider is an internal operating system and
 *     it was interrupting the agency story. It is a Client Login in the
 *     footer now, which is where a staff door belongs.
 *   - The creative-process board. It describes how production runs, which
 *     makes it part of Studios rather than a section of its own; it moves
 *     into the Studios block when that block is built.
 *
 * ALL FOUR VERTICALS NOW HAVE A SECTION. Studios was the gap for as long as
 * there was no footage to put in it — it is the division whose whole argument
 * is showing the work, and thirteen service names in a grid is the least
 * convincing thing a page about making films could say. The masters have
 * since been transcoded, so it leads with the reel wall.
 */
export default function HomePage() {
  return (
    <main>
      <HomeHero />
      <SelectedWork />
      <ClientLogos />
      <MonthlyPlans />
      <LargerProjects />
      <HowWeWork />
      <FaqBlock heading="Questions" items={HOME_FAQ} />
    </main>
  );
}
