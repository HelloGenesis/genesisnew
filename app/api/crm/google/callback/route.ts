import { NextResponse } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { DEMO_COOKIE } from "@/lib/crm/demo";
import { SESSION_COOKIE, sessionCookieOptions, signEmail } from "@/lib/crm/email-login";
import { completeGoogle } from "@/lib/crm/google";
import { googleLoginEmail, LOGIN_STATE_COOKIE, readLoginState } from "@/lib/crm/google-login";
import { getViewer, staffAccess } from "@/lib/crm/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  /* Signing in with Google (lib/crm/google-login), told apart from connecting Gmail by its own state cookie. */
  const cookieHeader = request.headers.get("cookie") ?? "";
  const login = readLoginState(decodeURIComponent(cookieHeader.match(new RegExp(`(?:^|;\\s*)${LOGIN_STATE_COOKIE}=([^;]+)`))?.[1] ?? ""));
  if (login && login.state === url.searchParams.get("state")) {
    const fail = (q: string) => {
      const r = NextResponse.redirect(new URL(`/login?error=${q}${login.next ? `&next=${encodeURIComponent(login.next)}` : ""}`, url.origin));
      r.cookies.delete(LOGIN_STATE_COOKIE);
      return r;
    };
    if (url.searchParams.get("error") || !url.searchParams.get("code")) return fail("google_cancelled");
    const email = await googleLoginEmail(url.origin, url.searchParams.get("code")!).catch((error) => {
      console.error("[crm] google sign-in failed", error);
      return null;
    });
    if (!email) return fail("google");
    const r = NextResponse.redirect(new URL(`/account/complete${login.next ? `?next=${encodeURIComponent(login.next)}` : ""}`, url.origin));
    r.cookies.delete(LOGIN_STATE_COOKIE);
    r.cookies.delete(DEMO_COOKIE);
    r.cookies.set(SESSION_COOKIE, signEmail(email), sessionCookieOptions);
    return r;
  }
  const viewer = await getViewer();
  const state = request.headers.get("cookie")?.match(/(?:^|;\s*)gm_google_state=([a-f0-9]+)/)?.[1];
  const back = (q: string) => {
    const r = NextResponse.redirect(new URL(`/admin/inbox?google=${q}`, url.origin));
    r.cookies.delete("gm_google_state");
    return r;
  };
  if (staffAccess(viewer) !== "granted") return NextResponse.redirect(new URL("/login?next=/admin/inbox", url.origin));
  if (url.searchParams.get("error")) return back("cancelled");
  if (!state || state !== url.searchParams.get("state") || !url.searchParams.get("code")) return back("failed");
  try {
    const email = await completeGoogle(url.origin, url.searchParams.get("code")!, viewer!.id);
    await recordAuditLog({ action: "google.connected", entity: "user", entityId: viewer!.id, actorId: viewer!.id, metadata: { email } });
    return back("connected");
  } catch (error) {
    console.error("[crm] google connect failed", error);
    return back("failed");
  }
}
