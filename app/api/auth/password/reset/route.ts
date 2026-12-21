import { z } from "zod";
import { resetPassword } from "@/lib/auth/account";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";

const schema = z.object({
  token: z.string().trim().min(1).max(512),
  newPassword: z.string().min(1).max(256),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejected();
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const result = await resetPassword({
    token: parsed.data.token,
    newPassword: parsed.data.newPassword,
  });
  if (!result.ok) return jsonError(400, result.code, result.message);
  return jsonOk({ status: "ok" });
}
