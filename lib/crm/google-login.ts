import "server-only";

import { randomBytes } from "node:crypto";

import { googleConfigured } from "./google";

/*
 * SIGN IN WITH GOOGLE (Genesis, 9 Dec 2026: "users are unable to get the OTP on mail … add sign in with
 * Google"). Uses the CRM's own Google OAuth client (lib/crm/google), asking only who you are (openid,
 * email), and its registered redirect, /api/crm/google/callback, which tells a sign-in from connecting
 * Gmail by its own state cookie. The client is internal to Genesis's Google Workspace, so this signs in
 * genesismedia.co accounts; everyone else uses the email code. Google's verified address then signs in
 * exactly as a correct email code does.
 */
export const LOGIN_STATE_COOKIE = "gm_google_login";

/*
 * Google only returns to registered addresses, and every Vercel preview build has its own. So on a
 * preview, sign-in runs on the branch's fixed address (pricing's is registered), never the build's.
 */
export const previewLoginHost = () => (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "pricing" ? process.env.VERCEL_BRANCH_URL || null : null);

export const googleLoginEnabled = () => (process.env.VERCEL_ENV !== "preview" || Boolean(previewLoginHost())) && googleConfigured() && Boolean(process.env.CRM_SESSION_SECRET);

export const loginStateCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 600 };

/** A fresh state, and the cookie value that carries it with where to go after. */
export function newLoginState(next: string) {
  const state = randomBytes(16).toString("hex");
  return { state, cookie: `${state}.${Buffer.from(next).toString("base64url")}` };
}

export function readLoginState(cookie: string | undefined): { state: string; next: string } | null {
  const m = cookie?.match(/^([a-f0-9]{32})\.([A-Za-z0-9_-]*)$/);
  return m ? { state: m[1]!, next: Buffer.from(m[2]!, "base64url").toString() } : null;
}

export function googleLoginUrl(origin: string, state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
    redirect_uri: `${origin}/api/crm/google/callback`,
    response_type: "code",
    scope: "openid email",
    prompt: "select_account",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** The verified address Google signed in, or null. The ID token comes straight from Google's token endpoint. */
export async function googleLoginEmail(origin: string, code: string): Promise<string | null> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
      redirect_uri: `${origin}/api/crm/google/callback`,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const tokens = (await response.json()) as { id_token?: string };
  if (!response.ok || !tokens.id_token) return null;
  const claims = JSON.parse(Buffer.from(tokens.id_token.split(".")[1] ?? "", "base64url").toString()) as { email?: string; email_verified?: boolean; aud?: string; iss?: string };
  if (claims.aud !== process.env.GOOGLE_OAUTH_CLIENT_ID || !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss ?? "")) return null;
  if (!claims.email || claims.email_verified !== true) return null;
  return claims.email.toLowerCase();
}
