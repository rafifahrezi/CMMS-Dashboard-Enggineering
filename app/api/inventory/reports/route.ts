import { guard } from "@/lib/auth/guard";
import { jsonOk } from "@/lib/http";
import { parseInventoryReportQuery } from "@/lib/inventory/schemas";
import { getInventoryReport, inventoryErrorResponse } from "@/lib/inventory/service";

export async function GET(request: Request) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const parsed = parseInventoryReportQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await getInventoryReport(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return jsonOk(result.data);
}
