import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

import { securityHeaders } from "./lib/security-headers";

/*
  THE SITE THIS REPLACES. www.genesismedia.co is a Wix site today, and
  everything Google has indexed for Genesis lives at Wix's URLs — read off its
  three sitemaps (pages, blog posts, blog categories) in September 2026. On
  launch day every one of them would 404 and take its standing with it, so
  each is sent, permanently, to the page that now does its job.

  THE BLOG POSTS WERE CASE STUDIES, and most have an exact successor in the
  case-study master: Jump For Health, YogaBAE, The WorldGrad, Vikrant Massey's
  Activ One BTS, UMANG 2024, and the Matcha reel, which the master files under
  All For Health. The two with no written study go to the nearest real page —
  the Mahindra Finance FD film to the index, the NHPS school events to Studios.

  WIX'S DUPLICATE AND TEST PAGES (copy-of-home, blank-1, nil…) go home. They
  carry nothing worth keeping, but a 308 costs nothing and a 404 on a URL
  someone once linked is a small leak.

  Anything under /post/ or /blog/categories/ not named here lands on the
  case-study index rather than a 404: that is what the old blog was.

  Check Search Console's Pages report after launch for any Wix URL with
  impressions that is missing here, and add it.
*/
const WIX_REDIRECTS = [
  // Pages
  { source: "/home", destination: "/" },
  { source: "/landingpage", destination: "/" },
  { source: "/copy-of-landing-page", destination: "/" },
  { source: "/copy-of-home", destination: "/" },
  { source: "/copy-of-home-1", destination: "/" },
  { source: "/copy-of-home-2", destination: "/" },
  { source: "/blank-1", destination: "/" },
  { source: "/blank-2", destination: "/" },
  { source: "/nil", destination: "/" },
  { source: "/app-landing-page", destination: "/" },
  { source: "/members", destination: "/" },
  { source: "/about-3", destination: "/" },
  { source: "/team-3", destination: "/" },
  { source: "/challenges", destination: "/" },
  { source: "/services-7", destination: "/" },
  { source: "/career", destination: "/careers" },
  { source: "/job-form", destination: "/careers" },
  { source: "/contact-us", destination: "/#contact" },
  { source: "/copy-of-contact-us", destination: "/#contact" },
  { source: "/apointments", destination: "/#contact" },
  { source: "/book-online", destination: "/#contact" },
  { source: "/influencer-registration-form", destination: "/creator" },
  { source: "/roster", destination: "/influencer-marketing" },
  { source: "/events", destination: "/content-production" },
  { source: "/work", destination: "/case-studies" },
  // The terms page is back (28 Sep 2026) now the site takes payment; the old spelling lands on it.
  { source: "/terms-conditions", destination: "/terms" },
  { source: "/privacy-policy", destination: "/privacy" },
  // Blog
  { source: "/blog", destination: "/case-studies" },
  { source: "/blog/categories/influencer-marketing-blogs", destination: "/influencer-marketing" },
  { source: "/blog/categories/video-production-by-genesis-media", destination: "/content-production" },
  { source: "/blog/categories/events-by-genesis-media", destination: "/content-production" },
  { source: "/blog/categories/:category*", destination: "/case-studies" },
  { source: "/post/how-influencer-power-jumpstarted-a-health-movement-aditya-birla-capital-health-insurance-s-jumpf", destination: "/case-studies/abhi-jump-for-health-2023" },
  { source: "/post/yogabae-activ-living-case-study", destination: "/case-studies/abhi-yogabae" },
  { source: "/post/world-grad-case-study", destination: "/case-studies/the-worldgrad" },
  { source: "/post/behind-the-scenes-vikrant-massey-brings-activ-one-to-life", destination: "/case-studies/activ-one-bts-with-vikrant-massey" },
  { source: "/post/celebrating-umang-2024", destination: "/case-studies/umang-2024" },
  { source: "/post/matcha-for-focus-energy-mood-abhi-s-instagram-reel-that-led-700k-to-activ-living", destination: "/case-studies/abhi-all-for-health" },
  { source: "/post/delivering-impeccable-school-functions-nhps", destination: "/content-production" },
  { source: "/post/:post*", destination: "/case-studies" },
].map((redirect) => ({ ...redirect, permanent: true }));

/*
  OLD PRICING ADDRESSES (Genesis, 20 Dec 2026: the redesign). Division
  pricing is gone: each division now has a dedicated Start a Project page,
  and /pricing compares only the three monthly subscriptions. So the first
  pricing brief's per-vertical pages, and /pricing?v=<vertical> links from
  the second, open that division's project brief. Old #pricing / #plans
  anchors on a division page are caught in the browser (LegacyHash).
*/
const PROJECT_PAGE = {
  influence: "/influencer-marketing/start-a-project",
  "ai-labs": "/ai-content-automation/start-a-project",
  studios: "/content-production/start-a-project",
  "brand-design": "/brand-design/start-a-project",
} as const;

const PRICING_REDIRECTS = [
  ...Object.entries(PROJECT_PAGE).map(([vertical, destination]) => ({ source: `/pricing/${vertical}`, destination })),
  ...Object.entries(PROJECT_PAGE).map(([vertical, destination]) => ({
    source: "/pricing",
    has: [{ type: "query" as const, key: "v", value: vertical }],
    destination,
  })),
  { source: "/subscriptions", destination: "/pricing" },
].map((redirect) => ({ ...redirect, permanent: true }));

const nextConfig: NextConfig = {
  /* A second dev server or a check build beside a running one gets its own folder (NEXT_DIST_DIR), so they never share .next. */
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  reactStrictMode: true,

  // `googleapis` is a very large CJS package that should not be traced into
  // the serverless bundle; Next loads it from node_modules at runtime instead.
  serverExternalPackages: ["googleapis", "@sparticuz/chromium", "puppeteer-core"],

  // Chromium's compressed browser (lib/crm/pdf) is read from disk, never
  // imported, so tracing misses it ("…@sparticuz/chromium/bin does not
  // exist" on Vercel). PDFs are made from the CRM's quote and invoice pages.
  outputFileTracingIncludes: {
    "/admin/**": ["./node_modules/@sparticuz/chromium/bin/**"],
  },

  images: {
    /**
     * YouTube still frames for the journal's video-linked articles. Scoped to
     * the thumbnail host only — a permissive pattern here would let any URL
     * in the app become an optimisation request against arbitrary origins.
     */
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
    ],
  },

  /*
    THE PAGES THAT FOLDED INTO THE LANDING PAGE. Genesis asked for everything
    except the two forms to live on the one page, so these routes are gone.
    Anyone arriving on an old link — a shared project, a bookmarked case study,
    a search result — lands on the section that replaced it, not on a 404.

    THE SLUG PATTERNS ARE DELIBERATELY NARROW, and that is the part to keep.
    Next checks redirects BEFORE /public, and /public has live files under two
    of these prefixes: every video at /work/clips/<n>.mp4 and every avatar
    portrait at /avatars/<name>.jpg. `/work/:slug*` would have redirected the
    whole catalogue's footage and `/avatars/:slug` every portrait. Matching one
    segment of letters, digits and hyphens only — no dot, no slash — catches
    the old page URLs and cannot touch a file.

    Temporary (307), not permanent: the decision is new, and a 308 is cached by
    browsers and search engines long enough to be hard to take back.

    EXCEPT WHERE THE DESTINATION IS NOW A PAGE OF ITS OWN. The divisions and
    the case studies have real URLs again (see divisionPages in
    lib/site-config and lib/case-study-pages), so the routes that used to
    stand for them point there permanently — a 308 is what hands a URL's
    standing on to its replacement. /case-studies/<slug> is no longer
    redirected at all: it is the study's page, and an old slug is redirected
    by the page itself to the study's new name.
  */
  /*
    CRM.GENESISMEDIA.CO (Genesis, 13 Oct 2026: "take the landing page live on
    crm.genesismedia.co"). The CRM's own address opens the reseller page at
    its root; every other path on it is the same site, so /admin works there
    too.
  */
  async rewrites() {
    /*
     * EACH PRODUCT AND DIVISION ON ITS OWN ADDRESS (Genesis, 31 Oct 2026): its
     * page at the root, the rest of the site as it is. Nova by Genesis (and the
     * CRM's old address), then the four divisions; Genesis Elite AI opens the
     * AI page until Elite has its own.
     */
    const HOSTS: [string, string][] = [
      ["crm.genesismedia.co", "/resellers"],
      ["nova.genesismedia.co", "/resellers"],
      ["influence.genesismedia.co", "/influencer-marketing"],
      ["ailab.genesismedia.co", "/ai-content-automation"],
      ["studio.genesismedia.co", "/content-production"],
      ["brandanddesign.genesismedia.co", "/brand-design"],
      ["genesiseliteai.genesismedia.co", "/ai-content-automation"],
    ];
    return { beforeFiles: HOSTS.map(([value, destination]) => ({ source: "/", has: [{ type: "host" as const, value }], destination })) };
  },
  async redirects() {
    const slug = ":slug([a-z0-9-]+)";
    return [
      { source: "/our-work", destination: "/case-studies", permanent: false },
      { source: `/work/${slug}`, destination: "/case-studies", permanent: false },
      { source: `/avatars/${slug}`, destination: "/ai-content-automation", permanent: false },
      { source: "/influencer-campaigns", destination: "/influencer-marketing", permanent: true },
      { source: "/content-creation", destination: "/content-production", permanent: true },
      { source: "/academy", destination: "/", permanent: false },
      { source: "/team", destination: "/", permanent: false },
      { source: `/blog/${slug}`, destination: "/", permanent: false },
      { source: "/style-guide", destination: "/", permanent: false },
      ...WIX_REDIRECTS,
      ...PRICING_REDIRECTS,
    ];
  },

  async headers() {
    return [
      {
        // Applies to every route, including static assets and API handlers.
        source: "/:path*",
        headers: [...securityHeaders],
      },
    ];
  },
};

/**
 * Sentry wraps the config to upload source maps at build time and instrument
 * the server. Source map upload is skipped automatically when
 * SENTRY_AUTH_TOKEN is absent, so local builds work without Sentry set up.
 */
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Quiet unless there is something actionable; CI logs stay readable.
  silent: !process.env.CI,

  // Upload source maps for the client bundle but do not ship them publicly.
  widenClientFileUpload: true,
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },

  // NOTE: `disableLogger` is deliberately omitted. It is deprecated in favour
  // of `webpack.treeshake.removeDebugLogging`, which has no effect under
  // Turbopack — the default bundler in Next 16. Setting either one only emits
  // a deprecation warning on every build without shrinking the bundle.
});
