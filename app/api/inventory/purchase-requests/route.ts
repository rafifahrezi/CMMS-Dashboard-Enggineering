import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parsePrListQuery, purchaseRequestCreateSchema } from "@/lib/inventory/schemas";
import {
  createPurchaseRequest,
  inventoryErrorResponse,
  listPurchaseRequests,
} from "@/lib/inventory/service";

export async function GET(request: Request) {
  const auth = await guard("inv:pr-read", request);
  if (auth.response) return auth.response;
  const parsed = parsePrListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await listPurchaseRequests(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request, "inv:pr-create");
  if (auth.response) return auth.response;
  const parsed = purchaseRequestCreateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.error.issues[0]?.message ?? "Input tidak valid",
    });
  }
  const result = await createPurchaseRequest(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
