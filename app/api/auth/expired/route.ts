import { NextRequest, NextResponse } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { clearSessionCookie } from "@/lib/auth/cookies";
import { safeNext } from "@/lib/auth/safe-next";
import { resolveAuthContextFromToken } from "@/lib/auth/session";

/**
 * Clears a stale/invalid session cookie and sends the user to /login.
 * Valid sessions are never cleared and are redirected to their target.
 */
export async function GET(request: NextRequest) {
  const token = request.cookies.get(authConfig.cookieName)?.value;
  const next = safeNext(request.nextUrl.searchParams.get("next"));

  if (token && (await resolveAuthContextFromToken(token))) {
    return NextResponse.redirect(new URL(next, request.url));
  }

  const to = new URL("/login", request.url);
  to.searchParams.set("reason", "expired");
  if (next !== "/") to.searchParams.set("next", next);
  const response = NextResponse.redirect(to);
  await clearSessionCookie(response);
  return response;
}
