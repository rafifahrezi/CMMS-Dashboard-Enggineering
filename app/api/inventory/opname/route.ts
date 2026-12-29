import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { opnameCreateSchema, parseOpnameListQuery } from "@/lib/inventory/schemas";
import { createStockCount, inventoryErrorResponse, listStockCounts } from "@/lib/inventory/service";

export async function GET(request: Request) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const parsed = parseOpnameListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await listStockCounts(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request, "inv:opname");
  if (auth.response) return auth.response;
  const parsed = opnameCreateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.error.issues[0]?.message ?? "Input tidak valid",
    });
  }
  const result = await createStockCount(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
