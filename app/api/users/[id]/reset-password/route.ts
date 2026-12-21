import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { resetPasswordSchema } from "@/lib/users/schemas";
import { resetUserPassword } from "@/services/user.service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.disable");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = Number.parseInt(id, 10);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const body = await readJsonBody(request);
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const reset = await resetUserPassword(result.ctx, targetUserId, {
    reason: parsed.data.reason,
    meta: getRequestMeta(request),
  });
  if (!reset.ok) {
    const status =
      reset.code === "FORBIDDEN" || reset.code.startsWith("SELF_")
        ? 403
        : reset.code === "NOT_FOUND"
          ? 404
          : 400;
    return jsonError(status, reset.code);
  }
  return jsonOk({
    status: "ok",
    temporaryPassword: reset.temporaryPassword,
    revokedSessions: reset.revokedSessions,
  });
}
