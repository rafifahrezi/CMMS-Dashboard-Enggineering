import { guardMutation } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/security/request-meta";
import { convertSchema } from "@/lib/work-orders/schemas";
import { createFromWr, woErrorResponse } from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request, "wr:convert");
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Request tidak ditemukan" });
  }
  const rawText = await request.text();
  let body: unknown = {};
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Body JSON tidak valid" });
    }
  }
  const parsed = convertSchema.safeParse(body);
  if (!parsed.success) {
    return woErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input konversi tidak valid",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await createFromWr(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
