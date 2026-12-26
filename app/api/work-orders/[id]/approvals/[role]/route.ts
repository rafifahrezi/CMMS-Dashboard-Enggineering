import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { approvalDecisionSchema, approvalRoleSchema } from "@/lib/work-orders/schemas";
import { decideApproval, woErrorResponse } from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; role: string }> },
) {
  const auth = await guardMutation(request, "wo:approve");
  if (auth.response) return auth.response;
  const { id: rawId, role: rawRole } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
  }
  const role = approvalRoleSchema.safeParse(rawRole);
  if (!role.success) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Role persetujuan tidak valid" });
  }
  const parsed = approvalDecisionSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Keputusan tidak valid" });
  }
  const result = await decideApproval(auth.ctx, id, role.data, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}
