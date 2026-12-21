import { z } from "zod";
import { requestPasswordReset } from "@/lib/auth/account";
import { isProduction } from "@/lib/auth/config";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";

const schema = z.object({ identifier: z.string().trim().min(1).max(320) });

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejected();
  const body = await readJsonBody(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");

  const { token } = await requestPasswordReset(parsed.data.identifier);
  // Response is always identical to prevent account enumeration.
  // shortcut: no mail transport yet; the token is only echoed in non-production
  // so local testing works. Wire an email provider before production launch.
  return jsonOk({
    status: "ok",
    ...(!isProduction() && token ? { devResetToken: token } : {}),
  });
}
