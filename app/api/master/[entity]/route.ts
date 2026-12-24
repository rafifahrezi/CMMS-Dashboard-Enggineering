import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { masterErrorResponse } from "@/lib/master/http";
import { getEntityConfig } from "@/lib/master/registry";
import { parseMasterListQuery } from "@/lib/master/schemas";
import { createMasterData, listMasterData } from "@/lib/master/service";
import { getRequestMeta } from "@/lib/security/request-meta";

export async function GET(
  request: Request,
  context: { params: Promise<{ entity: string }> },
) {
  const result = await guard("master_data.view", request);
  if (result.response) return result.response;
  const { entity } = await context.params;
  const config = getEntityConfig(entity);
  if (!config) return jsonError(404, "NOT_FOUND");

  const parsed = parseMasterListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return jsonError(422, parsed.code, parsed.message);

  const list = await listMasterData(result.ctx, config.slug, parsed.filters);
  if (!list.ok) return masterErrorResponse(list);
  return jsonOk({
    data: list.data.rows,
    page: list.data.page,
    pageSize: list.data.pageSize,
    total: list.data.total,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ entity: string }> },
) {
  const result = await guardMutation(request, "master_data.create");
  if (result.response) return result.response;
  const { entity } = await context.params;
  const config = getEntityConfig(entity);
  if (!config) return jsonError(404, "NOT_FOUND");

  const body = await readJsonBody(request);
  if (!body) return jsonError(422, "INVALID_INPUT");
  const created = await createMasterData(
    result.ctx,
    config.slug,
    body,
    getRequestMeta(request),
  );
  if (!created.ok) return masterErrorResponse(created);
  return jsonOk({ data: created.data }, 201);
}
