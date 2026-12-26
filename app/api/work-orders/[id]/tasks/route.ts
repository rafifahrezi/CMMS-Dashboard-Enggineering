import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { taskCreateSchema } from "@/lib/work-orders/schemas";
import { addTask, woErrorResponse } from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request, "wo:update");
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
  }
  const parsed = taskCreateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Tugas tidak valid" });
  }
  const result = await addTask(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
