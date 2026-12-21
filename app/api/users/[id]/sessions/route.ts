import { guard, guardMutation } from "@/lib/auth/guard";
import { listActiveSessions } from "@/lib/auth/session";
import { jsonError, jsonOk } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { getRequestMeta } from "@/lib/security/request-meta";
import { userScopeWhere } from "@/lib/users/where";
import { revokeUserSessions } from "@/services/user.service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guard("user.session.revoke", request);
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = parseId(id);
  if (targetUserId === null) return jsonError(400, "INVALID_INPUT");
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(result.ctx) },
    select: { id: true },
  });
  if (!target) return jsonError(404, "NOT_FOUND");
  const existing = await listActiveSessions(targetUserId);
  return jsonOk({
    sessions: existing.map((session) => ({
      id: session.id,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
    })),
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "user.session.revoke");
  if (result.response) return result.response;
  const { id } = await context.params;
  const targetUserId = parseId(id);
  if (targetUserId === null) return jsonError(400, "INVALID_INPUT");
  const revoked = await revokeUserSessions(result.ctx, targetUserId, {
    meta: getRequestMeta(request),
  });
  if (!revoked.ok) {
    const status =
      revoked.code === "FORBIDDEN" || revoked.code.startsWith("SELF_")
        ? 403
        : revoked.code === "NOT_FOUND"
          ? 404
          : 400;
    return jsonError(status, revoked.code);
  }
  return jsonOk({
    status: "ok",
    revokedSessions: revoked.revokedSessions,
  });
}