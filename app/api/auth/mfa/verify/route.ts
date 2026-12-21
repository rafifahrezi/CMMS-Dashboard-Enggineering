import { z } from "zod";
import { verifyMfaCode } from "@/lib/auth/account";
import { readSessionCookie } from "@/lib/auth/cookies";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";

const schema = z.object({
  code: z.string().trim().min(6).max(32),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejected();
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");

  const token = await readSessionCookie();
  if (!token) return jsonError(401, "INVALID_SESSION");

  const result = await verifyMfaCode({ token, code: parsed.data.code });
  if (!result.ok) {
    const status =
      result.code === "INVALID_SESSION"
        ? 401
        : result.code === "RATE_LIMITED"
          ? 429
          : 400;
    return jsonError(status, result.code);
  }
  return jsonOk({
    status: "ok",
    recoveryCodes: result.recoveryCodes,
    mfaEnabledNow: result.mfaEnabledNow,
  });
}
