import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { revokeSessionsSchema } from "@/lib/users/schemas";
import { revokeUserSessions } from "@/services/user.service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.session.revoke");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = Number.parseInt(id, 10);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const body = await readJsonBody(request);
  const parsed = revokeSessionsSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const revoked = await revokeUserSessions(result.ctx, targetUserId, {
    reason: parsed.data.reason,
    meta: getRequestMeta(request),
  });
  if (!revoked.ok) {
    const status =
      revoked.code === "FORBIDDEN" || revoked.code.startsWith("SELF_")
        ? 403
        : revoked.code === "NOT_FOUND"
          ? 404
          : 400;
    return jsonError(status, revoked.code);
  }
  return jsonOk({
    status: "ok",
    revokedSessions: revoked.revokedSessions,
  });
}
