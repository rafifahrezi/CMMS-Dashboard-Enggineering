import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parseInventoryId } from "@/lib/inventory/rules";
import { purchaseRequestDecisionSchema } from "@/lib/inventory/schemas";
import { decidePurchaseRequest, inventoryErrorResponse } from "@/lib/inventory/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request, "inv:pr-approve");
  if (auth.response) return auth.response;
  const { id: raw } = await context.params;
  const id = parseInventoryId(raw);
  if (id === null) {
    return inventoryErrorResponse({
      ok: false,
      code: "NOT_FOUND",
      message: "Purchase request tidak ditemukan",
    });
  }
  const parsed = purchaseRequestDecisionSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Keputusan tidak valid" });
  }
  const result = await decidePurchaseRequest(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data });
}
