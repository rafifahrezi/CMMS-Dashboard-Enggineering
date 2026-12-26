import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { taskUpdateSchema } from "@/lib/work-orders/schemas";
import { deleteTask, updateTask, woErrorResponse } from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { id: rawId, taskId: rawTaskId } = await context.params;
  const id = parseId(rawId);
  const taskId = parseId(rawTaskId);
  if (id === null || taskId === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Tugas tidak ditemukan" });
  }
  const parsed = taskUpdateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Tugas tidak valid" });
  }
  const result = await updateTask(auth.ctx, id, taskId, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await guardMutation(request, "wo:update");
  if (auth.response) return auth.response;
  const { id: rawId, taskId: rawTaskId } = await context.params;
  const id = parseId(rawId);
  const taskId = parseId(rawTaskId);
  if (id === null || taskId === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Tugas tidak ditemukan" });
  }
  const result = await deleteTask(auth.ctx, id, taskId, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}
