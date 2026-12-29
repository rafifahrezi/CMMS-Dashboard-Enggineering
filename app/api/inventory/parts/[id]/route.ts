import { guard, guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parseInventoryId } from "@/lib/inventory/rules";
import { partUpdateSchema } from "@/lib/inventory/schemas";
import {
  deactivatePart,
  getPart,
  inventoryErrorResponse,
  updatePart,
} from "@/lib/inventory/service";

type Ctx = { params: Promise<{ id: string }> };

function idOr404(raw: string) {
  const id = parseInventoryId(raw);
  if (id === null) {
    return {
      response: inventoryErrorResponse({ ok: false, code: "NOT_FOUND", message: "Part tidak ditemukan" }),
    };
  }
  return { id };
}

export async function GET(request: Request, context: Ctx) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const { id: raw } = await context.params;
  const parsed = idOr404(raw);
  if (parsed.response) return parsed.response;
  const result = await getPart(auth.ctx, parsed.id);
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function PATCH(request: Request, context: Ctx) {
  const auth = await guardMutation(request, "inv:part-manage");
  if (auth.response) return auth.response;
  const { id: raw } = await context.params;
  const parsed = idOr404(raw);
  if (parsed.response) return parsed.response;
  const body = await readJsonBody(request);
  const input = partUpdateSchema.safeParse(body);
  if (!input.success) {
    return inventoryErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: input.error.issues[0]?.message ?? "Input tidak valid",
      details: { issues: input.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await updatePart(auth.ctx, parsed.id, input.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function DELETE(request: Request, context: Ctx) {
  const auth = await guardMutation(request, "inv:part-manage");
  if (auth.response) return auth.response;
  const { id: raw } = await context.params;
  const parsed = idOr404(raw);
  if (parsed.response) return parsed.response;
  const result = await deactivatePart(auth.ctx, parsed.id, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data });
}
