import { isProduction } from "@/lib/auth/config";

/**
 * Same-origin validation for state-changing requests.
 * Browsers send Origin on cross-site POST/PATCH/DELETE; SameSite=Lax cookies
 * already block most cross-site cookie submission.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    // Non-browser clients (server-to-server, curl) may omit Origin.
    return true;
  }
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const expectedHost = forwardedHost ?? request.headers.get("host") ?? url.host;
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const expectedProto = forwardedProto ?? url.protocol.replace(":", "");
  const originProto = originUrl.protocol.replace(":", "");
  const originHost = originUrl.host;
  if (originHost !== expectedHost) return false;
  // Allow local dev where browser origin is http and request URL may be http.
  if (isProduction() && originProto !== expectedProto) return false;
  return true;
}

export function csrfRejected(): Response {
  return Response.json({ error: "INVALID_ORIGIN" }, { status: 403 });
}
