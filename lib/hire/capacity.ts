import "server-only";

import { getPrisma, isDatabaseConfigured } from "@/lib/db";

import { subscriptionProductId, subscriptions, type SubscriptionSlug } from "./subscriptions";

/**
 * MONTHLY CAPACITY FOR THE THREE SUBSCRIPTIONS (Genesis, 20 Dec 2026).
 *
 * Starting limits: 4 founder clients, 3 performance clients, 2 agency
 * clients, 9 in all, per calendar month (India time). They live in the CRM
 * settings table under `subscription-capacity`, so the team can change them
 * without a deploy, e.g.
 *   {"perProduct":{"ai-founder-branding":4,"performance-ad-creatives":3,"white-label-ai-production":2},"total":9}
 *
 * WHAT A SEAT IS. A paid order for the product created this month, or a
 * checkout started in the last HOLD_MINUTES that hasn't failed: a buyer at
 * the payment screen keeps their seat while they pay, and an abandoned one
 * frees it again after the hold.
 *
 * ATOMIC. `reserveSeat` takes a Postgres advisory lock for the length of a
 * transaction, counts, and writes the hold inside it, so two buyers racing
 * for the last seat cannot both get it. No new tables: holds are rows in the
 * same settings table, keyed `capacity-hold:<reference>`.
 *
 * WITHOUT A DATABASE (local development) every product reads as open and
 * nothing is reserved; checkout itself has no keys there either.
 */

export const CAPACITY_KEY = "subscription-capacity";
const HOLD_PREFIX = "capacity-hold:";
const HOLD_MINUTES = 30;
/** Any number unique to this lock across the app. */
const LOCK_ID = 4_771_190_220;

export type Limits = { perProduct: Record<SubscriptionSlug, number>; total: number };

export const DEFAULT_LIMITS: Limits = {
  perProduct: { "ai-founder-branding": 4, "performance-ad-creatives": 3, "white-label-ai-production": 2 },
  total: 9,
};

type Hold = { slug: SubscriptionSlug; month: string; at: number };

/** "2026-12" in India time. */
export function monthKey(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 3_600_000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The first instant of that India-time month, in UTC. */
function monthStart(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1) - 5.5 * 3_600_000);
}

export function parseLimits(raw: string | null | undefined): Limits {
  const limits: Limits = { perProduct: { ...DEFAULT_LIMITS.perProduct }, total: DEFAULT_LIMITS.total };
  if (!raw) return limits;
  try {
    const value = JSON.parse(raw) as Partial<Limits>;
    for (const item of subscriptions) {
      const n = value.perProduct?.[item.slug];
      if (typeof n === "number" && Number.isInteger(n) && n >= 0) limits.perProduct[item.slug] = n;
    }
    if (typeof value.total === "number" && Number.isInteger(value.total) && value.total >= 0) limits.total = value.total;
  } catch {
    /* A bad setting falls back to the defaults rather than opening everything. */
  }
  return limits;
}

type Client = Pick<ReturnType<typeof getPrisma>, "appSetting" | "order">;

/** Seats taken this month, per product, counting each order reference once. */
async function taken(db: Client, month: string) {
  const since = monthStart(month);
  const ids = subscriptions.map((item) => subscriptionProductId(item.slug));
  const [paid, failed, holds] = await Promise.all([
    db.order.findMany({
      where: { status: "PAID", createdAt: { gte: since }, lines: { some: { productId: { in: ids } } } },
      select: { reference: true, lines: { where: { productId: { in: ids } }, select: { productId: true } } },
    }),
    db.order.findMany({
      where: { status: { in: ["FAILED", "CANCELLED", "REFUNDED"] }, createdAt: { gte: new Date(Date.now() - HOLD_MINUTES * 60_000) } },
      select: { reference: true },
    }),
    db.appSetting.findMany({ where: { key: { startsWith: HOLD_PREFIX } } }),
  ]);
  const seats = new Map<string, SubscriptionSlug>();
  for (const order of paid) {
    const slug = subscriptions.find((item) => order.lines.some((line) => line.productId === subscriptionProductId(item.slug)))?.slug;
    if (slug) seats.set(order.reference, slug);
  }
  const dead = new Set(failed.map((order) => order.reference));
  const cutoff = Date.now() - HOLD_MINUTES * 60_000;
  for (const row of holds) {
    const reference = row.key.slice(HOLD_PREFIX.length);
    try {
      const hold = JSON.parse(row.value) as Hold;
      if (hold.month === month && hold.at >= cutoff && !dead.has(reference)) seats.set(reference, hold.slug);
    } catch {
      /* ignore a malformed hold */
    }
  }
  const per = Object.fromEntries(subscriptions.map((item) => [item.slug, 0])) as Record<SubscriptionSlug, number>;
  for (const slug of seats.values()) per[slug] += 1;
  return { per, total: seats.size };
}

export type Availability = Record<SubscriptionSlug, { open: boolean; left: number }>;

/** What the pages show: open or waitlist, per product. Read-only; never blocks. */
export async function availability(): Promise<Availability> {
  const open = Object.fromEntries(subscriptions.map((item) => [item.slug, { open: true, left: DEFAULT_LIMITS.perProduct[item.slug] }])) as Availability;
  if (!isDatabaseConfigured()) return open;
  try {
    const db = getPrisma();
    const month = monthKey();
    const [setting, used] = await Promise.all([db.appSetting.findUnique({ where: { key: CAPACITY_KEY } }), taken(db, month)]);
    const limits = parseLimits(setting?.value);
    const totalLeft = Math.max(0, limits.total - used.total);
    for (const item of subscriptions) {
      const left = Math.min(Math.max(0, limits.perProduct[item.slug] - used.per[item.slug]), totalLeft);
      open[item.slug] = { open: left > 0, left };
    }
    return open;
  } catch (error) {
    console.error("[capacity] read failed", error);
    return open;
  }
}

/**
 * Holds a seat for `reference` if one is free, atomically. Returns false when
 * the product (or the month) is full — checkout then offers the waitlist.
 */
export async function reserveSeat(slug: SubscriptionSlug, reference: string): Promise<boolean> {
  if (!isDatabaseConfigured()) return true;
  const db = getPrisma();
  const month = monthKey();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_ID})`;
    const setting = await tx.appSetting.findUnique({ where: { key: CAPACITY_KEY } });
    const limits = parseLimits(setting?.value);
    const used = await taken(tx, month);
    if (used.per[slug] >= limits.perProduct[slug] || used.total >= limits.total) return false;
    /* Old holds are spent either way (a paid order counts itself), so they're cleared as we go. */
    await tx.appSetting.deleteMany({ where: { key: { startsWith: HOLD_PREFIX }, updatedAt: { lt: new Date(Date.now() - 2 * HOLD_MINUTES * 60_000) } } });
    const hold: Hold = { slug, month, at: Date.now() };
    await tx.appSetting.create({ data: { key: `${HOLD_PREFIX}${reference}`, value: JSON.stringify(hold) } });
    return true;
  });
}

/** Gives a seat back when checkout couldn't start (Razorpay refused, say). */
export async function releaseSeat(reference: string) {
  if (!isDatabaseConfigured()) return;
  await getPrisma()
    .appSetting.delete({ where: { key: `${HOLD_PREFIX}${reference}` } })
    .catch(() => undefined);
}
