import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/context";
import { hasPermission } from "@/lib/authorization/access-control";
import { forbidden, unauthenticated } from "@/lib/http";
import { csrfRejected, isSameOriginRequest } from "@/lib/security/csrf";
import { recordAudit } from "@/lib/security/audit";
import { getRequestMeta } from "@/lib/security/request-meta";
import type { AuthContext } from "@/lib/types/auth";

export type GuardResult =
  | { ctx: AuthContext; response?: never }
  | { ctx?: never; response: NextResponse };

async function recordDenied(
  request: Request | undefined,
  input: {
    actorUserId?: number | null;
    permission?: string;
    code: string;
    result: "DENIED" | "CSRF_REJECTED";
  },
): Promise<void> {
  if (!request) return;
  try {
    const meta = getRequestMeta(request);
    const url = new URL(request.url);
    await recordAudit({
      actorUserId: input.actorUserId ?? null,
      action: "authz.denied",
      module: "security",
      entityType: "Route",
      entityId: `${request.method} ${url.pathname}`,
      newValues: {
        permission: input.permission ?? null,
        code: input.code,
        method: request.method,
        path: url.pathname,
      },
      result: input.result,
      ...meta,
    });
  } catch {
    // Authorization decision must not depend on audit availability.
  }
}

/**
 * Mandatory server-side gate for Route Handlers and Server Actions.
 * Default deny: unauthenticated => 401, missing permission => 403.
 */
export async function guard(
  permission?: string,
  request?: Request,
): Promise<GuardResult> {
  const ctx = await getAuthContext();
  if (!ctx) {
    await recordDenied(request, {
      permission,
      code: "UNAUTHENTICATED",
      result: "DENIED",
    });
    return { response: unauthenticated() };
  }
  if (permission && !hasPermission(ctx, permission)) {
    await recordDenied(request, {
      actorUserId: ctx.userId,
      permission,
      code: "FORBIDDEN",
      result: "DENIED",
    });
    return { response: forbidden() };
  }
  return { ctx };
}

/** Same as guard() plus same-origin validation for state-changing requests. */
export async function guardMutation(
  request: Request,
  permission?: string,
): Promise<GuardResult> {
  if (!isSameOriginRequest(request)) {
    const ctx = await getAuthContext();
    await recordDenied(request, {
      actorUserId: ctx?.userId ?? null,
      permission,
      code: "INVALID_ORIGIN",
      result: "CSRF_REJECTED",
    });
    return { response: csrfRejected() as NextResponse };
  }
  return guard(permission, request);
}
