import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { updateOwnProfile } from "@/services/user.service";
import { z } from "zod";

const profileSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();

export async function GET() {
  const result = await guard();
  if (result.response) return result.response;
  const ctx = result.ctx;
  return jsonOk({
    user: {
      id: ctx.userId,
      employeeCode: ctx.employeeCode,
      name: ctx.name,
      email: ctx.email,
      username: ctx.username,
      role: ctx.role,
    },
    permissions: ctx.permissions,
    scope: {
      global: ctx.globalBuildingScope,
      buildingIds: ctx.buildingIds,
      familyRestrictions: ctx.familyRestrictions,
    },
    mfaVerified: ctx.mfaVerified,
  });
}

export async function PATCH(request: Request) {
  const result = await guardMutation(request);
  if (result.response) return result.response;
  const body = await readJsonBody(request);
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const updated = await updateOwnProfile(
    result.ctx,
    parsed.data,
    getRequestMeta(request),
  );
  if (!updated.ok) return jsonError(400, updated.code);
  return jsonOk({ status: "ok", name: updated.name });
}