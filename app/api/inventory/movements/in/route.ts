import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { stockInSchema } from "@/lib/inventory/schemas";
import { inventoryErrorResponse, postStockIn } from "@/lib/inventory/service";

export async function POST(request: Request) {
  const auth = await guardMutation(request, "inv:stock-in");
  if (auth.response) return auth.response;
  const parsed = stockInSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.error.issues[0]?.message ?? "Input tidak valid",
    });
  }
  const result = await postStockIn(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
