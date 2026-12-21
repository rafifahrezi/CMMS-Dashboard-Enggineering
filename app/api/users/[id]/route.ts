import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { updateUserProfileSchema } from "@/lib/users/schemas";
import { getUser, updateUserProfile } from "@/services/user.service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guard("user.view", request);
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = parseId(id);
  if (targetUserId === null) return jsonError(400, "INVALID_INPUT");
  const found = await getUser(result.ctx, targetUserId, getRequestMeta(request));
  if (!found.ok) {
    return jsonError(found.code === "NOT_FOUND" ? 404 : 403, found.code);
  }
  return jsonOk({ user: found.user });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.update");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = parseId(id);
  if (targetUserId === null) return jsonError(400, "INVALID_INPUT");
  const body = await readJsonBody(request);
  const parsed = updateUserProfileSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const updated = await updateUserProfile(
    result.ctx,
    targetUserId,
    parsed.data,
    getRequestMeta(request),
  );
  if (!updated.ok) {
    const status =
      updated.code === "NOT_FOUND"
        ? 404
        : updated.code === "DUPLICATE_USER"
          ? 409
          : updated.code === "FORBIDDEN"
            ? 403
            : 400;
    return jsonError(status, updated.code);
  }
  return jsonOk({ user: updated.user });
}
