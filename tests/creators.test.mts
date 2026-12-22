import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type Obligation,
  type PlanRow,
  affiliateCommission,
  allocationProblems,
  confirmBlockers,
  consentValid,
  costSplit,
  deliverableDone,
  importKey,
  planDiff,
  planDrafts,
  presetFlags,
  profitOf,
  replacementSplit,
  reuseAllowed,
  rightsEnd,
} from "../lib/crm/creator-rules";

/* The unified brief's creator scenarios, synthetic figures only. */
const TODAY = "2026-12-21";
const L = (r: number) => r * 100;

test("scenario 8: ₹50,000 PO with a ₹20,000 matched bill → ₹20,000 actual, ₹30,000 committed; paying changes neither", () => {
  assert.deepEqual(costSplit([{ committedPaise: L(50_000), billedPaise: L(20_000) }]), { actual: L(20_000), committed: L(30_000), forecast: L(50_000) });
  const p = profitOf(L(500_000), L(400_000));
  assert.equal(p.profit, L(100_000));
  assert.equal(p.margin, 0.2);
  assert.equal(p.markup, 0.25);
  assert.deepEqual(profitOf(0, 0), { profit: 0, margin: null, markup: null });
});

test("scenario 12: 300 approved rows, 3 fail, 297 drafts; repair and replay → 300 unique, nothing sent", () => {
  const rows: PlanRow[] = Array.from({ length: 300 }, (_, i) => ({ lineId: `l${i}`, creatorId: i % 100 === 7 ? null : `c${i}`, name: `Creator ${i}`, feePaise: L(10_000), pricePaise: L(14_000), deliverables: "1 reel" }));
  const first = planDrafts(rows, new Set(), "q1");
  assert.equal(first.create.length, 297);
  assert.equal(first.errors.length, 3);
  const made = new Set(first.create.map((r) => importKey("q1", r.lineId)));
  /* Fix the 3 rows, replay all 300. */
  const fixed = rows.map((r) => (r.creatorId ? r : { ...r, creatorId: `c${r.lineId}` }));
  const again = planDrafts(fixed, made, "q1");
  assert.equal(again.create.length, 3);
  assert.equal(again.skipped.length, 297);
  for (const r of again.create) made.add(importKey("q1", r.lineId));
  assert.equal(made.size, 300);
  /* A third replay creates nothing. */
  assert.equal(planDrafts(fixed, made, "q1").create.length, 0);
});

test("scenario 12: a blank rate is an error, not a ₹0 booking; revisions show their differences", () => {
  const r = planDrafts([{ lineId: "a", creatorId: "c", name: "Asha", feePaise: null, pricePaise: null, deliverables: null }], new Set(), "q");
  assert.match(r.errors[0].why!, /blank is incomplete/);
  const before: PlanRow[] = [{ lineId: "1", creatorId: "a", name: "A", feePaise: L(12_000), pricePaise: null, deliverables: null }, { lineId: "2", creatorId: "b", name: "B", feePaise: L(18_000), pricePaise: null, deliverables: null }];
  const after: PlanRow[] = [{ lineId: "9", creatorId: "a", name: "A", feePaise: L(15_000), pricePaise: null, deliverables: null }, { lineId: "8", creatorId: "c", name: "C", feePaise: L(9_000), pricePaise: null, deliverables: null }];
  assert.deepEqual(planDiff(before, after), { added: ["C"], removed: ["B"], changed: [{ name: "A", from: L(12_000), to: L(15_000) }] });
});

test("confirmation is gated: availability, final fee, rights, consent, conflicts, brand approval", () => {
  const base = { engagement: "UGC", booking: "NEGOTIATING", availability: "AVAILABLE", feePaise: L(10_000), rightsMonths: 2, rightsChannels: ["Meta ads"] };
  assert.deepEqual(confirmBlockers(base, TODAY), []);
  assert.equal(confirmBlockers({ ...base, booking: "DRAFT" }, TODAY).length, 1);
  assert.ok(confirmBlockers({ ...base, availability: "UNKNOWN", feePaise: null }, TODAY).length >= 2);
  assert.ok(confirmBlockers({ ...base, brandApprovalNeeded: true }, TODAY).some((x) => /brand/.test(x)));
});

test("scenario 13: UGC — five approved files handed over, no posts, no tags, no live links; two months of rights", () => {
  const flags = presetFlags("UGC");
  assert.deepEqual(flags, { needsPost: false, needsTag: false, needsLiveLink: false, needsAttendance: false });
  const reel = { ...flags, status: "APPROVED", liveUrl: null, liveVerifiedAt: null, tagVerified: false, attendedAt: null, handedOverAt: "2026-12-20" };
  assert.equal(Array.from({ length: 5 }, () => deliverableDone(reel)).every((r) => r.done), true);
  assert.equal(rightsEnd("2026-12-21", 2), "2027-02-20");
  const rights = { brandId: "A", channels: ["Meta ads"], start: "2026-12-21", months: 2 };
  assert.equal(reuseAllowed(rights, { brandId: "A", channel: "Meta ads", on: "2027-01-15" }).ok, true);
  assert.equal(reuseAllowed(rights, { brandId: "A", channel: "Meta ads", on: "2027-02-21" }).ok, false);
  assert.equal(reuseAllowed(rights, { brandId: "B", channel: "Meta ads", on: "2027-01-15" }).ok, false);
});

test("scenario 14: an approved Reel isn't live until the link and tag are verified; an appearance needs attendance only", () => {
  const reel = { ...presetFlags("INFLUENCER"), status: "APPROVED", liveUrl: null, liveVerifiedAt: null, tagVerified: false, attendedAt: null, handedOverAt: null };
  assert.deepEqual(deliverableDone(reel).missing, ["verified live link", "required tag"]);
  assert.equal(deliverableDone({ ...reel, liveUrl: "https://instagram.com/reel/x", liveVerifiedAt: "2026-12-21", tagVerified: true }).done, true);
  const handover = { needsPost: false, needsTag: false, needsLiveLink: false, needsAttendance: false, status: "APPROVED", liveUrl: null, liveVerifiedAt: null, tagVerified: false, attendedAt: null, handedOverAt: "2026-12-21" };
  assert.equal(deliverableDone(handover).done, true);
  const event = { ...presetFlags("EVENT"), status: "TODO", liveUrl: null, liveVerifiedAt: null, tagVerified: false, attendedAt: "2026-12-20", handedOverAt: null };
  assert.equal(deliverableDone(event).done, true);
});

test("scenario 15: one ₹35,000 agency bill for ₹15,000 + ₹20,000 creators, once; direct claims and other agencies blocked", () => {
  const ob = (id: string, fee: number, payee: Obligation["payee"], allocated = 0): Obligation => ({ id, feePaise: L(fee), payee, allocatedPaise: L(allocated), booking: "CONFIRMED" });
  const agency = { kind: "AGENCY" as const, id: "ag1" };
  const map = new Map([ob("a", 15_000, agency), ob("b", 20_000, agency)].map((o) => [o.id, o]));
  const bill = { payee: agency, amountPaise: L(35_000) };
  assert.deepEqual(allocationProblems(bill, [{ obligationId: "a", amountPaise: L(15_000) }, { obligationId: "b", amountPaise: L(20_000) }], map), []);
  /* Once allocated, a second bill for the same work is over what's left. */
  const after = new Map([ob("a", 15_000, agency, 15_000), ob("b", 20_000, agency, 20_000)].map((o) => [o.id, o]));
  assert.ok(allocationProblems(bill, [{ obligationId: "a", amountPaise: L(15_000) }, { obligationId: "b", amountPaise: L(20_000) }], after).length);
  /* The creator can't bill directly what the agency bills; another agency can't bill at all. */
  assert.ok(allocationProblems({ payee: { kind: "CREATOR", id: "c1" }, amountPaise: L(15_000) }, [{ obligationId: "a", amountPaise: L(15_000) }], map).some((x) => /agency/.test(x)));
  assert.ok(allocationProblems({ payee: { kind: "AGENCY", id: "ag2" }, amountPaise: L(15_000) }, [{ obligationId: "a", amountPaise: L(15_000) }], map).length);
  /* Plus a ₹5,000 editing vendor: total direct cost ₹40,000. */
  assert.equal(costSplit([{ committedPaise: L(35_000), billedPaise: L(35_000) }, { committedPaise: L(5_000), billedPaise: L(5_000) }]).actual, L(40_000));
});

test("scenario 16: barter is non-cash, affiliate returns come off, expired avatar consent blocks use, replacements keep earned fees", () => {
  assert.deepEqual(confirmBlockers({ engagement: "BARTER", booking: "NEGOTIATING", availability: "AVAILABLE", feePaise: null, barterItem: "Skincare kit" }, TODAY), []);
  assert.equal(affiliateCommission(L(100_000), L(20_000), 10), L(8_000));
  assert.equal(affiliateCommission(L(10_000), L(20_000), 10), 0);
  assert.equal(consentValid("2026-12-20", TODAY), false);
  assert.ok(confirmBlockers({ engagement: "AI_AVATAR", booking: "NEGOTIATING", availability: "AVAILABLE", feePaise: L(50_000), rightsMonths: 6, rightsChannels: ["Web"], consentEvidence: "link", consentExpiry: "2026-12-20" }, TODAY).some((x) => /consent/.test(x)));
  assert.deepEqual(replacementSplit(L(20_000), L(5_000)), { keep: L(5_000), release: L(15_000) });
});

test("scenario 4 end: ready to bill only when every piece's latest version is approved", async () => {
  const { readyToBill } = await import("../lib/crm/review-rounds");
  assert.equal(readyToBill([]), false);
  assert.equal(readyToBill([{ title: "Film", version: 1, status: "APPROVED" }, { title: "Film", version: 2, status: "IN_REVIEW" }]), false);
  assert.equal(readyToBill([{ title: "Film", version: 2, status: "APPROVED" }, { title: "Film", version: 1, status: "CHANGES_REQUESTED" }, { title: "Cutdown", version: 1, status: "APPROVED" }]), true);
});

test("the creator portal never selects client prices, margins or internal notes", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../app/(crm)/portal/creator/page.tsx", import.meta.url), "utf8");
  const select = page.slice(page.indexOf("select: { id: true, creatorId"), page.indexOf("const grant ="));
  for (const field of ["clientPricePaise", "commissionPercent", "endReason", "importKey", "conflict", "consentEvidence"]) assert.ok(!select.includes(field), field);
});
