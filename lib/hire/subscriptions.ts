/**
 * THE THREE MONTHLY SUBSCRIPTIONS — one record each, used everywhere they
 * appear: the homepage, /pricing, each product page, checkout (lib/cart), the
 * CRM order and the receipt. Change a price or a line here and every one of
 * those changes with it.
 *
 * Genesis, 20 Dec 2026 (the redesign brief): exactly three fixed monthly
 * creative subscriptions, one price each, no tiers, no toggles, no quarterly
 * offer. Amounts are INR per month before GST.
 *
 * TERMS COME FROM THE EXISTING TERMS OF SALE (lib/legal-commerce), not from
 * here: monthly subscriptions stop before the next billing cycle, one
 * consolidated revision round per deliverable unless the plan says more, and
 * the 48-hour refund window. Anything the terms don't settle for a product is
 * listed in `open` and shown to the team, never guessed on the page.
 */

import type { VerticalKey } from "@/lib/verticals/types";

export type SubscriptionSlug = "ai-founder-branding" | "performance-ad-creatives" | "white-label-ai-production";

export type Subscription = {
  slug: SubscriptionSlug;
  /** The audience, as the comparison labels it. */
  audience: "Founders" | "Brands" | "Agencies";
  name: string;
  /** INR per month, before GST. */
  monthly: number;
  /** One line under the name. */
  job: string;
  /** The product page's headline. */
  headline: string;
  intro: string;
  /** Exactly what a month includes. */
  includes: readonly string[];
  /** A short example of a month, for the comparison. */
  example: string;
  /** What the buyer supplies. */
  inputs: readonly string[];
  /** What it does not include. */
  excludes: readonly string[];
  /** How the month runs. */
  schedule: readonly string[];
  revisions: string;
  /**
   * Representative sample: a real clip from the work library, captioned for
   * what it is. TODO(Genesis): a true A/B pair for Performance Ad Creatives
   * and a neutral AI presenter clip for White-label would show those plans
   * exactly; until then these are honest nearest examples.
   */
  sample: { poster: string; video?: string; caption: string; href?: string };
  /** A second sample where the page shows two (the founder's post, the brand's two openings). */
  sample2?: { poster: string; video?: string; caption: string };
  /** "Need something custom?" — the division brief it opens, and the starting scope it carries. */
  custom: { division: DivisionKey; label: string; scope: string };
  /** The cart's product line: its division for the CRM, its group name on the order. */
  vertical: VerticalKey;
  /** Things the terms don't settle for this product yet — shown to staff, not customers. */
  open: readonly string[];
};

export type DivisionKey = "influence" | "studios" | "ai-lab" | "brand-design";

export const subscriptions: readonly Subscription[] = [
  {
    slug: "ai-founder-branding",
    audience: "Founders",
    name: "AI Founder Branding",
    monthly: 29999,
    job: "A steady voice on LinkedIn and Reels, without filming every week.",
    headline: "Record once. Share your perspective every week.",
    intro:
      "One 30-minute interview a month becomes six AI avatar reels and eight LinkedIn posts in your voice, with the scripts, captions, covers and a posting calendar done for you.",
    includes: [
      "6 AI avatar reels",
      "8 LinkedIn text posts",
      "One 30-minute founder interview",
      "Scripts and captions",
      "Covers for every reel",
      "A monthly content calendar",
    ],
    example: "A fintech founder's month: six reels on lending myths and eight posts from one interview.",
    inputs: [
      "Your time for one 30-minute interview a month.",
      "Your written consent to create and use an AI avatar and voice of you.",
      "An approved Genesis AI avatar of you. If you don't have one yet, we confirm the setup and its cost with you before you pay.",
    ],
    excludes: [
      "Posting to your accounts: we deliver the assets and the calendar; you or your team publish them.",
      "Paid promotion, community management and replies.",
      "Filming. This plan is built on your AI avatar and your interview.",
    ],
    schedule: [
      "Interview in the first week of each billing month.",
      "Scripts for approval, then reels and posts delivered across the month to the calendar.",
    ],
    revisions: "One consolidated revision round per reel and post, as in our Terms & Conditions.",
    sample: { poster: "/work/posters/32-adv-bharat-ailab-1.jpg", video: "/work/clips/32-adv-bharat-ailab-1.mp4", caption: "AI avatar reel · Advocate Bharat (a client's digital avatar)", href: "/case-studies/advocate-bharat" },
    custom: { division: "ai-lab", label: "Need something custom?", scope: "Founder content with an AI avatar (from AI Founder Branding)" },
    vertical: "ai-labs",
    open: ["Whether a new avatar setup is included or charged separately, and its price.", "Delivery days within the month."],
  },
  {
    slug: "performance-ad-creatives",
    audience: "Brands",
    name: "Performance Ad Creatives",
    monthly: 49999,
    job: "Fresh ad variations from the footage you already have.",
    headline: "Test different openings with the footage you already have.",
    intro:
      "Each month: four original video edits, each with an alternate opening to test, plus six static creatives and eight copy options. One creative review keeps it pointed at what's working.",
    includes: [
      "4 original video edits",
      "4 alternate openings (one per edit): 4 originals + 4 variations",
      "6 static creatives",
      "8 copy options",
      "One monthly creative review",
    ],
    example: "A D2C skincare brand's month: four edits from last quarter's shoot, each with a second hook to test.",
    inputs: [
      "Footage you own or are licensed to use, product images and your brand guidelines.",
      "Your ad account learnings, if you'd like the review to use them.",
    ],
    excludes: [
      "Filming or new shoots (start a Studios project for that).",
      "Creator sourcing.",
      "Media spend, ad buying and campaign management.",
      "Any guarantee of advertising results.",
    ],
    schedule: [
      "Footage and brief in at the start of each billing month.",
      "Edits and statics delivered across the month; the creative review at month end.",
    ],
    revisions: "One consolidated revision round per edit and static, as in our Terms & Conditions.",
    sample: { poster: "/work/posters/22-abhi-ka-star.jpg", video: "/work/clips/22-abhi-ka-star.mp4", caption: "Sample edit · ABHI Ka Star", href: "/case-studies/abhi-ka-star" },
    sample2: { poster: "/work/posters/abhi-reels-sept-harlem-shake.jpg", video: "/work/clips/abhi-reels-sept-harlem-shake.mp4", caption: "Sample edit · ABHI reel" },
    custom: { division: "studios", label: "Need a shoot instead?", scope: "Ad creatives with a new shoot (from Performance Ad Creatives)" },
    vertical: "studios",
    open: ["Delivery days within the month."],
  },
  {
    slug: "white-label-ai-production",
    audience: "Agencies",
    name: "White-label AI Production",
    monthly: 44999,
    job: "AI presenter videos your agency delivers under its own name.",
    headline: "Deliver AI presenter videos under your agency's brand.",
    intro:
      "Eight AI presenter videos a month across up to two of your clients' brands, with voiceovers, basic editing, subtitles and two brand templates. Nothing carries Genesis's name.",
    includes: [
      "8 AI presenter videos in total",
      "Up to 2 brands",
      "Voiceovers",
      "Basic editing and subtitles",
      "2 brand templates",
    ],
    example: "An agency's month: five explainers for a bank client and three product videos for a D2C client.",
    inputs: [
      "Approved scripts for every video.",
      "Each brand's assets, and the rights to use them.",
      "The presenter: one of our stock presenters, or a person who has given written consent.",
    ],
    excludes: [
      "More than two brands a month (send a brief for more).",
      "Custom campaigns, scripting and strategy.",
      "Unlimited edits.",
    ],
    schedule: ["Scripts in at the start of each billing month.", "Videos delivered across the month in a shared delivery folder per brand."],
    revisions: "One consolidated revision round per video, as in our Terms & Conditions.",
    sample: { poster: "/work/posters/30-sinet-ailabs-1.jpg", video: "/work/clips/30-sinet-ailabs-1.mp4", caption: "AI-produced video · SINet Seervi Township", href: "/case-studies/sinet-seervi-township" },
    custom: { division: "ai-lab", label: "Need more than two brands?", scope: "White-label AI presenter videos for more than two brands (from White-label AI Production)" },
    vertical: "ai-labs",
    open: ["Presenter setup: which stock presenters are offered, and the cost of a custom one.", "Delivery days within the month."],
  },
];

export const findSubscription = (slug: string) => subscriptions.find((item) => item.slug === slug);

export const subscriptionPath = (slug: SubscriptionSlug) => `/subscriptions/${slug}`;

/** The cart/checkout id: one per product, never shared with an older plan. */
export const subscriptionProductId = (slug: SubscriptionSlug) => `subscription.${slug}`;

export const PUBLIC_PRODUCT_IDS: ReadonlySet<string> = new Set(subscriptions.map((item) => subscriptionProductId(item.slug)));

export const rupee = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
