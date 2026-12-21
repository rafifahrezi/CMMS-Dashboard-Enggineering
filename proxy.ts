import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";

/**
 * Optimistic redirect only. Real authorization is enforced server-side in
 * layouts, Route Handlers and the auth context (never solely here).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = Boolean(
    request.cookies.get(authConfig.cookieName)?.value,
  );
  const isAuthPage =
    pathname === "/login" || pathname === "/reset-password";

  if (!hasSessionCookie && !isAuthPage) {
    const url = new URL("/login", request.url);
    return NextResponse.redirect(url);
  }
  if (hasSessionCookie && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};