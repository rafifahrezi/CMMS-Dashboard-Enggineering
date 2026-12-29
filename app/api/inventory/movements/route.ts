import { guard } from "@/lib/auth/guard";
import { jsonOk } from "@/lib/http";
import { parseMovementListQuery } from "@/lib/inventory/schemas";
import { inventoryErrorResponse, listMovements } from "@/lib/inventory/service";

export async function GET(request: Request) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const parsed = parseMovementListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await listMovements(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}
