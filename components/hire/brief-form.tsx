"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";

import { sendProjectBrief } from "@/app/actions/brief";
import {
  CAMPAIGN_KEYS,
  CURRENCIES,
  DIVISION_ORDER,
  REPLY_METHODS,
  answerText,
  divisions,
  visibleQuestions,
  type Answers,
  type BriefCurrency,
  type BriefReference,
  type DivisionKey,
  type Question,
  type ReplyMethod,
} from "@/lib/hire/briefs";
import { getLenis } from "@/components/genesis/smooth-scroll";
import { hireEvent } from "@/lib/hire/events";
import { cn } from "@/lib/utils";

/**
 * THE PROJECT BRIEF — one engine for all four divisions and the general
 * /start-a-project page (Genesis, 20 Dec 2026).
 *
 * Three steps: Your project · Scope and timing · Contact and review. The
 * division arrives preselected; a visitor can add another. Questions appear
 * only when they apply (lib/hire/briefs). Only the chosen reply channel is
 * required, budget is optional, and nothing asks for payment or an account.
 *
 * PRIVACY. The draft is kept in this tab's sessionStorage so a refresh loses
 * nothing, without the contact details. Nothing personal goes in the URL or
 * an analytics event.
 */

type Props = {
  initial: DivisionKey[];
  /** The general page: the visitor chose "Help me decide". */
  helpDecide?: boolean;
  /** "Inspired by…", from a case study or a subscription. */
  reference?: BriefReference | null;
  sourcePath: string;
};

type Draft = {
  chosen: DivisionKey[];
  answers: Partial<Record<DivisionKey, Answers>>;
  success: string;
  briefLink: string;
  timing: "date" | "flexible";
  date: string;
  budget: string;
  currency: BriefCurrency;
  budgetGuidance: boolean;
};

type Errors = Record<string, string>;

const STEPS = ["Your project", "Scope and timing", "Contact and review"] as const;

const input =
  "w-full rounded-xl border border-bone/15 bg-raised px-4 py-3 text-body text-bone placeholder:text-faint outline-none transition focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/40";

export function BriefForm({ initial, helpDecide = false, reference: initialReference = null, sourcePath }: Props) {
  const uid = useId();
  const storageKey = `gm-brief:${sourcePath}`;
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>({
    chosen: initial.length ? initial : [],
    answers: {},
    success: "",
    briefLink: "",
    timing: "flexible",
    date: "",
    budget: "",
    currency: "INR",
    budgetGuidance: false,
  });
  const [reference, setReference] = useState<BriefReference | null>(initialReference);
  const [name, setName] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [method, setMethod] = useState<ReplyMethod>("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [hp, setHp] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [serverError, setServerError] = useState("");
  const [done, setDone] = useState<{ reference: string; division: DivisionKey | "mixed" } | null>(null);
  const [startedAt] = useState(() => Date.now());
  const attempt = useRef("");
  const top = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  /* A per-visit id: a double tap, or a retry after a timeout, sends one brief. */
  useEffect(() => {
    attempt.current = crypto.randomUUID();
    hireEvent("project_start", { division: initial.length === 1 ? initial[0] : "general" });
  }, [initial]);

  /* Restore the draft (no contact details are ever in it). */
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const value = JSON.parse(saved) as Draft;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring once, after mount, from sessionStorage
        setDraft((current) => ({ ...current, ...value, chosen: value.chosen?.length ? value.chosen : current.chosen }));
      }
    } catch {
      /* a bad draft is ignored */
    }
    restored.current = true;
  }, [storageKey]);

  useEffect(() => {
    if (!restored.current || done) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      /* storage full or blocked: the form still works */
    }
  }, [draft, storageKey, done]);

  /* To the top of the form, after the new step (or the confirmation) is on screen. Lenis owns scrolling when it's running. */
  const [scrollTick, setScrollTick] = useState(0);
  useEffect(() => {
    if (!scrollTick || !top.current) return;
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(top.current, { offset: -120 });
    else top.current.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [scrollTick]);
  const toTop = () => setScrollTick((n) => n + 1);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setAnswer = (division: DivisionKey, id: string, value: string | string[] | undefined) =>
    setDraft((current) => ({ ...current, answers: { ...current.answers, [division]: { ...current.answers[division], [id]: value } } }));

  const chosen = draft.chosen;
  const primary = chosen[0];

  function toggleDivision(key: DivisionKey) {
    const next = chosen.includes(key) ? chosen.filter((d) => d !== key) : [...chosen, key];
    set("chosen", next);
    if (!chosen.includes(key)) hireEvent("project_division_selected", { division: key });
  }

  /* ---------------------------------------------------------- validation */

  function validate(at: number): Errors {
    const found: Errors = {};
    if (at === 0) {
      if (!chosen.length && !helpDecide) found.divisions = "Choose at least one service.";
      for (const d of chosen) {
        const type = draft.answers[d]?.type;
        if (!type || (Array.isArray(type) && !type.length)) found[`${d}.type`] = "Choose one to continue.";
      }
      if (draft.briefLink && !/^https?:\/\/\S+\.\S+/.test(draft.briefLink)) found.briefLink = "That link doesn't look complete. It should start with https://";
    }
    if (at === 1) {
      if (draft.timing === "date" && !draft.date) found.date = "Choose a date, or pick Flexible.";
      if (draft.budget && !/^[0-9][0-9,\s]*$/.test(draft.budget)) found.budget = "Numbers only, please, e.g. 250000.";
    }
    if (at === 2) {
      if (!name.trim()) found.name = "Please tell us your name.";
      if (method === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) found.email = "Please enter a valid email address.";
      if (method !== "email" && !/^\+?[0-9][0-9\s-]{6,17}$/.test(phone.trim())) found.phone = "Please enter a valid phone number, with the country code.";
    }
    return found;
  }

  function focusFirst(found: Errors) {
    const first = Object.keys(found)[0];
    if (!first) return;
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] textarea, [data-field="${first}"] select`);
      if (!el) return;
      el.focus({ preventScroll: true });
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(el, { offset: -200 });
      else el.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  function go(to: number) {
    setStep(to);
    setServerError("");
    toTop();
  }

  function next() {
    const found = validate(step);
    setErrors(found);
    if (Object.keys(found).length) return focusFirst(found);
    hireEvent("project_step_complete", { step: step + 1, division: chosen.length === 1 ? primary : "mixed" });
    go(step + 1);
  }

  async function submit() {
    if (status === "sending") return;
    for (const at of [0, 1, 2]) {
      const found = validate(at);
      if (Object.keys(found).length) {
        setErrors(found);
        if (at !== step) go(at);
        return focusFirst(found);
      }
    }
    setStatus("sending");
    setServerError("");
    const params = new URLSearchParams(window.location.search);
    const campaign = Object.fromEntries(CAMPAIGN_KEYS.map((k) => [k, params.get(k) ?? ""]).filter(([, v]) => v));
    try {
      const result = await sendProjectBrief({
        divisions: chosen,
        answers: draft.answers,
        helpDecide,
        success: draft.success,
        briefLink: draft.briefLink,
        timing: draft.timing,
        date: draft.timing === "date" ? draft.date : "",
        budget: draft.budgetGuidance ? "" : draft.budget.replace(/[,\s]/g, ""),
        currency: draft.currency,
        budgetGuidance: draft.budgetGuidance,
        name,
        organisation,
        method,
        email: method === "email" ? email : "",
        phone: method === "email" ? "" : phone,
        marketing,
        reference,
        sourcePath,
        campaign,
        startedAt,
        attempt: attempt.current,
        hp,
      });
      if (result.status === "ok") {
        hireEvent("project_submit_success", { division: result.division, divisions: chosen.length });
        try {
          sessionStorage.removeItem(storageKey);
        } catch {}
        setDone({ reference: result.reference, division: result.division });
        setStatus("idle");
        toTop();
      } else {
        hireEvent("project_submit_error", { division: chosen.length === 1 ? primary : "mixed" });
        setStatus("error");
        setServerError(result.message);
        if (result.field) setErrors({ [result.field]: result.message });
      }
    } catch {
      hireEvent("project_submit_error", { division: chosen.length === 1 ? primary : "mixed", network: true });
      setStatus("error");
      setServerError("We couldn't reach our server. Your answers are still here: check your connection and try again.");
    }
  }

  /* ------------------------------------------------------------ rendering */

  if (done) {
    const label = done.division === "mixed" ? "project" : divisions[done.division].short;
    const nextText = done.division === "mixed" ? "We'll review your brief and come back to you about scope, timing and cost." : divisions[done.division].next;
    return (
      <div ref={top} className="scroll-mt-28 rounded-panel border border-bone/10 bg-raised/60 p-6 sm:p-10" role="status" aria-live="polite">
        <span className="inline-flex size-11 items-center justify-center rounded-full bg-brand text-on-brand">
          <Check className="size-5" aria-hidden />
        </span>
        <h2 className="mt-6 text-h3 font-normal leading-tight text-bone">We&apos;ve received your {label} brief.</h2>
        <p className="mt-3 text-body text-ash">
          Your reference is <strong className="font-medium text-bone">{done.reference}</strong>. Keep it if you need to write to us about this brief.
        </p>
        <p className="mt-3 max-w-xl text-body text-ash">{nextText}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href={done.division === "mixed" ? "/case-studies" : divisions[done.division].path} className="inline-flex min-h-11 items-center rounded-full border border-bone/20 px-5 text-small text-bone hover:border-brand">
            View related work
          </Link>
          <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-full border border-bone/20 px-5 text-small text-bone hover:border-brand">
            Explore Subscriptions
          </Link>
        </div>
      </div>
    );
  }

  const summary = summaryRows();

  return (
    <div ref={top} data-brief-form className="scroll-mt-28">
      {/* Progress */}
      <ol className="mb-8 grid grid-cols-3 gap-2" aria-label="Progress">
        {STEPS.map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined}>
            <span className={cn("block h-1 rounded-full", index <= step ? "bg-brand" : "bg-bone/15")} />
            <span className={cn("mt-2 hidden text-small sm:block", index === step ? "text-bone" : "text-faint")}>{label}</span>
          </li>
        ))}
      </ol>
      <p className="mb-2 text-small text-faint">
        Step {step + 1} of 3 <span className="sm:hidden">· {STEPS[step]}</span>
      </p>

      {reference && (
        <div className="mb-6 inline-flex max-w-full items-center gap-2 rounded-full border border-brand/40 bg-brand/10 py-1.5 pl-4 pr-1.5 text-small text-bone">
          <span className="truncate">Inspired by {reference.label}</span>
          <button
            type="button"
            onClick={() => setReference(null)}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-bone/10 focus-visible:outline-2 focus-visible:outline-brand"
            aria-label={`Remove "Inspired by ${reference.label}"`}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (step < 2) next();
          else void submit();
        }}
        className="space-y-8 pb-28 sm:pb-0"
      >
        {/* Honeypot: invisible to people, tempting to bots. */}
        <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
          <label>
            Leave this empty
            <input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} />
          </label>
        </div>

        {step === 0 && (
          <>
            <Fieldset legend={helpDecide ? "Which might be involved? (optional)" : chosen.length > 1 ? "Which services are involved?" : "Service"} error={errors.divisions} field="divisions">
              <div className="grid gap-2 sm:grid-cols-2">
                {DIVISION_ORDER.map((key) => (
                  <ChoiceBox key={key} type="checkbox" name={`${uid}-div`} checked={chosen.includes(key)} onChange={() => toggleDivision(key)} label={divisions[key].name} hint={divisions[key].line} />
                ))}
              </div>
              {chosen.length === 1 && <p className="mt-2 text-small text-faint">Need more than one service? Tick another and we&apos;ll scope them together.</p>}
            </Fieldset>

            {chosen.map((d) => (
              <QuestionField
                key={`${d}-type`}
                question={divisions[d].typeQuestion}
                label={chosen.length > 1 ? `${divisions[d].short}: ${divisions[d].typeQuestion.label}` : divisions[d].typeQuestion.label}
                value={draft.answers[d]?.type}
                onChange={(v) => setAnswer(d, "type", v)}
                error={errors[`${d}.type`]}
                field={`${d}.type`}
                name={`${uid}-${d}-type`}
              />
            ))}

            <Field label="What would success look like?" hint="Optional. A sentence or two is plenty." field="success">
              <textarea rows={3} maxLength={2000} className={input} value={draft.success} onChange={(e) => set("success", e.target.value)} />
            </Field>
            <Field label="Link to an existing brief" hint="Optional. A Google Doc, Drive folder or deck, if you have one." error={errors.briefLink} field="briefLink">
              <input type="url" inputMode="url" placeholder="https://" className={input} value={draft.briefLink} onChange={(e) => set("briefLink", e.target.value)} />
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            {chosen.map((d) => {
              const questions = visibleQuestions(d, draft.answers[d] ?? {}).filter((q) => q.id !== "type");
              const main = questions.filter((q) => !q.optional);
              const extra = questions.filter((q) => q.optional);
              return (
                <section key={d} className="space-y-6" aria-label={divisions[d].short}>
                  {chosen.length > 1 && <h3 className="text-lead text-bone">{divisions[d].short}</h3>}
                  {d === "ai-lab" && (
                    <p className="rounded-xl border border-bone/10 bg-raised px-4 py-3 text-small text-ash">
                      Please don&apos;t share photos, videos or voice recordings of anyone here. If your project goes ahead, we collect them securely, with consent, during onboarding.
                    </p>
                  )}
                  {main.map((q) => (
                    <QuestionField key={q.id} question={q} value={draft.answers[d]?.[q.id]} onChange={(v) => setAnswer(d, q.id, v)} field={`${d}.${q.id}`} name={`${uid}-${d}-${q.id}`} />
                  ))}
                  {extra.length > 0 && (
                    <details className="group rounded-xl border border-bone/10 px-4 py-3">
                      <summary className="cursor-pointer list-none py-1 text-small text-bone marker:hidden">
                        <span className="underline decoration-bone/30 underline-offset-4 group-open:no-underline">More detail (optional)</span>
                      </summary>
                      <div className="mt-4 space-y-6">
                        {extra.map((q) => (
                          <QuestionField key={q.id} question={q} value={draft.answers[d]?.[q.id]} onChange={(v) => setAnswer(d, q.id, v)} field={`${d}.${q.id}`} name={`${uid}-${d}-${q.id}`} />
                        ))}
                      </div>
                    </details>
                  )}
                </section>
              );
            })}

            <Fieldset legend="Timing" error={errors.date} field="date">
              <div className="grid gap-2 sm:grid-cols-2">
                <ChoiceBox type="radio" name={`${uid}-timing`} checked={draft.timing === "flexible"} onChange={() => set("timing", "flexible")} label="Flexible" />
                <ChoiceBox type="radio" name={`${uid}-timing`} checked={draft.timing === "date"} onChange={() => set("timing", "date")} label="I have a date" />
              </div>
              {draft.timing === "date" && (
                <label className="mt-3 block">
                  <span className="mb-1.5 block text-small text-ash">Needed by</span>
                  <input type="date" className={cn(input, "sm:max-w-xs")} value={draft.date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => set("date", e.target.value)} />
                </label>
              )}
            </Fieldset>

            <Fieldset legend="Budget (optional)" hint="A rough figure helps us suggest the right scope. You can skip it." error={errors.budget} field="budget">
              <div className="flex gap-2">
                <label className="sr-only" htmlFor={`${uid}-currency`}>
                  Currency
                </label>
                <select id={`${uid}-currency`} className={cn(input, "w-28 shrink-0")} value={draft.currency} disabled={draft.budgetGuidance} onChange={(e) => set("currency", e.target.value as BriefCurrency)}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <label className="sr-only" htmlFor={`${uid}-budget`}>
                  Budget amount
                </label>
                <input id={`${uid}-budget`} inputMode="numeric" placeholder="e.g. 250000" className={input} value={draft.budget} disabled={draft.budgetGuidance} onChange={(e) => set("budget", e.target.value)} />
              </div>
              <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-small text-ash">
                <input type="checkbox" className="size-5 accent-[#ffc516]" checked={draft.budgetGuidance} onChange={(e) => set("budgetGuidance", e.target.checked)} />
                I need guidance on budget
              </label>
            </Fieldset>
          </>
        )}

        {step === 2 && (
          <>
            <Field label="Your name" error={errors.name} field="name">
              <input autoComplete="name" className={input} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Company or organisation" hint="Optional." field="organisation">
              <input autoComplete="organization" className={input} value={organisation} onChange={(e) => setOrganisation(e.target.value)} />
            </Field>
            <Fieldset legend="How should we reply?" field="method">
              <div className="grid gap-2 sm:grid-cols-3">
                {REPLY_METHODS.map((m) => (
                  <ChoiceBox key={m.value} type="radio" name={`${uid}-method`} checked={method === m.value} onChange={() => setMethod(m.value)} label={m.label} />
                ))}
              </div>
            </Fieldset>
            {method === "email" ? (
              <Field label="Email" error={errors.email} field="email">
                <input type="email" autoComplete="email" inputMode="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
            ) : (
              <Field label={method === "whatsapp" ? "WhatsApp number" : "Phone number"} hint="With the country code, e.g. +91 98765 43210." error={errors.phone} field="phone">
                <input type="tel" autoComplete="tel" inputMode="tel" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>
            )}
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-small text-ash">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#ffc516]" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
              Send me occasional emails about Genesis work and offers. (Optional. We&apos;ll reply about this brief either way.)
            </label>

            <section aria-label="Review your brief" className="rounded-panel border border-bone/10 bg-raised/50 p-5 sm:p-6">
              <h3 className="text-lead text-bone">Review your brief</h3>
              <dl className="mt-4 divide-y divide-bone/10">
                {summary.map((row) => (
                  <div key={row.label} className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr_auto] sm:gap-4">
                    <dt className="text-small text-faint">{row.label}</dt>
                    <dd className="text-small text-bone">{row.value}</dd>
                    <dd>
                      <button type="button" onClick={() => go(row.step)} className="text-small text-ash underline underline-offset-4 hover:text-bone">
                        Edit<span className="sr-only"> {row.label}</span>
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <p className="text-body text-bone">No payment is required. We&apos;ll review your brief and get back to you about scope, timing and cost.</p>
            {serverError && (
              <p role="alert" className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-small text-bone">
                {serverError}
              </p>
            )}
          </>
        )}

        {/* Actions: inline on desktop, a sticky bar on phones. */}
        <div className="fixed inset-x-0 bottom-0 z-40 flex gap-3 border-t border-bone/10 bg-void/95 px-4 py-3 backdrop-blur sm:static sm:z-auto sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          {step > 0 && (
            <button type="button" onClick={() => go(step - 1)} className="inline-flex min-h-12 items-center justify-center rounded-full border border-bone/20 px-6 text-body text-bone hover:border-bone/40">
              Back
            </button>
          )}
          <button
            type="submit"
            disabled={status === "sending"}
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-brand px-7 text-body font-medium text-on-brand transition hover:bg-brand-soft disabled:opacity-60 sm:flex-none"
          >
            {step < 2 ? "Continue" : status === "sending" ? "Sending…" : "Send project brief"}
          </button>
        </div>
      </form>
    </div>
  );

  function summaryRows() {
    const rows: { label: string; value: ReactNode; step: number }[] = [];
    rows.push({ label: "Services", value: chosen.map((d) => divisions[d].short).join(", ") || "Not sure yet: help me decide", step: 0 });
    for (const d of chosen) {
      const answers = draft.answers[d] ?? {};
      for (const q of visibleQuestions(d, answers)) {
        const text = answerText(d, q.id, answers[q.id]);
        if (text) rows.push({ label: chosen.length > 1 ? `${divisions[d].short} · ${q.label}` : q.label, value: text, step: q.id === "type" ? 0 : 1 });
      }
    }
    if (draft.success) rows.push({ label: "What success looks like", value: draft.success, step: 0 });
    if (draft.briefLink) rows.push({ label: "Existing brief", value: draft.briefLink, step: 0 });
    rows.push({ label: "Timing", value: draft.timing === "date" && draft.date ? `By ${draft.date}` : "Flexible", step: 1 });
    rows.push({ label: "Budget", value: draft.budgetGuidance ? "I need guidance" : draft.budget ? `${draft.currency} ${draft.budget}` : "Not given", step: 1 });
    return rows;
  }
}

/* ------------------------------------------------------------------ parts */

function Field({ label, hint, error, field, children }: { label: string; hint?: string; error?: string; field: string; children: ReactNode }) {
  const id = useId();
  return (
    <div data-field={field}>
      <label htmlFor={id} className="mb-1.5 block text-body text-bone">
        {label}
      </label>
      {hint && <p className="mb-2 text-small text-faint">{hint}</p>}
      <WithId id={id} error={error}>
        {children}
      </WithId>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-small text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

/** Gives the single control inside a Field its id and error wiring. */
function WithId({ id, error, children }: { id: string; error?: string; children: ReactNode }) {
  if (!isValidElement(children)) return <>{children}</>;
  return cloneElement(children as ReactElement<Record<string, unknown>>, {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : undefined,
  });
}

function Fieldset({ legend, hint, error, field, children }: { legend: string; hint?: string; error?: string; field: string; children: ReactNode }) {
  return (
    <fieldset data-field={field} aria-invalid={error ? true : undefined}>
      <legend className="mb-1.5 text-body text-bone">{legend}</legend>
      {hint && <p className="mb-2 text-small text-faint">{hint}</p>}
      {children}
      {error && (
        <p role="alert" className="mt-1.5 text-small text-red-400">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function ChoiceBox({ type, name, checked, onChange, label, hint }: { type: "radio" | "checkbox"; name: string; checked: boolean; onChange: () => void; label: string; hint?: string }) {
  return (
    <label
      className={cn(
        "flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/50",
        checked ? "border-brand bg-brand/10" : "border-bone/15 hover:border-bone/30",
      )}
    >
      <input type={type} name={name} checked={checked} onChange={onChange} className="mt-1 size-4 shrink-0 accent-[#ffc516]" />
      <span>
        <span className="block text-body text-bone">{label}</span>
        {hint && <span className="mt-0.5 block text-small text-faint">{hint}</span>}
      </span>
    </label>
  );
}

function QuestionField({
  question,
  label,
  value,
  onChange,
  error,
  field,
  name,
}: {
  question: Question;
  label?: string;
  value: string | string[] | undefined;
  onChange: (value: string | string[] | undefined) => void;
  error?: string;
  field: string;
  name: string;
}) {
  const text = label ?? question.label;
  const list = useMemo(() => (Array.isArray(value) ? value : value ? [value] : []), [value]);
  if (question.kind === "single" || question.kind === "multi") {
    const multi = question.kind === "multi";
    return (
      <Fieldset legend={text} hint={question.hint ?? (multi ? "Choose all that apply." : undefined)} error={error} field={field}>
        <div className="grid gap-2 sm:grid-cols-2">
          {(question.choices ?? []).map((choice) => (
            <ChoiceBox
              key={choice.value}
              type={multi ? "checkbox" : "radio"}
              name={name}
              checked={list.includes(choice.value)}
              onChange={() => onChange(multi ? (list.includes(choice.value) ? list.filter((v) => v !== choice.value) : [...list, choice.value]) : choice.value)}
              label={choice.label}
              hint={choice.hint}
            />
          ))}
        </div>
      </Fieldset>
    );
  }
  const str = typeof value === "string" ? value : "";
  return (
    <Field label={text} hint={question.hint} error={error} field={field}>
      {question.kind === "textarea" ? (
        <textarea rows={3} maxLength={question.max} className={input} placeholder={question.placeholder} value={str} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          type={question.kind === "url" ? "url" : "text"}
          inputMode={question.kind === "number" ? "numeric" : question.kind === "url" ? "url" : undefined}
          maxLength={question.max}
          className={input}
          placeholder={question.placeholder}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}
