import { guard, guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { updateSchema } from "@/lib/work-requests/schemas";
import { getWr, updateWr, wrErrorResponse } from "@/lib/work-requests/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function notFound() {
  return wrErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Request tidak ditemukan" });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guard("wr:read", request);
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) return notFound();
  const result = await getWr(auth.ctx, id);
  if (!result.ok) return wrErrorResponse(result);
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
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Input tidak valid" });
  }
  const result = await updateWr(
    auth.ctx,
    id,
    parsed.data,
    getRequestMeta(request),
  );
  if (!result.ok) return wrErrorResponse(result);
  return Response.json({ data: result.data });
}

export function DELETE() {
  return new Response(
    JSON.stringify({
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Work Request tidak mendukung hapus permanen",
      },
    }),
    {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "GET, PATCH" },
    },
  );
}
