import { z } from "zod";
import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { assignUserScope } from "@/services/user.service";

const schema = z.object({
  buildingIds: z.array(z.number().int().positive()),
  familyRestrictions: z.array(z.string().trim().min(1).max(120)).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.scope.assign");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = Number.parseInt(id, 10);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const assigned = await assignUserScope(result.ctx, targetUserId, parsed.data);
  if (!assigned.ok) return jsonError(403, assigned.code);
  return jsonOk({ status: "ok" });
}
