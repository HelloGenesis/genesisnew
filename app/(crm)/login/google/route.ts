import { NextResponse } from "next/server";

import { googleLoginEnabled, googleLoginUrl, LOGIN_STATE_COOKIE, loginStateCookieOptions, newLoginState, previewLoginHost } from "@/lib/crm/google-login";
import { safeNext } from "@/lib/crm/session";

export const dynamic = "force-dynamic";

/** "Continue with Google" (lib/crm/google-login): off to Google, with a state cookie to come back to. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!googleLoginEnabled()) return NextResponse.redirect(new URL("/login?error=unavailable", url.origin));
  const fixed = previewLoginHost();
  if (fixed && url.host !== fixed) return NextResponse.redirect(`https://${fixed}/login/google${url.search}`);
  const next = safeNext(url.searchParams.get("next"), "");
  const { state, cookie } = newLoginState(next);
  const response = NextResponse.redirect(googleLoginUrl(url.origin, state));
  response.cookies.set(LOGIN_STATE_COOKIE, cookie, loginStateCookieOptions);
  return response;
}
