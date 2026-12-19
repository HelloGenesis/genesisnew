/**
 * START A PROJECT — the four divisions' briefs, as data. One form engine
 * (components/hire/brief-form) reads this; the server action
 * (app/actions/brief) validates against the same lists, so a question the
 * form asks is a question the server accepts, and nothing else.
 *
 * Genesis, 20 Dec 2026 (the redesign brief): three short steps, the division
 * preselected, conditional questions only when they apply, no payment, no
 * account, no forced budget, and never a face or voice sample in a public
 * form.
 */

import type { DivisionKey } from "./subscriptions";

export type { DivisionKey };

export type Choice = { value: string; label: string; hint?: string };

export type Question = {
  id: string;
  label: string;
  hint?: string;
  kind: "single" | "multi" | "text" | "textarea" | "url" | "number";
  choices?: readonly Choice[];
  placeholder?: string;
  /** Shown only when this returns true for the answers so far (this division's). */
  when?: (answers: Answers) => boolean;
  /** Collapsed under "More detail (optional)". */
  optional?: boolean;
  max?: number;
};

export type Answers = Record<string, string | string[] | undefined>;

export type Division = {
  key: DivisionKey;
  name: string;
  short: string;
  /** The overview page, and its dedicated Start a Project page. */
  path: string;
  briefPath: string;
  /** Plain-language line for menus and the homepage. */
  line: string;
  /** Page two: title, intro, and what happens next. */
  briefTitle: string;
  briefIntro: string;
  /** The step-1 question, and the one that decides the rest. */
  typeQuestion: Question;
  /** Step 2's division questions (most useful first; `optional` ones collapse). */
  questions: readonly Question[];
  /** The confirmation's "what happens next". */
  next: string;
  /** Examples shown beside the form: real work, real slugs. */
  examples: readonly { slug: string; poster: string; title: string; note: string }[];
  /** Subscriptions worth a quiet link on page two. */
  quietLinks?: readonly { slug: string; label: string }[];
  /** The division's accent, from its existing ramp. */
  accent: string;
};

const has = (answers: Answers, id: string, value: string) => {
  const v = answers[id];
  return Array.isArray(v) ? v.includes(value) : v === value;
};

export const divisions: Record<DivisionKey, Division> = {
  influence: {
    key: "influence",
    name: "Genesis Influence",
    short: "Influence",
    path: "/influencer-marketing",
    briefPath: "/influencer-marketing/start-a-project",
    line: "Creator campaigns, celebrity partnerships, UGC and regional activations.",
    briefTitle: "Plan your creator campaign.",
    briefIntro: "Tell us where the content should appear and who it's for. We'll review creator fit and usage rights before we quote.",
    typeQuestion: {
      id: "type",
      label: "What kind of campaign?",
      kind: "multi",
      choices: [
        { value: "influencer", label: "Influencer campaign", hint: "Creators post on their own handles" },
        { value: "celebrity", label: "Celebrity partnership" },
        { value: "ugc", label: "UGC", hint: "Creator-made content for your channels and ads" },
        { value: "regional", label: "Regional activation", hint: "Local creators, local languages" },
      ],
    },
    questions: [
      {
        id: "placement",
        label: "Where should the content appear?",
        kind: "single",
        choices: [
          { value: "brand", label: "On our brand channels and ads" },
          { value: "creators", label: "On the creators' accounts" },
          { value: "both", label: "Both" },
          { value: "unsure", label: "Not decided yet" },
        ],
      },
      { id: "platforms", label: "Platforms", kind: "multi", choices: ["Instagram", "YouTube", "LinkedIn", "X", "Moj / Josh", "Other"].map((p) => ({ value: p, label: p })) },
      {
        id: "creators",
        label: "Roughly how many creators?",
        kind: "single",
        choices: ["1–5", "6–20", "21–50", "50+", "Not sure"].map((c) => ({ value: c, label: c })),
        optional: true,
      },
      { id: "audience", label: "Who should it reach?", kind: "text", placeholder: "e.g. first-job earners in Tier 2 cities", optional: true, max: 200 },
      { id: "markets", label: "Markets or cities", kind: "text", optional: true, max: 200 },
      { id: "languages", label: "Languages", kind: "text", placeholder: "e.g. Hindi, Marathi, English", optional: true, max: 200 },
      {
        id: "usage",
        label: "How long will you use the content in paid ads?",
        kind: "single",
        choices: ["Not in ads", "1 month", "3 months", "6 months", "12 months", "Not sure"].map((c) => ({ value: c, label: c })),
        when: (a) => has(a, "placement", "brand") || has(a, "placement", "both") || has(a, "type", "ugc"),
        optional: true,
      },
    ],
    next: "We'll review creator fit and usage rights, then come back to you with a plan and a quote.",
    examples: [
      { slug: "mahindra-finance-shubh-utsav", poster: "/work/posters/7-shubhutsav-1.jpg", title: "Mahindra Finance · Shubh Utsav", note: "130+ creator videos in three days" },
      { slug: "abhi-jump-for-health-2024", poster: "/work/posters/3-jumpforhealth-2024-1.jpg", title: "Jump For Health 2024", note: "Lead creators, then a UGC network" },
    ],
    accent: "#f2607e",
  },
  studios: {
    key: "studios",
    name: "Genesis Studios",
    short: "Studios",
    path: "/content-production",
    briefPath: "/content-production/start-a-project",
    line: "Brand films, event coverage, founder shoots, explainers and editing.",
    briefTitle: "Tell us what you want to film or edit.",
    briefIntro: "A shoot, an edit of footage you already have, animation, or a mix. We'll come back with a production scope and an estimate.",
    typeQuestion: {
      id: "type",
      label: "Do you need a shoot, editing, animation or a mix?",
      kind: "single",
      choices: [
        { value: "shoot", label: "A shoot" },
        { value: "edit", label: "Editing my footage" },
        { value: "animation", label: "Animation or motion graphics" },
        { value: "mix", label: "A mix" },
      ],
    },
    questions: [
      {
        id: "format",
        label: "What are you making?",
        kind: "multi",
        choices: ["Brand film", "Event coverage", "Founder shoot", "Explainer", "Motion graphics", "Social cut-downs"].map((c) => ({ value: c, label: c })),
      },
      { id: "city", label: "Shoot city", kind: "text", placeholder: "e.g. Mumbai", when: (a) => has(a, "type", "shoot") || has(a, "type", "mix"), max: 80 },
      { id: "shootDates", label: "Shoot dates, if fixed", kind: "text", placeholder: "e.g. 14–15 Feb, or flexible", when: (a) => has(a, "type", "shoot") || has(a, "type", "mix"), optional: true, max: 120 },
      { id: "footage", label: "What footage do you have?", kind: "text", placeholder: "e.g. 3 hours of event footage, 4K", when: (a) => has(a, "type", "edit") || has(a, "type", "mix"), max: 200 },
      { id: "outputs", label: "What should we deliver?", kind: "text", placeholder: "e.g. one 90-second film and six reels", when: (a) => has(a, "type", "edit") || has(a, "type", "mix") || has(a, "type", "animation"), optional: true, max: 200 },
      { id: "ratios", label: "Aspect ratios", kind: "multi", choices: ["16:9", "9:16", "1:1", "4:5"].map((c) => ({ value: c, label: c })), optional: true },
    ],
    next: "We'll put together a production scope and an estimate, and confirm crew and dates if you're shooting.",
    examples: [
      { slug: "mahindra-finance-founders-day-2025", poster: "/work/posters/studios-mahindra-cut-44.jpg", title: "Mahindra Finance · Founders' Day", note: "On-ground shoot to a 9:16 highlight" },
      { slug: "abhi-world-menopause-day", poster: "/work/posters/1-final-menopause-abhi.jpg", title: "ABHI · World Menopause Day", note: "Shoot and post-production" },
    ],
    quietLinks: [{ slug: "performance-ad-creatives", label: "Already have footage and need ads every month? Performance Ad Creatives" }],
    accent: "#f5923e",
  },
  "ai-lab": {
    key: "ai-lab",
    name: "Genesis AI Lab",
    short: "AI Lab",
    path: "/ai-content-automation",
    briefPath: "/ai-content-automation/start-a-project",
    line: "AI avatars, AI films, product visuals, localisation and automation.",
    briefTitle: "What would you like to create with AI?",
    briefIntro: "Tell us what you have in mind. We'll assess feasibility and what we'd need from you. Please don't upload faces or voices here: we collect those securely once a project starts.",
    typeQuestion: {
      id: "type",
      label: "What would you like to create?",
      kind: "multi",
      choices: [
        { value: "avatar", label: "A digital avatar of a real person" },
        { value: "character", label: "An original character or virtual presenter" },
        { value: "film", label: "An AI campaign film" },
        { value: "visuals", label: "Product visuals" },
        { value: "localisation", label: "Localisation into other languages" },
        { value: "automation", label: "Workflow automation" },
      ],
    },
    questions: [
      {
        id: "permission",
        label: "Has the person agreed to an AI avatar of them?",
        kind: "single",
        choices: [
          { value: "secured", label: "Yes, permission is secured" },
          { value: "pending", label: "We're asking them" },
          { value: "guidance", label: "We need guidance" },
        ],
        when: (a) => has(a, "type", "avatar"),
      },
      { id: "languages", label: "Languages", kind: "text", placeholder: "e.g. English, Hindi, Tamil", when: (a) => ["avatar", "character", "film", "localisation"].some((v) => has(a, "type", v)), max: 200 },
      { id: "versions", label: "How many versions or videos?", kind: "text", placeholder: "e.g. 20 explainers", when: (a) => ["avatar", "character", "film", "localisation", "visuals"].some((v) => has(a, "type", v)), optional: true, max: 120 },
      { id: "channels", label: "Where will it be used?", kind: "text", placeholder: "e.g. Instagram, website, sales decks", when: (a) => ["avatar", "character", "film", "visuals", "localisation"].some((v) => has(a, "type", v)), optional: true, max: 200 },
      { id: "repeats", label: "What happens again and again that you'd like automated?", kind: "textarea", when: (a) => has(a, "type", "automation"), max: 600 },
      { id: "tools", label: "Which tools are involved?", kind: "text", placeholder: "e.g. Google Sheets, HubSpot, WhatsApp", when: (a) => has(a, "type", "automation"), optional: true, max: 200 },
    ],
    next: "We'll assess feasibility and tell you exactly what we'd need. Anything involving a real person's face or voice is collected through secure onboarding, after consent, before production.",
    examples: [
      { slug: "abhi-activ-yuva-adi-and-diya", poster: "/work/posters/8-activ-yuva-male-vo-launch-film-24.jpg", title: "Activ Yuva · Adi and Diya", note: "Two AI avatars, 17M+ views" },
      { slug: "custom-ai-avatar-prototypes", poster: "/work/posters/23-tanvi-ailab-1.jpg", title: "Tanvi, Reimagined", note: "Prototype: a digital avatar for fashion" },
    ],
    quietLinks: [
      { slug: "ai-founder-branding", label: "Founder content every month? AI Founder Branding" },
      { slug: "white-label-ai-production", label: "An agency? White-label AI Production" },
    ],
    accent: "#b45ce0",
  },
  "brand-design": {
    key: "brand-design",
    name: "Genesis Brand & Design",
    short: "Brand & Design",
    path: "/brand-design",
    briefPath: "/brand-design/start-a-project",
    line: "Identities, refreshes, campaign design, pitch decks and ongoing design.",
    briefTitle: "What are you launching or changing?",
    briefIntro: "Tell us what you need and what matters first. We'll review your priorities and recommend a scope.",
    typeQuestion: {
      id: "type",
      label: "What do you need?",
      kind: "single",
      choices: [
        { value: "identity", label: "A new identity" },
        { value: "refresh", label: "A brand refresh" },
        { value: "campaign", label: "Campaign design" },
        { value: "deck", label: "A pitch deck" },
        { value: "ongoing", label: "Ongoing design" },
      ],
    },
    questions: [
      {
        id: "guidelines",
        label: "Do you have brand guidelines?",
        kind: "single",
        choices: [
          { value: "yes", label: "Yes" },
          { value: "partly", label: "Some, not complete" },
          { value: "no", label: "No" },
        ],
      },
      { id: "where", label: "Where will the design appear?", kind: "multi", choices: ["Social", "Website", "Print", "Packaging", "Presentations", "Events and signage"].map((c) => ({ value: c, label: c })) },
      { id: "first", label: "Which assets matter first?", kind: "text", placeholder: "e.g. logo, then social templates", max: 200 },
      { id: "slides", label: "About how many slides?", kind: "number", when: (a) => has(a, "type", "deck"), max: 4 },
      { id: "reference", label: "Your website or a reference link", kind: "url", optional: true, max: 300 },
    ],
    next: "We'll review your priorities and recommend a scope, with a timeline and a quote.",
    examples: [
      { slug: "tripgate", poster: "/work/posters/39-tripgatee-brand-design-1.jpg", title: "TripGatee", note: "Identity, guidelines and social" },
      { slug: "activ-health-app-logo", poster: "/brand/activ-health/5.png", title: "Activ Health app", note: "Logo refresh" },
    ],
    accent: "#e0b021",
  },
};

export const DIVISION_ORDER: readonly DivisionKey[] = ["influence", "studios", "ai-lab", "brand-design"];

export const isDivision = (value: unknown): value is DivisionKey => typeof value === "string" && value in divisions;

/** The questions that apply to a division's answers right now. */
export function visibleQuestions(division: DivisionKey, answers: Answers): Question[] {
  return [divisions[division].typeQuestion, ...divisions[division].questions].filter((q) => !q.when || q.when(answers));
}

export const CURRENCIES = ["INR", "USD", "AED", "SAR", "EUR", "GBP"] as const;
export type BriefCurrency = (typeof CURRENCIES)[number];

export const REPLY_METHODS = [
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp" },
] as const;
export type ReplyMethod = (typeof REPLY_METHODS)[number]["value"];

/** "Inspired by…": where the brief started, carried from a case study or a subscription. Never personal. */
export type BriefReference = { kind: "case" | "subscription"; id: string; label: string; clip?: string };

/** What the form sends. Personal details never go in a URL or an analytics event. */
export type BriefPayload = {
  divisions: DivisionKey[];
  /** Each chosen division's answers, keyed by question id. */
  answers: Partial<Record<DivisionKey, Answers>>;
  /** "Help me decide" — the visitor wasn't sure which division. */
  helpDecide: boolean;
  success: string;
  briefLink: string;
  timing: "date" | "flexible";
  date: string;
  budget: string;
  currency: BriefCurrency;
  budgetGuidance: boolean;
  name: string;
  organisation: string;
  method: ReplyMethod;
  email: string;
  phone: string;
  marketing: boolean;
  reference: BriefReference | null;
  /** Non-personal source context: the page, and campaign tags. */
  sourcePath: string;
  campaign: Record<string, string>;
  /** When the form mounted (spam timing), and a per-visit id so a double tap sends once. */
  startedAt: number;
  attempt: string;
};

/** Only the answers to questions that apply — anything left over from a changed choice is dropped. */
export function cleanAnswers(division: DivisionKey, raw: Answers | undefined): Answers {
  const answers = raw ?? {};
  const out: Answers = {};
  /* Two passes: the type answer decides which of the rest apply. */
  for (const q of visibleQuestions(division, answers)) {
    const v = answers[q.id];
    if (v === undefined) continue;
    if (q.kind === "multi") {
      const allowed = new Set((q.choices ?? []).map((c) => c.value));
      const list = (Array.isArray(v) ? v : [v]).filter((x) => allowed.has(x)).slice(0, 12);
      if (list.length) out[q.id] = list;
    } else if (q.kind === "single") {
      const value = Array.isArray(v) ? v[0] : v;
      if (value && (q.choices ?? []).some((c) => c.value === value)) out[q.id] = value;
    } else {
      const value = (Array.isArray(v) ? v.join(", ") : v).trim().slice(0, q.max ?? 300);
      if (value) out[q.id] = value;
    }
  }
  return out;
}

/** One answer, in words, for the summary and the CRM note. */
export function answerText(division: DivisionKey, id: string, value: string | string[] | undefined): string {
  const q = [divisions[division].typeQuestion, ...divisions[division].questions].find((x) => x.id === id);
  if (!q || value === undefined) return "";
  const label = (v: string) => q.choices?.find((c) => c.value === v)?.label ?? v;
  return Array.isArray(value) ? value.map(label).join(", ") : label(value);
}

export function questionLabel(division: DivisionKey, id: string) {
  return [divisions[division].typeQuestion, ...divisions[division].questions].find((x) => x.id === id)?.label ?? id;
}

/** UTM-style tags only, and only short safe values: no free text, no personal data. */
export const CAMPAIGN_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"] as const;

/** The older catalogue's vertical keys (lib/verticals) → the four divisions here. */
export const DIVISION_FOR_VERTICAL = {
  influence: "influence",
  studios: "studios",
  "ai-labs": "ai-lab",
  "brand-design": "brand-design",
} as const satisfies Record<string, DivisionKey>;

/** The division whose pages a path is under, if any. */
export function divisionForPath(pathname: string): DivisionKey | undefined {
  return DIVISION_ORDER.find((key) => pathname === divisions[key].path || pathname.startsWith(`${divisions[key].path}/`));
}
