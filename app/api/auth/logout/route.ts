import { clearSessionCookie, readSessionCookie } from "@/lib/auth/cookies";
import { revokeSessionByToken } from "@/lib/auth/session";
import { jsonOk } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejected();
  const token = await readSessionCookie();
  if (token) {
    await revokeSessionByToken(token, "LOGOUT");
  }
  await clearSessionCookie();
  return jsonOk({ status: "ok" });
}
