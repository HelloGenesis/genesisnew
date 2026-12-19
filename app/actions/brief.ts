"use server";

import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { headers } from "next/headers";
import { z } from "zod";

import { recordAuditLog } from "@/lib/audit";
import { captureBrief } from "@/lib/crm/capture";
import { getPrisma, isDatabaseConfigured } from "@/lib/db";
import type { Division } from "@/lib/generated/prisma/enums";
import { appendToTab, isSheetsConfigured } from "@/lib/google-sheets";
import {
  CAMPAIGN_KEYS,
  CURRENCIES,
  answerText,
  cleanAnswers,
  divisions,
  isDivision,
  questionLabel,
  type BriefPayload,
  type DivisionKey,
} from "@/lib/hire/briefs";
import { LEGAL_EMAIL } from "@/lib/legal";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

/**
 * SEND PROJECT BRIEF — the server half of components/hire/brief-form.
 *
 * Validates against lib/hire/briefs (answers to questions that no longer
 * apply are dropped), stores the brief as a contact submission and one CRM
 * lead, and returns the reference the confirmation shows. Success is returned
 * only once something durable has it: the database, or the enquiries sheet.
 *
 * A DOUBLE TAP SENDS ONCE. Each visit carries an `attempt` id; the same id
 * again within a day returns the first brief's reference.
 *
 * PREVIEW BUILDS ARE LABELLED. A brief sent from a Vercel preview is marked
 * as a test in the CRM, so a check from a preview never passes for a client.
 */

export type BriefResult =
  | { status: "ok"; reference: string; division: DivisionKey | "mixed" }
  | { status: "error"; message: string; field?: string };

const TOO_FAST_MS = 4_000;
const PHONE = /^\+?[0-9][0-9\s-]{6,17}$/;

const schema = z.object({
  divisions: z.array(z.string()).max(4),
  answers: z
    .record(z.string(), z.record(z.string(), z.union([z.string().max(600), z.array(z.string().max(80)).max(12)])))
    .optional()
    .default({}),
  helpDecide: z.boolean().optional().default(false),
  success: z.string().trim().max(2000).optional().default(""),
  briefLink: z.union([z.literal(""), z.string().trim().url().max(400)]).optional().default(""),
  timing: z.enum(["date", "flexible"]).default("flexible"),
  date: z.string().trim().max(20).optional().default(""),
  budget: z.string().trim().max(20).optional().default(""),
  currency: z.enum(CURRENCIES).default("INR"),
  budgetGuidance: z.boolean().optional().default(false),
  name: z.string().trim().min(1, "Please tell us your name.").max(100),
  organisation: z.string().trim().max(160).optional().default(""),
  method: z.enum(["email", "phone", "whatsapp"]),
  email: z.string().trim().max(200).optional().default(""),
  phone: z.string().trim().max(24).optional().default(""),
  marketing: z.boolean().optional().default(false),
  reference: z
    .object({
      kind: z.enum(["case", "subscription"]),
      id: z.string().max(80).regex(/^[a-z0-9-]+$/),
      label: z.string().max(160),
      clip: z.string().max(40).optional(),
    })
    .nullable()
    .optional()
    .default(null),
  sourcePath: z.string().max(200).regex(/^\/[A-Za-z0-9/_-]*$/).optional().default("/start-a-project"),
  campaign: z.record(z.string(), z.string().max(80)).optional().default({}),
  startedAt: z.number().optional().default(0),
  attempt: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  hp: z.string().max(200).optional().default(""),
});

const DIVISION_ENUM: Record<DivisionKey, Division> = {
  influence: "INFLUENCE",
  studios: "STUDIOS",
  "ai-lab": "AI_LAB",
  "brand-design": "BRAND_DESIGN",
};

/** A budget written as a number → paise, for the pipeline value (INR only; other currencies stay as text). */
const budgetPaise = (budget: string, currency: string) => {
  const n = Number(budget.replace(/[,\s]/g, ""));
  return currency === "INR" && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

const referenceFor = (id: string) => `GB-${id.slice(-6).toUpperCase()}`;

const SAVE_FAILED = `We couldn't save your brief just now. Nothing is lost on your side: please try again, or email ${LEGAL_EMAIL}.`;

export async function sendProjectBrief(input: BriefPayload & { hp?: string }): Promise<BriefResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? "");
    const message =
      field === "name"
        ? "Please tell us your name."
        : field === "briefLink"
          ? "That link doesn't look complete. It should start with https://"
          : "Please check your answers and try again.";
    return { status: "error", message, field };
  }
  const v = parsed.data;
  const chosen = [...new Set(v.divisions.filter(isDivision))] as DivisionKey[];
  if (!chosen.length && !v.helpDecide) return { status: "error", message: "Choose what you're planning.", field: "divisions" };

  /* One valid reply method, and only that one required. */
  const email = v.email.toLowerCase();
  if (v.method === "email" && !z.string().email().safeParse(email).success) {
    return { status: "error", message: "Please enter a valid email address.", field: "email" };
  }
  if (v.method !== "email" && !PHONE.test(v.phone)) {
    return { status: "error", message: "Please enter a valid phone number, with the country code.", field: "phone" };
  }

  const division: DivisionKey | "mixed" = chosen.length === 1 ? chosen[0]! : "mixed";
  const interestFor = chosen.length ? chosen.map((d) => divisions[d].name).join(" + ") : "Not sure yet (help me decide)";
  const quietOk: BriefResult = { status: "ok", reference: referenceFor(v.attempt), division };

  /* Bots: accepted and dropped, as the other forms do. */
  if (v.hp) return quietOk;
  const elapsed = v.startedAt > 0 ? Date.now() - v.startedAt : null;
  if (elapsed !== null && elapsed >= 0 && elapsed < TOO_FAST_MS) return quietOk;

  const headerList = await headers();
  const ip = clientIp(headerList);
  const limit = await checkRateLimit(`form:brief:${ip}`);
  if (!limit.success) return { status: "error", message: "Too many briefs from this connection. Please try again in a minute." };

  /* Only answers that apply to what's chosen now. */
  const answers = Object.fromEntries(chosen.map((d) => [d, cleanAnswers(d, v.answers[d])])) as Record<
    DivisionKey,
    Record<string, string | string[]>
  >;
  const campaign = Object.fromEntries(
    Object.entries(v.campaign).filter(
      ([k, val]) => (CAMPAIGN_KEYS as readonly string[]).includes(k) && /^[A-Za-z0-9._-]{1,80}$/.test(val),
    ),
  );
  const preview = process.env.VERCEL_ENV === "preview";

  const budgetText = v.budgetGuidance ? "Needs guidance" : v.budget ? `${v.currency} ${v.budget}` : "Not given";
  const replyBy =
    v.method === "email" ? `email (${email})` : `${v.method === "whatsapp" ? "WhatsApp" : "phone"} (${v.phone})`;
  const lines = [
    preview ? "[PREVIEW BUILD: a test, not a client]" : "",
    `Brief for: ${interestFor}${v.helpDecide && chosen.length ? " (asked us to help decide)" : ""}`,
    ...chosen.flatMap((d) =>
      Object.entries(answers[d]).map(
        ([id, val]) => `${chosen.length > 1 ? `${divisions[d].short} · ` : ""}${questionLabel(d, id)}: ${answerText(d, id, val)}`,
      ),
    ),
    v.success && `What success looks like: ${v.success}`,
    v.briefLink && `Existing brief: ${v.briefLink}`,
    `Timing: ${v.timing === "date" && v.date ? `by ${v.date}` : "Flexible"}`,
    `Budget: ${budgetText}`,
    v.reference &&
      `Inspired by: ${v.reference.label} (${v.reference.kind === "case" ? `/case-studies/${v.reference.id}` : `/subscriptions/${v.reference.id}`}${v.reference.clip ? `, clip ${v.reference.clip}` : ""})`,
    `Reply by: ${replyBy}`,
    `Marketing emails: ${v.marketing ? "yes" : "no"}`,
    `From: ${v.sourcePath}${Object.keys(campaign).length ? ` · ${Object.entries(campaign).map(([k, val]) => `${k}=${val}`).join(" ")}` : ""}`,
  ].filter(Boolean) as string[];
  const notes = lines.join("\n");
  const interest = interestFor;
  const source = `${preview ? "[preview] " : ""}${v.sourcePath}`.slice(0, 200);

  /* NO STORE AT ALL: local development writes a fixture so the flow can be tested; anywhere else says so honestly. */
  if (!isDatabaseConfigured() && !isSheetsConfigured()) {
    if (process.env.NODE_ENV === "development") {
      const dir = join(tmpdir(), "genesis-brief-fixtures");
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, `${v.attempt}.json`),
        JSON.stringify({ at: new Date().toISOString(), divisions: chosen, answers, notes }, null, 2),
      );
      return { status: "ok", reference: `TEST-${v.attempt.slice(0, 6).toUpperCase()}`, division };
    }
    return { status: "error", message: SAVE_FAILED };
  }

  let reference: string | null = null;
  if (isDatabaseConfigured()) {
    try {
      const prisma = getPrisma();
      /* The same visit sending twice: the first brief's reference. */
      const earlier = await prisma.contactSubmission.findFirst({
        where: {
          createdAt: { gte: new Date(Date.now() - 86_400_000) },
          metadata: { path: ["attempt"], equals: v.attempt },
        },
        select: { id: true },
      });
      if (earlier) return { status: "ok", reference: referenceFor(earlier.id), division };

      const record = await prisma.contactSubmission.create({
        data: {
          type: "CONTACT",
          name: v.name,
          email: v.method === "email" ? email : "",
          company: v.organisation || null,
          message: notes.slice(0, 5000),
          source,
          metadata: {
            kind: "brief",
            attempt: v.attempt,
            divisions: chosen,
            answers,
            helpDecide: v.helpDecide,
            timing: v.timing,
            date: v.date,
            budget: v.budget,
            currency: v.currency,
            budgetGuidance: v.budgetGuidance,
            method: v.method,
            phone: v.phone,
            marketing: v.marketing,
            reference: v.reference,
            campaign,
            preview,
          },
          ipAddress: ip,
          userAgent: headerList.get("user-agent"),
        },
        select: { id: true },
      });
      reference = referenceFor(record.id);
      await recordAuditLog({
        action: "brief.submitted",
        entity: "contact_submission",
        entityId: record.id,
        metadata: { divisions: chosen, source },
        ipAddress: ip,
        userAgent: headerList.get("user-agent") ?? undefined,
      });
      await captureBrief(record.id, {
        name: v.name,
        email: v.method === "email" ? email : null,
        phone: v.method === "email" ? null : v.phone,
        company: v.organisation || null,
        division: chosen.length === 1 ? DIVISION_ENUM[chosen[0]!] : null,
        interest,
        valuePaise: budgetPaise(v.budget, v.currency),
        notes: `Reference ${reference}\n${notes}`,
      }).catch((error) => console.error("[brief] CRM lead failed", error));
    } catch (error) {
      console.error("[brief] database failed", error);
    }
  }

  /* The sheet too: a second home, and the only one when the database is down. */
  const sheeted = await appendToTab(
    "brand",
    {
      name: v.name,
      company: v.organisation,
      email: v.method === "email" ? email : "",
      phone: v.method === "email" ? "" : v.phone,
      website: v.briefLink,
      need: interest,
      budget: budgetText,
      timeline: v.timing === "date" ? v.date : "Flexible",
      message: `${reference ? `Reference ${reference}\n` : ""}${notes}`,
    },
    source,
  ).catch(() => false);

  if (reference) return { status: "ok", reference, division };
  if (sheeted) return { status: "ok", reference: referenceFor(v.attempt), division };
  return { status: "error", message: SAVE_FAILED };
}
