import type { Metadata } from "next";
import Link from "next/link";

import { LoginPanel } from "@/components/crm/login-panel";
import { isAuth0Configured } from "@/lib/auth0";
import { cookies } from "next/headers";

import { emailLoginEnabled, PENDING_COOKIE, readSignedEmail } from "@/lib/crm/email-login";
import { googleLoginEnabled } from "@/lib/crm/google-login";
import { devLoginEnabled, safeNext } from "@/lib/crm/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

/** Sign-in methods switched on in Auth0 and tested (AUTH0_CONNECTIONS, comma separated). */
function connections(): string[] {
  const list = (process.env.AUTH0_CONNECTIONS ?? "email,google-oauth2").split(",").map((c) => c.trim()).filter(Boolean);
  return list;
}

/**
 * ONE SIGN-IN FOR EVERYONE — Genesis's team, clients, agencies and vendors.
 * No passwords: Google, or a one-time code by email or SMS (Auth0
 * passwordless). Where they land depends on who they are: staff to /admin,
 * everyone else to their portal.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; step?: string }> }) {
  const { next, error, step } = await searchParams;
  const target = safeNext(next ?? null, "");
  return (
    /* Just the sign-in (Genesis, 14 Oct 2026: "remove this text and only keep the login to Genesis"). */
    <main className="mx-auto w-full max-w-md px-4 py-16 sm:px-6 sm:py-24">
      <h1 className="mb-6 text-center text-[2rem] font-normal leading-tight tracking-tight text-bone">Log in to Genesis</h1>
      <div>
        {error === "authentication_failed" && <p className="crm-notice crm-notice-warn mb-4">That sign-in didn&apos;t go through. Please try again.</p>}
        {isAuth0Configured() ? (
          <LoginPanel connections={connections()} next={target} />
        ) : emailLoginEnabled() ? (
          <>
            {googleLoginEnabled() && step !== "code" && (
              <>
                {/* Sign in with Google (Genesis, 9 Dec 2026), for genesismedia.co accounts. */}
                <a href={`/login/google${target ? `?next=${encodeURIComponent(target)}` : ""}`} className="crm-btn crm-btn-secondary mb-3 flex w-full items-center justify-center gap-2">
                  <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>
                  Continue with Google
                </a>
                <p className="mb-3 text-center text-[0.75rem] text-faint">For @genesismedia.co accounts · or use an email code</p>
              </>
            )}
            <EmailCodeForm step={step === "code" ? "code" : "email"} error={error} next={target} sentTo={readSignedEmail((await cookies()).get(PENDING_COOKIE)?.value)} google={googleLoginEnabled()} />
          </>
        ) : devLoginEnabled() ? (
          <form action="/login/dev" method="post" className="crm-card crm-pad space-y-4">
            <p className="crm-notice crm-notice-warn">Local development sign-in. Auth0 is not configured on this machine, so any email signs in without a code.</p>
            <input type="hidden" name="next" value={target} />
            <label className="block">
              <span className="crm-label">Email address</span>
              <input name="email" type="email" required className="crm-input" placeholder="you@genesismedia.co" />
            </label>
            <button className="crm-btn crm-btn-primary w-full">Sign in</button>
          </form>
        ) : (
          <div className="crm-card crm-pad">
            <p className="text-ash">Sign-in isn&apos;t switched on yet. Please contact us at <a className="crm-link" href="mailto:hello@genesismedia.co">hello@genesismedia.co</a>.</p>
          </div>
        )}
        <p className="mt-6 text-[0.8125rem] text-faint">
          By continuing you agree to our <Link className="crm-link" href="/terms">Terms</Link> and <Link className="crm-link" href="/privacy">Privacy Policy</Link>.
        </p>
      </div>
    </main>
  );
}

const EMAIL_ERRORS: Record<string, string> = {
  email: "Please enter a valid email address.",
  slow: "Too many codes requested. Please wait a minute and try again.",
  send: "We couldn't send the code. Please try again.",
  code: "That code isn't right. Check the latest email and try again.",
  expired: "That code has expired or was used up. Request a new one.",
  address: "Enter the email address the code was sent to, and the code.",
  unavailable: "Sign-in isn't available right now.",
  google: "Google sign-in didn't go through. Use a @genesismedia.co Google account, or an email code.",
  google_cancelled: "Google sign-in was cancelled.",
};

/** The email-code sign-in (lib/crm/email-login): plain form posts, so it works without JavaScript. */
function EmailCodeForm({ step, error, next, sentTo, google }: { step: "email" | "code"; error?: string; next: string; sentTo: string | null; google?: boolean }) {
  const message = error ? EMAIL_ERRORS[error] : null;
  return step === "code" ? (
    <div className="crm-card crm-pad space-y-4">
      {message && <p className="crm-notice crm-notice-warn">{message}</p>}
      <form action="/login/email/verify" method="post" className="space-y-4">
        <input type="hidden" name="next" value={next} />
        {/* The address comes with the code, so it works even when the browser forgot it (phones, in-app browsers, another device). */}
        {sentTo ? (
          <>
            <input type="hidden" name="email" value={sentTo} />
            <p className="text-[0.875rem] text-ash">Code sent to <span className="text-bone">{sentTo}</span></p>
          </>
        ) : (
          <label className="block">
            <span className="crm-label">Email address the code was sent to</span>
            <input name="email" type="email" autoComplete="email" required className="crm-input" placeholder="you@company.com" />
          </label>
        )}
        <label className="block">
          <span className="crm-label">Enter the 6-digit code we emailed you</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus className="crm-input tracking-[0.3em]" placeholder="000000" />
        </label>
        <button className="crm-btn crm-btn-primary w-full">Sign in</button>
      </form>
      <p className="text-[0.8125rem] text-faint">
        No email? Check spam, or <Link className="crm-link" href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}>use a different address</Link>
        {google && <>, or <a className="crm-link" href={`/login/google${next ? `?next=${encodeURIComponent(next)}` : ""}`}>continue with Google</a></>}.
      </p>
    </div>
  ) : (
    <form action="/login/email/send" method="post" className="crm-card crm-pad space-y-4">
      {message && <p className="crm-notice crm-notice-warn">{message}</p>}
      <input type="hidden" name="next" value={next} />
      <label className="block">
        <span className="crm-label">Email address</span>
        <input name="email" type="email" autoComplete="email" required autoFocus className="crm-input" placeholder="you@company.com" />
      </label>
      <button className="crm-btn crm-btn-primary w-full">Email me a code</button>
      <p className="text-center text-[0.8125rem] text-faint">
        <Link className="crm-link" href={`/login?step=code${next ? `&next=${encodeURIComponent(next)}` : ""}`}>I already have a code</Link>
      </p>
    </form>
  );
}
