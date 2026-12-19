"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { captureBrief } from "@/lib/crm/capture";
import { getPrisma, isDatabaseConfigured } from "@/lib/db";
import { findSubscription } from "@/lib/hire/subscriptions";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

/**
 * JOIN A SUBSCRIPTION'S WAITLIST — when a product is full for the month
 * (lib/hire/capacity). A contact submission and a CRM lead, marked as a
 * waitlist, so the team can offer the next place in order. Never a payment.
 */

const schema = z.object({
  slug: z.string().max(60),
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(200),
  attempt: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
});

export async function joinWaitlist(input: z.input<typeof schema>): Promise<{ ok: boolean; message: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Please enter your name and a valid email address." };
  const v = parsed.data;
  const product = findSubscription(v.slug);
  if (!product) return { ok: false, message: "That subscription isn't available." };

  const headerList = await headers();
  const limit = await checkRateLimit(`form:waitlist:${clientIp(headerList)}`);
  if (!limit.success) return { ok: false, message: "Too many tries from this connection. Please wait a minute." };

  if (!isDatabaseConfigured()) {
    return process.env.NODE_ENV === "development"
      ? { ok: true, message: `You're on the ${product.name} waitlist (local test: nothing stored).` }
      : { ok: false, message: "We couldn't add you just now. Please try again shortly." };
  }

  const prisma = getPrisma();
  const preview = process.env.VERCEL_ENV === "preview";
  const earlier = await prisma.contactSubmission.findFirst({ where: { metadata: { path: ["attempt"], equals: v.attempt } }, select: { id: true } });
  if (earlier) return { ok: true, message: `You're on the ${product.name} waitlist.` };

  const record = await prisma.contactSubmission.create({
    data: {
      type: "CONTACT",
      name: v.name,
      email: v.email.toLowerCase(),
      message: `Waitlist: ${product.name}`,
      source: `${preview ? "[preview] " : ""}/subscriptions/${product.slug}`,
      metadata: { kind: "waitlist", attempt: v.attempt, product: product.slug, preview },
    },
    select: { id: true },
  });
  await captureBrief(record.id, {
    name: v.name,
    email: v.email.toLowerCase(),
    phone: null,
    company: null,
    division: null,
    interest: `Waitlist: ${product.name}`,
    valuePaise: product.monthly * 100,
    notes: `${preview ? "[PREVIEW BUILD: a test, not a client]\n" : ""}Joined the waitlist for ${product.name} (₹${product.monthly.toLocaleString("en-IN")}/month): the month was full.`,
  }).catch((error) => console.error("[waitlist] CRM lead failed", error));
  return { ok: true, message: `You're on the ${product.name} waitlist. We'll email you when a place opens.` };
}
