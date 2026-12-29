import { guard } from "@/lib/auth/guard";
import { jsonOk } from "@/lib/http";
import { parseAdjustmentListQuery } from "@/lib/inventory/schemas";
import { inventoryErrorResponse, listAdjustments } from "@/lib/inventory/service";

export async function GET(request: Request) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const parsed = parseAdjustmentListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await listAdjustments(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}
