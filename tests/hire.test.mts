/**
 * THE TWO WAYS TO HIRE (no database needed): the three subscriptions'
 * prices at checkout, one subscription per order, the brief's conditional
 * questions, and the capacity settings.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { findProduct, priceCart } from "../lib/cart";
import { DEFAULT_LIMITS, monthKey, parseLimits } from "../lib/hire/capacity";
import { cleanAnswers, divisionForPath, visibleQuestions } from "../lib/hire/briefs";
import { PUBLIC_PRODUCT_IDS, subscriptionProductId, subscriptions } from "../lib/hire/subscriptions";

test("the three subscriptions are in the catalogue at their fixed monthly price", () => {
  assert.equal(PUBLIC_PRODUCT_IDS.size, 3);
  const prices = Object.fromEntries(subscriptions.map((s) => [s.slug, s.monthly]));
  assert.deepEqual(prices, { "ai-founder-branding": 29999, "performance-ad-creatives": 49999, "white-label-ai-production": 44999 });
  for (const s of subscriptions) {
    const product = findProduct(subscriptionProductId(s.slug));
    assert.ok(product?.fixedMonthly, s.slug);
    assert.equal(product?.amount, s.monthly);
  }
});

test("a subscription is charged monthly at its price plus GST, whatever billing the browser asks for", () => {
  const order = priceCart([{ id: subscriptionProductId("ai-founder-branding"), qty: 3, billing: "quarterly" }], { country: "IN" });
  assert.equal(order.billing, "monthly");
  assert.equal(order.lines[0]!.qty, 1);
  assert.equal(order.recurring.taxable, 29999);
  assert.equal(order.recurring.total, 29999 + Math.round(29999 * 0.18));
});

test("one order holds one subscription: the later one wins", () => {
  const order = priceCart(
    [
      { id: subscriptionProductId("ai-founder-branding"), qty: 1 },
      { id: subscriptionProductId("performance-ad-creatives"), qty: 1 },
    ],
    { country: "IN" },
  );
  assert.deepEqual(order.lines.map((l) => l.id), [subscriptionProductId("performance-ad-creatives")]);
  assert.equal(order.recurring.taxable, 49999);
});

test("export clients pay no GST on a subscription", () => {
  const order = priceCart([{ id: subscriptionProductId("white-label-ai-production"), qty: 1 }], { country: "AE" });
  assert.equal(order.recurring.tax, 0);
  assert.equal(order.recurring.total, 44999);
});

test("the AI Lab's consent question appears only for a real person's avatar", () => {
  const ids = (answers: Record<string, string | string[]>) => visibleQuestions("ai-lab", answers).map((q) => q.id);
  assert.ok(!ids({ type: ["visuals"] }).includes("permission"));
  assert.ok(ids({ type: ["avatar"] }).includes("permission"));
  assert.ok(ids({ type: ["automation"] }).includes("repeats"));
  assert.ok(!ids({ type: ["avatar"] }).includes("repeats"));
});

test("answers to questions that no longer apply are dropped, and unknown choices too", () => {
  const clean = cleanAnswers("studios", { type: "edit", city: "Mumbai", footage: "2 hours", format: ["Brand film", "Hacked"], bogus: "x" });
  assert.deepEqual(clean, { type: "edit", footage: "2 hours", format: ["Brand film"] });
});

test("a division page and its brief page belong to that division", () => {
  assert.equal(divisionForPath("/influencer-marketing"), "influence");
  assert.equal(divisionForPath("/ai-content-automation/start-a-project"), "ai-lab");
  assert.equal(divisionForPath("/pricing"), undefined);
});

test("capacity settings: defaults 4 / 3 / 2, 9 in all; bad values fall back", () => {
  assert.deepEqual(parseLimits(undefined), DEFAULT_LIMITS);
  assert.deepEqual(parseLimits("not json"), DEFAULT_LIMITS);
  const custom = parseLimits(JSON.stringify({ perProduct: { "ai-founder-branding": 6, "performance-ad-creatives": -1 }, total: 12 }));
  assert.equal(custom.perProduct["ai-founder-branding"], 6);
  assert.equal(custom.perProduct["performance-ad-creatives"], 3);
  assert.equal(custom.total, 12);
});

test("months are counted in India time", () => {
  /* 31 Dec 2026, 19:00 UTC is 1 Jan 2027, 00:30 in India. */
  assert.equal(monthKey(new Date(Date.UTC(2026, 11, 31, 19, 0))), "2027-01");
  assert.equal(monthKey(new Date(Date.UTC(2026, 11, 31, 18, 0))), "2026-12");
});
