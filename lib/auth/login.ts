import { prisma } from "@/lib/prisma";
import {
  authConfig,
  minutesFromNow,
} from "@/lib/auth/config";
import {
  getDummyPasswordHash,
  verifyPassword,
} from "@/lib/auth/password";
import { hashIdentifier } from "@/lib/auth/tokens";
import { createSession } from "@/lib/auth/session";
import {
  MFA_REQUIRED_ROLES,
  isRoleCode,
} from "@/lib/authorization/permissions";
import {
  checkRateLimit,
  resetRateLimit,
} from "@/lib/security/rate-limit";
import { recordSecurityEvent } from "@/lib/security/audit";

export type LoginInput = {
  identifier: string;
  password: string;
  rememberMe?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
}; 

export type LoginResult =
  | { status: "ok"; token: string }
  | { status: "mfa_required"; token: string; setupRequired: boolean }
  | { status: "invalid" }
  | { status: "rate_limited"; retryAfterSeconds: number };

export function isAccountEligible(
  user: {
    isActive: boolean;
    isLocked: boolean;
    lockedUntil: Date | null;
  },
  now: Date = new Date(),
): boolean {
  if (!user.isActive) return false;
  if (user.isLocked) return false;
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    return false;
  }
  return true;
}

/** Progressive lockout: after N failures, lock temporarily and reset counter. */
export function computeFailedLoginState(
  previousAttempts: number,
  now: Date = new Date(),
): {
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lockTriggered: boolean;
} {
  const attempts = previousAttempts + 1;
  if (attempts >= authConfig.maxFailedLogins) {
    return {
      failedLoginAttempts: 0,
      lockedUntil: minutesFromNow(authConfig.lockoutMinutes, now),
      lockTriggered: true,
    };
  }
  return { failedLoginAttempts: attempts, lockedUntil: null, lockTriggered: false };
}

function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase();
}

export async function login(input: LoginInput): Promise<LoginResult> {
  const now = new Date();
  const identifier = normalizeIdentifier(input.identifier);
  const identifierHash = hashIdentifier(identifier);
  const windowMs = authConfig.rateLimitWindowMinutes * 60_000;

  const identifierLimit = checkRateLimit(
    `login:id:${identifierHash}`,
    authConfig.rateLimitMaxAttempts,
    windowMs,
    now.getTime(),
  );
  const ipLimit = input.ipAddress
    ? checkRateLimit(
        `login:ip:${input.ipAddress}`,
        authConfig.rateLimitMaxAttempts,
        windowMs,
        now.getTime(),
      )
    : { allowed: true, remaining: 1, retryAfterSeconds: 0 };

  if (!identifierLimit.allowed || !ipLimit.allowed) {
    const retryAfterSeconds = Math.max(
      identifierLimit.retryAfterSeconds,
      ipLimit.retryAfterSeconds,
    );
    await prisma.loginAttempt.create({
      data: {
        identifierHash,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        success: false,
        failureReason: "RATE_LIMITED",
      },
    });
    await recordSecurityEvent({
      eventType: "LOGIN_RATE_LIMITED",
      severity: "WARNING",
      metadata: { identifierHash },
    });
    return { status: "rate_limited", retryAfterSeconds };
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ email: identifier }, { username: identifier }] },
    include: { credential: true, role: true, mfa: true },
  });

  const recordFailure = async (
    userId: number | null,
    reason: string,
  ): Promise<void> => {
    await prisma.loginAttempt.create({
      data: {
        userId,
        identifierHash,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        success: false,
        failureReason: reason,
      },
    });
  };

  if (!user || !user.credential) {
    // Constant-ish timing: verify against a dummy hash for unknown accounts.
    await verifyPassword(await getDummyPasswordHash(), input.password);
    await recordFailure(null, "INVALID_CREDENTIALS");
    await recordSecurityEvent({
      eventType: "LOGIN_FAILED",
      severity: "WARNING",
      metadata: { identifierHash, reason: "INVALID_CREDENTIALS" },
    });
    return { status: "invalid" };
  }

  const passwordValid = await verifyPassword(
    user.credential.passwordHash,
    input.password,
  );

  if (!passwordValid) {
    const next = computeFailedLoginState(user.failedLoginAttempts, now);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: next.failedLoginAttempts,
        ...(next.lockedUntil ? { lockedUntil: next.lockedUntil } : {}),
      },
    });
    await recordFailure(user.id, "INVALID_CREDENTIALS");
    if (next.lockTriggered) {
      await recordSecurityEvent({
        userId: user.id,
        eventType: "ACCOUNT_TEMPORARILY_LOCKED",
        severity: "WARNING",
        metadata: { lockedUntil: next.lockedUntil?.toISOString() ?? null },
      });
    }
    await recordSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_FAILED",
      severity: "WARNING",
      metadata: { reason: "INVALID_CREDENTIALS" },
    });
    return { status: "invalid" };
  }

  if (!isAccountEligible(user, now)) {
    const reason = !user.isActive
      ? "ACCOUNT_INACTIVE"
      : user.isLocked || (user.lockedUntil && user.lockedUntil > now)
        ? "ACCOUNT_LOCKED"
        : "ACCOUNT_UNAVAILABLE";
    await recordFailure(user.id, reason);
    await recordSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_BLOCKED",
      severity: "WARNING",
      metadata: { reason },
    });
    return { status: "invalid" };
  }

  if (!isRoleCode(user.role.code)) {
    await recordFailure(user.id, "INVALID_ROLE");
    return { status: "invalid" };
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
    },
  });
  await prisma.loginAttempt.create({
    data: {
      userId: user.id,
      identifierHash,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      success: true,
    },
  });
  await recordSecurityEvent({
    userId: user.id,
    eventType: "LOGIN_SUCCESS",
    severity: "INFO",
    metadata: { ipAddress: input.ipAddress ?? null },
  });
  resetRateLimit(`login:id:${identifierHash}`);

  const mfaEnabled = user.mfa?.enabledAt != null;
  const mfaRequired =
    MFA_REQUIRED_ROLES.includes(user.role.code) || mfaEnabled;

  if (mfaRequired) {
    const session = await createSession({
      userId: user.id,
      rememberMe: input.rememberMe === true,
      mfaVerified: false,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });
    return {
      status: "mfa_required",
      token: session.token,
      setupRequired: !mfaEnabled,
    };
  }

  const session = await createSession({
    userId: user.id,
    rememberMe: input.rememberMe === true,
    mfaVerified: true,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });
  return { status: "ok", token: session.token };
}
