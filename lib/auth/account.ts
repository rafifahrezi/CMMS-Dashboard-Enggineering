import { prisma } from "@/lib/prisma";
import {
  authConfig,
  minutesFromNow,
} from "@/lib/auth/config";
import {
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from "@/lib/auth/password";
import {
  normalizeRecoveryCode,
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotp,
} from "@/lib/auth/mfa";
import { generateToken, hashToken } from "@/lib/auth/tokens";
import {
  findSessionByToken,
  isSessionActive,
  listActiveSessions,
  revokeAllUserSessions,
  revokeSession,
  upgradeSessionAfterMfa,
} from "@/lib/auth/session";
import {
  buildAuthContext,
  sessionUserInclude,
} from "@/lib/auth/session";
import { isRoleCode, MFA_REQUIRED_ROLES } from "@/lib/authorization/permissions";
import { recordAudit, recordSecurityEvent } from "@/lib/security/audit";
import {
  checkRateLimit,
  resetRateLimit,
} from "@/lib/security/rate-limit";
import type { AuthContext } from "@/lib/types/auth";

export type SimpleResult =
  | { ok: true; message?: string }
  | { ok: false; code: string; message?: string };

export async function changePassword(input: {
  userId: number;
  sessionId: number;
  currentPassword: string;
  newPassword: string;
}): Promise<SimpleResult> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    include: { credential: true },
  });
  if (!user?.credential) return { ok: false, code: "INVALID_CURRENT_PASSWORD" };

  const currentValid = await verifyPassword(
    user.credential.passwordHash,
    input.currentPassword,
  );
  if (!currentValid) return { ok: false, code: "INVALID_CURRENT_PASSWORD" };

  if (await verifyPassword(user.credential.passwordHash, input.newPassword)) {
    return { ok: false, code: "PASSWORD_UNCHANGED" };
  }
  const policyError = validatePasswordPolicy(input.newPassword);
  if (policyError) {
    return { ok: false, code: "WEAK_PASSWORD", message: policyError };
  }

  const passwordHash = await hashPassword(input.newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.userCredential.update({
      where: { userId: user.id },
      data: { passwordHash, passwordChangedAt: new Date() },
    });
    await tx.user.update({
      where: { id: user.id },
      data: { mustChangePassword: false },
    });
  });
  await revokeAllUserSessions(user.id, {
    exceptSessionId: input.sessionId,
    eventType: "PASSWORD_CHANGED",
  });
  await recordSecurityEvent({
    userId: user.id,
    eventType: "PASSWORD_CHANGED",
    severity: "INFO",
  });
  await recordAudit({
    actorUserId: user.id,
    action: "user.password.change",
    module: "user",
    entityType: "User",
    entityId: user.id,
  });
  return { ok: true };
}

/**
 * Always returns ok to callers to prevent account enumeration.
 * The raw reset token is returned only to the server-side mailer caller
 * (or logged in non-production when no mail transport exists).
 */
export async function requestPasswordReset(
  identifier: string,
): Promise<{ token: string | null }> {
  const normalized = identifier.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: { OR: [{ email: normalized }, { username: normalized }] },
    select: { id: true, isActive: true },
  });
  if (!user || !user.isActive) return { token: null };

  const token = generateToken(32);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: minutesFromNow(authConfig.resetTokenMinutes, now),
      },
    });
  });
  await recordSecurityEvent({
    userId: user.id,
    eventType: "PASSWORD_RESET_REQUESTED",
    severity: "INFO",
  });
  return { token };
}

export async function resetPassword(input: {
  token: string;
  newPassword: string;
}): Promise<SimpleResult> {
  const policyError = validatePasswordPolicy(input.newPassword);
  if (policyError) {
    return { ok: false, code: "WEAK_PASSWORD", message: policyError };
  }
  const tokenHash = hashToken(input.token);
  const tokenRow = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: { include: { credential: true } } },
  });
  const now = new Date();
  if (
    !tokenRow ||
    tokenRow.usedAt ||
    tokenRow.expiresAt.getTime() <= now.getTime() ||
    !tokenRow.user.isActive
  ) {
    return { ok: false, code: "INVALID_OR_EXPIRED_TOKEN" };
  }

  const passwordHash = await hashPassword(input.newPassword);
  const consumed = await prisma.$transaction(async (tx) => {
    // Atomic single-use guard: only one request can mark the token used.
    const updated = await tx.passwordResetToken.updateMany({
      where: { id: tokenRow.id, usedAt: null },
      data: { usedAt: now },
    });
    if (updated.count !== 1) return false;
    await tx.passwordResetToken.updateMany({
      where: { userId: tokenRow.userId, usedAt: null },
      data: { usedAt: now },
    });
    await tx.userCredential.update({
      where: { userId: tokenRow.userId },
      data: { passwordHash, passwordChangedAt: now },
    });
    await tx.user.update({
      where: { id: tokenRow.userId },
      data: { failedLoginAttempts: 0, lockedUntil: null, mustChangePassword: false },
    });
    const activeSessions = await tx.session.findMany({
      where: { userId: tokenRow.userId, revokedAt: null },
      select: { id: true },
    });
    if (activeSessions.length > 0) {
      const ids = activeSessions.map((s) => s.id);
      await tx.session.updateMany({
        where: { id: { in: ids }, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.sessionEvent.createMany({
        data: ids.map((sessionId) => ({
          sessionId,
          userId: tokenRow.userId,
          eventType: "PASSWORD_RESET",
        })),
      });
    }
    return true;
  });

  if (!consumed) return { ok: false, code: "INVALID_OR_EXPIRED_TOKEN" };

  await recordSecurityEvent({
    userId: tokenRow.userId,
    eventType: "PASSWORD_RESET",
    severity: "INFO",
  });
  await recordAudit({
    actorUserId: tokenRow.userId,
    action: "user.password.reset",
    module: "user",
    entityType: "User",
    entityId: tokenRow.userId,
  });
  return { ok: true };
}

export async function startMfaSetup(input: {
  userId: number;
  currentPassword?: string | null;
}): Promise<
  | { ok: true; secret: string; otpauthUri: string }
  | { ok: false; code: string; message?: string }
> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    include: { credential: true, mfa: true },
  });
  if (!user || !user.isActive) return { ok: false, code: "FORBIDDEN" };
  if (user.mfa?.enabledAt) {
    return { ok: false, code: "MFA_ALREADY_ENABLED" };
  }
  if (input.currentPassword !== undefined && input.currentPassword !== null) {
    if (
      !user.credential ||
      !(await verifyPassword(user.credential.passwordHash, input.currentPassword))
    ) {
      return { ok: false, code: "INVALID_CURRENT_PASSWORD" };
    }
  } else {
    return { ok: false, code: "REAUTH_REQUIRED" };
  }

  const secret = generateTotpSecret();
  const encryptedSecret = encryptMfaSecret(secret);
  await prisma.userMfa.upsert({
    where: { userId: user.id },
    update: { encryptedSecret, enabledAt: null, lastUsedStep: null },
    create: { userId: user.id, encryptedSecret },
  });
  await recordSecurityEvent({
    userId: user.id,
    eventType: "MFA_SETUP_STARTED",
    severity: "INFO",
  });
  return {
    ok: true,
    secret,
    otpauthUri: buildOtpAuthUri(secret, user.email, authConfig.mfaIssuer),
  };
}

/** Start MFA enrollment for a just-password-verified pending privileged session. */
export async function startMfaSetupForPendingSession(input: {
  userId: number;
}): Promise<
  | { ok: true; secret: string; otpauthUri: string }
  | { ok: false; code: string; message?: string }
> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    include: { mfa: true },
  });
  if (!user || !user.isActive) return { ok: false, code: "FORBIDDEN" };
  if (user.mfa?.enabledAt) return { ok: false, code: "MFA_ALREADY_ENABLED" };
  const secret = generateTotpSecret();
  const encryptedSecret = encryptMfaSecret(secret);
  await prisma.userMfa.upsert({
    where: { userId: user.id },
    update: { encryptedSecret, enabledAt: null, lastUsedStep: null },
    create: { userId: user.id, encryptedSecret },
  });
  await recordSecurityEvent({
    userId: user.id,
    eventType: "MFA_SETUP_STARTED",
    severity: "INFO",
  });
  return {
    ok: true,
    secret,
    otpauthUri: buildOtpAuthUri(secret, user.email, authConfig.mfaIssuer),
  };
}

export async function verifyMfaCode(input: {
  token: string;
  code: string;
  now?: Date;
}): Promise<
  | { ok: true; recoveryCodes?: string[]; mfaEnabledNow: boolean }
  | { ok: false; code: string }
> {
  const now = input.now ?? new Date();
  const session = await findSessionByToken(input.token);
  if (!session || !isSessionActive(session, now)) {
    return { ok: false, code: "INVALID_SESSION" };
  }
  const user = session.user;
  if (!user.isActive || user.isLocked) return { ok: false, code: "FORBIDDEN" };
  if (!user.mfa) return { ok: false, code: "MFA_SETUP_REQUIRED" };

  // Limit TOTP/recovery guessing against a session/account.
  const attempt = checkRateLimit(
    `mfa:user:${user.id}`,
    authConfig.maxFailedLogins * 2,
    authConfig.rateLimitWindowMinutes * 60_000,
    now.getTime(),
  );
  if (!attempt.allowed) {
    await recordSecurityEvent({
      userId: user.id,
      eventType: "MFA_RATE_LIMITED",
      severity: "WARNING",
    });
    return { ok: false, code: "RATE_LIMITED" };
  }

  const code = input.code.trim();
  let verified = false;
  let recoveryCodes: string[] | undefined;
  let mfaEnabledNow = false;

  if (/^\d{6}$/.test(code)) {
    let secret: string;
    try {
      secret = decryptMfaSecret(user.mfa.encryptedSecret);
    } catch {
      return { ok: false, code: "MFA_UNAVAILABLE" };
    }
    const result = verifyTotp(secret, code, {
      now: now.getTime(),
      lastUsedStep: user.mfa.lastUsedStep,
    });
    if (result.valid) {
      verified = true;
      const enabling = user.mfa.enabledAt === null;
      if (enabling) {
        recoveryCodes = generateRecoveryCodes(10);
        mfaEnabledNow = true;
      }
      await prisma.$transaction(async (tx) => {
        await tx.userMfa.update({
          where: { userId: user.id },
          data: {
            lastUsedStep: result.step,
            ...(enabling ? { enabledAt: now } : {}),
          },
        });
        if (enabling) {
          await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
          await tx.userRecoveryCode.createMany({
            data: recoveryCodes!.map((plain) => ({
              userId: user.id,
              codeHash: hashToken(normalizeRecoveryCode(plain)),
            })),
          });
        }
      });
    }
  } else if (user.mfa.enabledAt) {
    // Recovery code path (single-use, hashed at rest).
    const codeHash = hashToken(normalizeRecoveryCode(code));
    const match = await prisma.userRecoveryCode.findFirst({
      where: { userId: user.id, codeHash, usedAt: null },
      select: { id: true },
    });
    if (match) {
      const consumed = await prisma.userRecoveryCode.updateMany({
        where: { id: match.id, usedAt: null },
        data: { usedAt: now },
      });
      if (consumed.count === 1) verified = true;
    }
  }

  if (!verified) {
    await recordSecurityEvent({
      userId: user.id,
      eventType: "MFA_FAILED",
      severity: "WARNING",
    });
    return { ok: false, code: "INVALID_CODE" };
  }
  resetRateLimit(`mfa:user:${user.id}`);

  await recordSecurityEvent({
    userId: user.id,
    eventType: mfaEnabledNow
      ? "MFA_ENABLED"
      : /^\d{6}$/.test(code)
        ? "MFA_VERIFIED"
        : "MFA_RECOVERY_USED",
    severity: "INFO",
  });

  if (session.mfaVerifiedAt === null) {
    await upgradeSessionAfterMfa(session.id, session.rememberMe, now);
  }

  return { ok: true, recoveryCodes, mfaEnabledNow };
}

export async function disableMfa(input: {
  userId: number;
  sessionId: number;
  currentPassword: string;
  code: string;
}): Promise<SimpleResult> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    include: { credential: true, mfa: true, role: { select: { code: true } } },
  });
  if (!user?.credential || !user.mfa?.enabledAt) {
    return { ok: false, code: "MFA_NOT_ENABLED" };
  }
  if (isRoleCode(user.role.code) && MFA_REQUIRED_ROLES.includes(user.role.code)) {
    return { ok: false, code: "MFA_REQUIRED_FOR_ROLE" };
  }
  const passwordValid = await verifyPassword(
    user.credential.passwordHash,
    input.currentPassword,
  );
  if (!passwordValid) return { ok: false, code: "INVALID_CURRENT_PASSWORD" };

  let valid = false;
  try {
    const secret = decryptMfaSecret(user.mfa.encryptedSecret);
    valid = verifyTotp(secret, input.code, {
      now: Date.now(),
      lastUsedStep: user.mfa.lastUsedStep,
    }).valid;
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, code: "INVALID_CODE" };

  await prisma.$transaction(async (tx) => {
    await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.userMfa.delete({ where: { userId: user.id } });
  });
  await recordSecurityEvent({
    userId: user.id,
    eventType: "MFA_DISABLED",
    severity: "WARNING",
  });
  await recordAudit({
    actorUserId: user.id,
    action: "user.mfa.disable",
    module: "user",
    entityType: "User",
    entityId: user.id,
  });
  return { ok: true };
}

export async function getOwnSessions(userId: number, currentSessionId: number) {
  const sessions = await listActiveSessions(userId);
  return sessions.map((session) => ({
    id: session.id,
    createdAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    current: session.id === currentSessionId,
  }));
}

export async function revokeOwnSession(
  userId: number,
  sessionId: number,
): Promise<boolean> {
  const session = await prisma.session.findFirst({
    where: { id: sessionId, userId },
    select: { id: true },
  });
  if (!session) return false;
  await revokeSession(sessionId, "REVOKED_BY_USER");
  return true;
}

export async function adminRevokeUserSessions(
  ctx: AuthContext,
  targetUserId: number,
): Promise<number> {
  const count = await revokeAllUserSessions(targetUserId, {
    eventType: "REVOKED_BY_ADMIN",
  });
  await recordSecurityEvent({
    userId: targetUserId,
    eventType: "SESSIONS_REVOKED_BY_ADMIN",
    severity: "WARNING",
    metadata: { actorUserId: ctx.userId, count },
  });
  await recordAudit({
    actorUserId: ctx.userId,
    action: "user.sessions.revoke",
    module: "user",
    entityType: "User",
    entityId: targetUserId,
    newValues: { revokedSessions: count },
  });
  return count;
}

/** Re-export for callers that need a fresh context after MFA upgrade. */
export async function buildContextFromSessionToken(token: string) {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: sessionUserInclude,
  });
  if (!session || !isSessionActive(session) || !session.mfaVerifiedAt) return null;
  if (!isRoleCode(session.user.role.code)) return null;
  return buildAuthContext(session, session.user);
}
