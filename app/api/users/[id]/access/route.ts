import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { updateUserAccessSchema } from "@/lib/users/schemas";
import { updateUserAccess } from "@/services/user.service";

function statusForCode(code: string): number {
  if (code === "FORBIDDEN" || code.startsWith("SELF_")) return 403;
  if (code === "NOT_FOUND") return 404;
  if (
    code === "LAST_ADMIN_FORBIDDEN" ||
    code === "BUILDING_SCOPE_REQUIRED" ||
    code === "CONFLICT"
  ) {
    return 409;
  }
  return 400;
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.role.assign");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = Number.parseInt(id, 10);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const body = await readJsonBody(request);
  const parsed = updateUserAccessSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");

  const updated = await updateUserAccess(
    result.ctx,
    targetUserId,
    parsed.data,
    getRequestMeta(request),
  );
  if (!updated.ok) return jsonError(statusForCode(updated.code), updated.code);
  return jsonOk({ status: "ok" });
}
