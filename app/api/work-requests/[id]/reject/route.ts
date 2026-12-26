import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { rejectSchema } from "@/lib/work-requests/schemas";
import { rejectWr, wrErrorResponse } from "@/lib/work-requests/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request, "wr:triage");
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return wrErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Request tidak ditemukan" });
  }
  const body = await readJsonBody(request);
  const parsed = rejectSchema.safeParse(body);
  if (!parsed.success) {
    return wrErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Alasan penolakan wajib diisi minimal 5 karakter",
      details: { field: "reason" },
    });
  }
  const result = await rejectWr(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return wrErrorResponse(result);
  return Response.json({ data: result.data });
}
