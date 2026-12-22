/**
 * BRIEF TYPES (Genesis, 21 Dec 2026, after Workamajig's intake forms): the
 * shared questions live on the brief itself; each type adds its own. Edit the
 * lists here — answers are stored by key, so renaming a label keeps old data.
 */

export type BriefQuestion = { key: string; label: string; kind: "text" | "textarea" | "date" | "yesno"; hint?: string; required?: boolean };
export type BriefType = { key: string; label: string; template?: string; questions: BriefQuestion[] };

export const BRIEF_TYPES: BriefType[] = [
  {
    key: "ai-video",
    label: "AI video / avatar",
    template: "ai-avatar",
    questions: [
      { key: "avatar", label: "Avatar or presenter", kind: "text", hint: "Whose likeness, or a stock avatar." },
      { key: "likenessConsent", label: "Consent for likeness and voice is signed", kind: "yesno", required: true, hint: "Needed before any avatar or voice clone is made." },
      { key: "consentEvidence", label: "Where the consent is", kind: "text", hint: "Link to the signed form." },
      { key: "voice", label: "Voice", kind: "text", hint: "Clone, stock voice, or language and accent." },
      { key: "script", label: "Script status", kind: "text", hint: "Client sends it, or we write it." },
      { key: "languages", label: "Languages", kind: "text" },
    ],
  },
  {
    key: "influencer",
    label: "Influencer campaign",
    template: "influencer-campaign",
    questions: [
      { key: "creatorAudience", label: "Creator audience", kind: "textarea", hint: "Cities, age, interests, follower range.", required: true },
      { key: "exclusions", label: "Exclusions", kind: "textarea", hint: "Competitors, categories or creators to avoid." },
      { key: "creatorDeliverables", label: "Per creator", kind: "textarea", hint: "Reels, stories, posts, collab tag.", required: true },
      { key: "usage", label: "Usage rights", kind: "text", hint: "Organic only, paid ads, how long." },
      { key: "disclosure", label: "Disclosure", kind: "text", hint: "#ad / paid partnership label." },
    ],
  },
  {
    key: "production",
    label: "Shoot / production",
    template: "studio-shoot",
    questions: [
      { key: "shootDates", label: "Shoot dates", kind: "text", required: true },
      { key: "location", label: "Location", kind: "text" },
      { key: "cast", label: "Cast and talent", kind: "textarea" },
      { key: "formats", label: "Formats and lengths", kind: "text", hint: "16:9 60s, 9:16 30s…" },
      { key: "releases", label: "Model and location releases needed", kind: "yesno" },
    ],
  },
  {
    key: "social",
    label: "Social media",
    template: "monthly-plan",
    questions: [
      { key: "channels", label: "Channels", kind: "text", required: true },
      { key: "cadence", label: "How often", kind: "text", hint: "e.g. 3 posts and 5 stories a week." },
      { key: "pillars", label: "Content pillars", kind: "textarea" },
      { key: "approvals", label: "Who approves posts", kind: "text" },
    ],
  },
  {
    key: "design",
    label: "Brand & design",
    template: "design",
    questions: [
      { key: "sizes", label: "Sizes and formats", kind: "textarea", required: true },
      { key: "brandKit", label: "Brand kit", kind: "text", hint: "Link to logos, fonts, colours." },
      { key: "copy", label: "Copy ready", kind: "yesno" },
    ],
  },
  {
    key: "event",
    label: "Event",
    template: "event",
    questions: [
      { key: "venue", label: "Venue", kind: "text", required: true },
      { key: "eventDate", label: "Event date", kind: "date", required: true },
      { key: "runSheet", label: "Run sheet", kind: "textarea" },
      { key: "suppliers", label: "Suppliers already booked", kind: "textarea" },
    ],
  },
];

export const briefType = (key: string | null | undefined) => BRIEF_TYPES.find((t) => t.key === key);

/** A type's answers from a form (fields named `a.<key>`), and what's required but missing. */
export function readAnswers(key: string | null, get: (name: string) => string | null): { answers: Record<string, string>; missing: string[] } {
  const t = briefType(key);
  if (!t) return { answers: {}, missing: [] };
  const answers: Record<string, string> = {};
  const missing: string[] = [];
  for (const q of t.questions) {
    const v = (get(`a.${q.key}`) ?? "").trim().slice(0, 2000);
    if (v) answers[q.key] = v;
    if (q.required && (!v || (q.kind === "yesno" && v !== "yes"))) missing.push(q.label);
  }
  return { answers, missing };
}

/** Required answers a saved brief is still missing. */
export function briefMissing(b: { kind: string | null; answers: unknown }) {
  const a = (b.answers && typeof b.answers === "object" ? b.answers : {}) as Record<string, string>;
  return readAnswers(b.kind, (n) => a[n.slice(2)] ?? null).missing;
}
