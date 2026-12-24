import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { masterErrorResponse } from "@/lib/master/http";
import { getEntityConfig } from "@/lib/master/registry";
import { setMasterDataStatus } from "@/lib/master/service";
import { getRequestMeta } from "@/lib/security/request-meta";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ entity: string; id: string }> },
) {
  const result = await guardMutation(request, "master_data.deactivate");
  if (result.response) return result.response;
  const { entity, id } = await context.params;
  const config = getEntityConfig(entity);
  const numericId = parseId(id);
  if (!config || numericId === null) return jsonError(404, "NOT_FOUND");

  const body = await readJsonBody(request);
  if (!body) return jsonError(422, "INVALID_INPUT");
  const updated = await setMasterDataStatus(
    result.ctx,
    config.slug,
    numericId,
    body,
    getRequestMeta(request),
  );
  if (!updated.ok) return masterErrorResponse(updated);
  return jsonOk({ data: updated.data });
}
