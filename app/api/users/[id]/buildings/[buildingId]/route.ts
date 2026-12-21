import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { removeUserBuilding } from "@/services/user.service";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; buildingId: string }> },
) {
  const result = await guardMutation(request, "user.scope.assign");
  if (result.response) return result.response;
  const { id, buildingId } = await context.params;
  const targetUserId = Number.parseInt(id, 10);
  const targetBuildingId = Number.parseInt(buildingId, 10);
  if (
    !Number.isInteger(targetUserId) ||
    targetUserId <= 0 ||
    !Number.isInteger(targetBuildingId) ||
    targetBuildingId <= 0
  ) {
    return jsonError(400, "INVALID_INPUT");
  }
  const removed = await removeUserBuilding(
    result.ctx,
    targetUserId,
    targetBuildingId,
    { meta: getRequestMeta(request) },
  );
  if (!removed.ok) {
    const status =
      removed.code === "FORBIDDEN" || removed.code.startsWith("SELF_")
        ? 403
        : removed.code === "NOT_FOUND"
          ? 404
          : removed.code === "BUILDING_SCOPE_REQUIRED"
            ? 409
            : 400;
    return jsonError(status, removed.code);
  }
  return jsonOk({ status: "ok" });
}
