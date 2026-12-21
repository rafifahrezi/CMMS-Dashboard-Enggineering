import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { updateUserStatusSchema } from "@/lib/users/schemas";
import { setUserActive, setUserLocked } from "@/services/user.service";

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
  const parsed = updateUserStatusSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const meta = getRequestMeta(request);
  const options = { reason: parsed.data.reason, meta };

  if (typeof parsed.data.isActive === "boolean") {
    const updated = await setUserActive(
      result.ctx,
      targetUserId,
      parsed.data.isActive,
      options,
    );
    if (!updated.ok) {
      const status =
        updated.code === "FORBIDDEN" || updated.code.startsWith("SELF_")
          ? 403
          : updated.code === "NOT_FOUND"
            ? 404
            : updated.code === "LAST_ADMIN_FORBIDDEN" ||
                updated.code === "CONFLICT"
              ? 409
              : 400;
      return jsonError(status, updated.code);
    }
  }
  if (typeof parsed.data.isLocked === "boolean") {
    const updated = await setUserLocked(
      result.ctx,
      targetUserId,
      parsed.data.isLocked,
      options,
    );
    if (!updated.ok) {
      const status =
        updated.code === "FORBIDDEN" || updated.code.startsWith("SELF_")
          ? 403
          : updated.code === "NOT_FOUND"
            ? 404
            : updated.code === "CONFLICT"
              ? 409
              : 400;
      return jsonError(status, updated.code);
    }
  }
  return jsonOk({ status: "ok" });
}
