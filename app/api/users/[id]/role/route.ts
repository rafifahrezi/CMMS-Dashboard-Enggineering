import { z } from "zod";
import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { assignUserRole } from "@/services/user.service";

const schema = z.object({ roleCode: z.string().trim().min(1) });

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.role.assign");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = Number.parseInt(id, 10);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const assigned = await assignUserRole(
    result.ctx,
    targetUserId,
    parsed.data.roleCode,
  );
  if (!assigned.ok) return jsonError(403, assigned.code);
  return jsonOk({ status: "ok" });
}
