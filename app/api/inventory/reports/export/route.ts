import { guard } from "@/lib/auth/guard";
import { parseInventoryReportQuery } from "@/lib/inventory/schemas";
import { exportInventoryReportCsv, inventoryErrorResponse } from "@/lib/inventory/service";

export async function GET(request: Request) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const parsed = parseInventoryReportQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await exportInventoryReportCsv(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return new Response(result.data.csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.data.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
