import { startMfaSetup, startMfaSetupForPendingSession } from "@/lib/auth/account";
import { readSessionCookie } from "@/lib/auth/cookies";
import { findSessionByToken, isSessionActive } from "@/lib/auth/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";

/**
 * Starts TOTP enrollment.
 * - Authenticated session: requires current password reauthentication.
 * - Pending-MFA session (privileged first login): no password needed again.
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejected();
  const token = await readSessionCookie();
  if (!token) return jsonError(401, "INVALID_SESSION");
  const session = await findSessionByToken(token);
  if (!session || !isSessionActive(session)) {
    return jsonError(401, "INVALID_SESSION");
  }

  if (session.mfaVerifiedAt === null) {
    const result = await startMfaSetupForPendingSession({ userId: session.userId });
    if (!result.ok) return jsonError(400, result.code, result.message);
    return jsonOk({ secret: result.secret, otpauthUri: result.otpauthUri });
  }

  const body = await readJsonBody(request);
  const currentPassword =
    typeof body?.currentPassword === "string" ? body.currentPassword : null;
  const result = await startMfaSetup({
    userId: session.userId,
    currentPassword,
  });
  if (!result.ok) {
    return jsonError(result.code === "INVALID_CURRENT_PASSWORD" ? 400 : 409, result.code);
  }
  return jsonOk({ secret: result.secret, otpauthUri: result.otpauthUri });
}
