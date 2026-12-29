import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parseInventoryId } from "@/lib/inventory/rules";
import { adjustmentDecisionSchema } from "@/lib/inventory/schemas";
import { decideAdjustment, inventoryErrorResponse } from "@/lib/inventory/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request, "inv:adjust-approve");
  if (auth.response) return auth.response;
  const { id: raw } = await context.params;
  const id = parseInventoryId(raw);
  if (id === null) {
    return inventoryErrorResponse({
      ok: false,
      code: "NOT_FOUND",
      message: "Adjustment tidak ditemukan",
    });
  }
  const parsed = adjustmentDecisionSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Keputusan tidak valid" });
  }
  const result = await decideAdjustment(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data });
}
