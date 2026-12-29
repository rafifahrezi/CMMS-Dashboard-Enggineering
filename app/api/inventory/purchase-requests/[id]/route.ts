import { guard } from "@/lib/auth/guard";
import { parseInventoryId } from "@/lib/inventory/rules";
import { getPurchaseRequest, inventoryErrorResponse } from "@/lib/inventory/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guard("inv:pr-read", request);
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
  const result = await getPurchaseRequest(auth.ctx, id);
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data });
}
