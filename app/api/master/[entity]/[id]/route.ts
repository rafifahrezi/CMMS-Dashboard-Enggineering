import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { masterErrorResponse } from "@/lib/master/http";
import { getEntityConfig } from "@/lib/master/registry";
import { getMasterData, updateMasterData } from "@/lib/master/service";
import { getRequestMeta } from "@/lib/security/request-meta";

export function DELETE() {
  return new Response(
    JSON.stringify({ error: "METHOD_NOT_ALLOWED", message: "Master data tidak mendukung hapus permanen" }),
    {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "GET, PATCH" },
    },
  );
}

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ entity: string; id: string }> },
) {
  const result = await guard("master_data.view", request);
  if (result.response) return result.response;
  const { entity, id } = await context.params;
  const config = getEntityConfig(entity);
  const numericId = parseId(id);
  if (!config || numericId === null) return jsonError(404, "NOT_FOUND");

  const found = await getMasterData(result.ctx, config.slug, numericId);
  if (!found.ok) return masterErrorResponse(found);
  return jsonOk({ data: found.data });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ entity: string; id: string }> },
) {
  const result = await guardMutation(request, "master_data.update");
  if (result.response) return result.response;
  const { entity, id } = await context.params;
  const config = getEntityConfig(entity);
  const numericId = parseId(id);
  if (!config || numericId === null) return jsonError(404, "NOT_FOUND");

  const body = await readJsonBody(request);
  if (!body) return jsonError(422, "INVALID_INPUT");
  const updated = await updateMasterData(
    result.ctx,
    config.slug,
    numericId,
    body,
    getRequestMeta(request),
  );
  if (!updated.ok) return masterErrorResponse(updated);
  return jsonOk({ data: updated.data });
}
