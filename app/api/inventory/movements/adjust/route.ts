import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { createAdjustmentSchema } from "@/lib/inventory/schemas";
import { createAdjustment, inventoryErrorResponse } from "@/lib/inventory/service";

export async function POST(request: Request) {
  const auth = await guardMutation(request, "inv:adjust");
  if (auth.response) return auth.response;
  const parsed = createAdjustmentSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.error.issues[0]?.message ?? "Input tidak valid",
    });
  }
  const result = await createAdjustment(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
