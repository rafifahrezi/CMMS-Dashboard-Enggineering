import { guard, guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { correctSchema, updateSchema } from "@/lib/work-orders/schemas";
import {
  correctWo,
  getWo,
  updateWo,
  woErrorResponse,
} from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function notFound() {
  return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guard("wo:read", request);
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) return notFound();
  const result = await getWo(auth.ctx, id);
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) return notFound();
  const body = await readJsonBody(request);
  if (!body) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Input tidak valid" });
  }
  const isCorrection = Object.prototype.hasOwnProperty.call(body, "correctionReason");
  if (isCorrection) {
    const parsed = correctSchema.safeParse(body);
    if (!parsed.success) {
      return woErrorResponse({
        ok: false,
        code: "INVALID_INPUT",
        message: "Input koreksi tidak valid",
        details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
      });
    }
    const result = await correctWo(auth.ctx, id, parsed.data, getRequestMeta(request));
    if (!result.ok) return woErrorResponse(result);
    return Response.json({ data: result.data });
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return woErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input tidak valid",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await updateWo(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}

export function DELETE() {
  return new Response(
    JSON.stringify({
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Work Order tidak mendukung hapus permanen",
      },
    }),
    {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "GET, PATCH" },
    },
  );
}
