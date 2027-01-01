import { z } from "zod";
import { getClientMeta } from "@/lib/auth/config";
import { login } from "@/lib/auth/login";
import { readSessionCookie, setSessionCookie } from "@/lib/auth/cookies";
import { hashToken } from "@/lib/auth/tokens";
import { prisma } from "@/lib/prisma";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";

const schema = z.object({
  identifier: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(256),
  rememberMe: z.boolean().optional(),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejected();
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");

  const meta = getClientMeta(request);
  const result = await login({
    identifier: parsed.data.identifier,
    password: parsed.data.password,
    rememberMe: parsed.data.rememberMe,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (result.status === "invalid") {
    // Generic message: never reveal whether the account exists or is disabled.
    return jsonError(401, "INVALID_CREDENTIALS", "Email/username atau password salah");
  }
  if (result.status === "rate_limited") {
    return Response.json(
      { error: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
    );
  }

  const previousToken = await readSessionCookie();
  if (previousToken) {
    await prisma.session.deleteMany({
      where: { tokenHash: hashToken(previousToken) },
    });
  }
  await setSessionCookie(result.token, parsed.data.rememberMe === true);

  if (result.status === "mfa_required") {
    return jsonOk({ status: "mfa_required", setupRequired: result.setupRequired });
  }
  return jsonOk({ status: "ok" });
}
