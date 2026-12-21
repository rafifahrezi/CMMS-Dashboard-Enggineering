import { guard } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { listUserAudit } from "@/services/user.service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guard("audit.view", request);
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = parseId(id);
  if (targetUserId === null) return jsonError(400, "INVALID_INPUT");
  const url = new URL(request.url);
  const page = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const pageSizeParam = url.searchParams.get("pageSize");
  const pageSize = pageSizeParam ? Number.parseInt(pageSizeParam, 10) : 20;
  const logs = await listUserAudit(result.ctx, targetUserId, {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 20,
  });
  if (!logs.ok) return jsonError(logs.code === "NOT_FOUND" ? 404 : 403, logs.code);
  return jsonOk(logs);
}
