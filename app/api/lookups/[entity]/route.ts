import { guard } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { getEntityConfig } from "@/lib/master/registry";
import { lookupMasterData } from "@/lib/master/service";

function parsePositive(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ entity: string }> },
) {
  const result = await guard(undefined, request);
  if (result.response) return result.response;
  const { entity } = await context.params;
  const config = getEntityConfig(entity);
  if (!config) return jsonError(404, "NOT_FOUND");

  const params = new URL(request.url).searchParams;
  const parentId = parsePositive(params.get("parentId"));
  if (parentId === null) return jsonError(422, "INVALID_INPUT", "parentId tidak valid");
  const includeId = parsePositive(params.get("include"));
  if (includeId === null) return jsonError(422, "INVALID_INPUT", "include tidak valid");

  const rows = await lookupMasterData(result.ctx, config.slug, {
    parentId,
    includeId,
  });
  if (!rows.ok) {
    return jsonError(rows.code === "NOT_FOUND" ? 404 : 403, rows.code);
  }
  const response = jsonOk({ data: rows.data });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
