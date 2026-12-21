import { z } from "zod";
import { changePassword } from "@/lib/auth/account";
import { guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";

const schema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
});

export async function POST(request: Request) {
  const guardResult = await guardMutation(request);
  if (guardResult.response) return guardResult.response;
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const result = await changePassword({
    userId: guardResult.ctx.userId,
    sessionId: guardResult.ctx.sessionId,
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
  });
  if (!result.ok) return jsonError(400, result.code, result.message);
  return jsonOk({ status: "ok" });
}
