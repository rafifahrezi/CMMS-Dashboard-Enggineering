import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import {
  authConfig,
  daysFromNow,
  minutesFromNow,
} from "@/lib/auth/config";
import { generateToken, hashToken } from "@/lib/auth/tokens";
import {
  GLOBAL_SCOPE_ROLES,
  MFA_REQUIRED_ROLES,
  isRoleCode,
  type RoleCode,
} from "@/lib/authorization/permissions";
import { recordSessionEvent } from "@/lib/security/audit";
import type { AuthContext } from "@/lib/types/auth";

type SessionLike = {
  id: number;
  revokedAt: Date | null;
  expiresAt: Date;
  idleExpiresAt: Date;
  mfaVerifiedAt: Date | null;
};

/** Pure expiry / revocation check used by session validation and tests. */
export function isSessionActive(session: SessionLike, now: Date = new Date()): boolean {
  if (session.revokedAt) return false;
  if (session.expiresAt.getTime() <= now.getTime()) return false;
  if (session.idleExpiresAt.getTime() <= now.getTime()) return false;
  return true;
}

export function sessionExpiryFor(
  rememberMe: boolean,
  now: Date = new Date(),
): { expiresAt: Date; idleExpiresAt: Date } {
  const expiresAt = rememberMe
    ? daysFromNow(authConfig.rememberMeDays, now)
    : new Date(now.getTime() + authConfig.sessionAbsoluteHours * 3_600_000);
  const idleCandidate = minutesFromNow(authConfig.sessionIdleMinutes, now);
  const idleExpiresAt =
    idleCandidate.getTime() < expiresAt.getTime() ? idleCandidate : expiresAt;
  return { expiresAt, idleExpiresAt };
}

export const sessionUserInclude = {
  user: {
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
      buildings: true,
      families: true,
      mfa: { select: { enabledAt: true } },
    },
  },
} as const;

export function buildAuthContext(
  session: {
    id: number;
    mfaVerifiedAt: Date | null;
    rememberMe: boolean;
  },
  user: {
    id: number;
    employeeCode: string;
    name: string;
    email: string;
    username: string;
    role: { code: string; permissions: { permission: { code: string } }[] };
    buildings: { buildingId: number }[];
    families: { equipmentFamily: string }[];
  },
): AuthContext | null {
  if (!isRoleCode(user.role.code)) return null;
  const role: RoleCode = user.role.code;
  return {
    sessionId: session.id,
    userId: user.id,
    employeeCode: user.employeeCode,
    name: user.name,
    email: user.email,
    username: user.username,
    role,
    permissions: user.role.permissions.map((rp) => rp.permission.code),
    globalBuildingScope: GLOBAL_SCOPE_ROLES.includes(role),
    buildingIds: user.buildings.map((b) => b.buildingId),
    familyRestrictions: user.families.map((f) => f.equipmentFamily),
    mfaVerified: session.mfaVerifiedAt !== null,
    rememberMe: session.rememberMe,
  };
}

export async function createSession(input: {
  userId: number;
  rememberMe: boolean;
  mfaVerified: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{
  token: string;
  sessionId: number;
  expiresAt: Date;
  idleExpiresAt: Date;
}> {
  const token = generateToken(32);
  const now = new Date();
  let expiresAt: Date;
  let idleExpiresAt: Date;
  if (input.mfaVerified) {
    const expiry = sessionExpiryFor(input.rememberMe, now);
    expiresAt = expiry.expiresAt;
    idleExpiresAt = expiry.idleExpiresAt;
  } else {
    // Pending MFA challenge: short-lived until the second factor succeeds.
    expiresAt = minutesFromNow(authConfig.pendingMfaMinutes, now);
    idleExpiresAt = expiresAt;
  }
  const session = await prisma.session.create({
    data: {
      userId: input.userId,
      tokenHash: hashToken(token),
      rememberMe: input.rememberMe,
      expiresAt,
      idleExpiresAt,
      mfaVerifiedAt: input.mfaVerified ? now : null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      lastSeenAt: now,
    },
  });
  await recordSessionEvent({
    sessionId: session.id,
    userId: input.userId,
    eventType: input.mfaVerified ? "CREATED" : "MFA_PENDING",
  });
  return { token, sessionId: session.id, expiresAt, idleExpiresAt };
}

export async function findSessionByToken(token: string) {
  if (!token || token.length > 512) return null;
  return prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      ...sessionUserInclude,
      user: {
        include: {
          ...sessionUserInclude.user.include,
          mfa: true,
          recoveryCodes: true,
          credential: true,
        },
      },
    },
  });
}

/**
 * Resolve the auth context for a raw session cookie.
 * Loads role, permissions and scope from the database on every call so
 * revocation and permission changes apply immediately.
 */
export async function resolveAuthContextFromToken(
  token: string,
  now: Date = new Date(),
): Promise<AuthContext | null> {
  if (!token || token.length > 512) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: sessionUserInclude,
  });
  if (!session) return null;
  if (!isSessionActive(session, now)) return null;
  if (session.mfaVerifiedAt === null) return null;

  const user = session.user;
  if (!user.isActive || user.isLocked) return null;
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) return null;
  if (!isRoleCode(user.role.code)) return null;
  // Privileged roles cannot hold an active session without enrolled MFA
  // (e.g. if promoted after signing in with password only).
  if (
    MFA_REQUIRED_ROLES.includes(user.role.code) &&
    user.mfa?.enabledAt == null
  ) {
    return null;
  }

  const idleCandidate = minutesFromNow(authConfig.sessionIdleMinutes, now);
  const idleExpiresAt =
    idleCandidate.getTime() < session.expiresAt.getTime()
      ? idleCandidate
      : session.expiresAt;

  await prisma.session.update({
    where: { id: session.id },
    data: { lastSeenAt: now, idleExpiresAt },
  });

  return buildAuthContext(session, user);
}

export async function upgradeSessionAfterMfa(
  sessionId: number,
  rememberMe: boolean,
  now: Date = new Date(),
): Promise<void> {
  const expiry = sessionExpiryFor(rememberMe, now);
  const session = await prisma.session.update({
    where: { id: sessionId },
    data: {
      mfaVerifiedAt: now,
      rememberMe,
      expiresAt: expiry.expiresAt,
      idleExpiresAt: expiry.idleExpiresAt,
      lastSeenAt: now,
    },
  });
  await recordSessionEvent({
    sessionId: session.id,
    userId: session.userId,
    eventType: "MFA_VERIFIED",
  });
}

export async function revokeSession(
  sessionId: number,
  eventType = "REVOKED",
): Promise<void> {
  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
  });
  if (!session) return;
  if (!session.revokedAt) {
    await prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: now },
    });
  }
  await recordSessionEvent({
    sessionId,
    userId: session.userId,
    eventType,
  });
}

export async function revokeSessionByToken(
  token: string,
  eventType = "LOGOUT",
): Promise<number | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
  });
  if (!session) return null;
  await revokeSession(session.id, eventType);
  return session.id;
}

export async function revokeAllUserSessions(
  userId: number,
  options: { exceptSessionId?: number; eventType?: string } = {},
): Promise<number> {
  return revokeAllUserSessionsWith(prisma, userId, options);
}

/** Same revocation using an existing transaction client. */
export async function revokeAllUserSessionsTx(
  client: Prisma.TransactionClient,
  userId: number,
  options: { exceptSessionId?: number; eventType?: string } = {},
): Promise<number> {
  return revokeAllUserSessionsWith(client, userId, options);
}

async function revokeAllUserSessionsWith(
  client: Prisma.TransactionClient | typeof prisma,
  userId: number,
  options: { exceptSessionId?: number; eventType?: string } = {},
): Promise<number> {
  const active = await client.session.findMany({
    where: {
      userId,
      revokedAt: null,
      ...(options.exceptSessionId !== undefined
        ? { id: { not: options.exceptSessionId } }
        : {}),
    },
    select: { id: true },
  });
  if (active.length === 0) return 0;
  const now = new Date();
  const ids = active.map((s) => s.id);
  await client.session.updateMany({
    where: { id: { in: ids }, revokedAt: null },
    data: { revokedAt: now },
  });
  await client.sessionEvent.createMany({
    data: ids.map((id) => ({
      sessionId: id,
      userId,
      eventType: options.eventType ?? "REVOKED_ALL",
    })),
  });
  return ids.length;
}

export async function listActiveSessions(userId: number) {
  const now = new Date();
  return prisma.session.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      idleExpiresAt: { gt: now },
    },
    orderBy: { lastSeenAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
      ipAddress: true,
      userAgent: true,
    },
  });
}
