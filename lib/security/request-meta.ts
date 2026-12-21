import { randomUUID } from "node:crypto";
import { getClientMeta } from "@/lib/auth/config";

export type AuditMeta = {
  requestId: string;
  ipAddress: string | null;
  userAgent: string | null;
};

/**
 * Request metadata for audit rows. `x-request-id` is honoured when supplied by
 * a trusted proxy/client, otherwise a per-request UUID is generated.
 */
export function getRequestMeta(request: Request): AuditMeta {
  const meta = getClientMeta(request);
  const supplied = request.headers.get("x-request-id")?.trim();
  return {
    requestId: supplied ? supplied.slice(0, 128) : randomUUID(),
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
  };
}
