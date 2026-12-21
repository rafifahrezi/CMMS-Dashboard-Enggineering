import { MFA_REQUIRED_ROLES } from "@/lib/authorization/permissions";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const authConfig = {
  cookieName: process.env.SESSION_COOKIE_NAME ?? "engineer_pu_session",
  sessionIdleMinutes: intEnv("SESSION_IDLE_TIMEOUT_MINUTES", 30),
  sessionAbsoluteHours: intEnv("SESSION_ABSOLUTE_HOURS", 8),
  rememberMeDays: intEnv("SESSION_REMEMBER_DAYS", 30),
  pendingMfaMinutes: intEnv("MFA_PENDING_MINUTES", 10),
  passwordMinLength: intEnv("PASSWORD_MIN_LENGTH", 12),
  passwordMaxLength: 128,
  maxFailedLogins: intEnv("MAX_FAILED_LOGINS", 5),
  lockoutMinutes: intEnv("LOCKOUT_MINUTES", 15),
  resetTokenMinutes: intEnv("PASSWORD_RESET_TOKEN_MINUTES", 30),
  rateLimitWindowMinutes: intEnv("LOGIN_RATE_LIMIT_WINDOW_MINUTES", 15),
  rateLimitMaxAttempts: intEnv("LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 20),
  mfaRequiredRoles: MFA_REQUIRED_ROLES,
  mfaIssuer: process.env.MFA_ISSUER ?? "Engineer.PU CMMS",
} as const;

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function minutesFromNow(minutes: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + minutes * 60_000);
}

export function daysFromNow(days: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + days * 24 * 60 * 60_000);
}

/** 32-byte AES-256 key from MFA_ENCRYPTION_KEY (base64 or 64-char hex). */
export function getMfaEncryptionKey(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error("MFA_ENCRYPTION_KEY is not set");
  }
  const key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("MFA_ENCRYPTION_KEY must decode to 32 bytes");
  }
  return key;
}

export function getClientMeta(request: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const ipAddress = forwarded
    ? forwarded.split(",")[0]!.trim()
    : request.headers.get("x-real-ip");
  return {
    ipAddress: ipAddress || null,
    userAgent: request.headers.get("user-agent") || null,
  };
}

/** Cookie attributes applied to the session cookie. */
export function buildSessionCookieOptions(
  maxAgeSeconds?: number,
): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge?: number;
} {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
    ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds } : {}),
  };
}
