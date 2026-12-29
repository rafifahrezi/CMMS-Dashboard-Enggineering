import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { woPartUpdateSchema } from "@/lib/work-orders/schemas";
import { removeWoPart, updateWoPart, woErrorResponse } from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; partId: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { id: rawId, partId: rawPartId } = await context.params;
  const id = parseId(rawId);
  const partId = parseId(rawPartId);
  if (id === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
  }
  if (partId === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Part tidak ditemukan" });
  }
  const parsed = woPartUpdateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Qty tidak valid" });
  }
  const result = await updateWoPart(auth.ctx, id, partId, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; partId: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { id: rawId, partId: rawPartId } = await context.params;
  const id = parseId(rawId);
  const partId = parseId(rawPartId);
  if (id === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
  }
  if (partId === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Part tidak ditemukan" });
  }
  const result = await removeWoPart(auth.ctx, id, partId, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}
