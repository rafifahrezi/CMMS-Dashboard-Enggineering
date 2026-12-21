import { revokeOwnSession } from "@/lib/auth/account";
import { clearSessionCookie } from "@/lib/auth/cookies";
import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guardResult = await guardMutation(request);
  if (guardResult.response) return guardResult.response;
  const { id } = await context.params;
  const sessionId = Number.parseInt(id, 10);
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const ok = await revokeOwnSession(guardResult.ctx.userId, sessionId);
  if (!ok) return jsonError(404, "NOT_FOUND");
  if (sessionId === guardResult.ctx.sessionId) {
    await clearSessionCookie();
  }
  return jsonOk({ status: "ok" });
}
