import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy";
import { authConfig } from "../../lib/auth/config";

process.env.MFA_ENCRYPTION_KEY = process.env.MFA_ENCRYPTION_KEY ?? "ab".repeat(32);

import {
  hashPassword,
  isArgon2idHash,
  validatePasswordPolicy,
  verifyPassword,
  getDummyPasswordHash,
} from "../../lib/auth/password";
import {
  generateToken,
  hashIdentifier,
  hashToken,
} from "../../lib/auth/tokens";
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  currentTotpStep,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hotp,
  normalizeRecoveryCode,
  verifyTotp,
} from "../../lib/auth/mfa";
import {
  buildSessionCookieOptions,
  daysFromNow,
  minutesFromNow,
} from "../../lib/auth/config";
import {
  buildAuthContext,
  isSessionActive,
  sessionExpiryFor,
} from "../../lib/auth/session";
import {
  computeFailedLoginState,
  isAccountEligible,
} from "../../lib/auth/login";
import {
  checkRateLimit,
  clearRateLimitStore,
  resetRateLimit,
} from "../../lib/security/rate-limit";
import { isSameOriginRequest } from "../../lib/security/csrf";

test("AUTHN-T01/T20: Argon2id hashing and verification", async () => {
  const password = "KudaTerbang!2026";
  const hash = await hashPassword(password);
  assert.ok(isArgon2idHash(hash), "hash uses argon2id");
  assert.ok(hash.startsWith("$argon2id$"));
  assert.notEqual(hash, password);
  assert.ok(!hash.includes(password));
  assert.equal(await verifyPassword(hash, password), true);
  assert.equal(await verifyPassword(hash, "WrongPassword!2026"), false);
  const second = await hashPassword(password);
  assert.notEqual(hash, second, "salted hashes differ");

  const dummy = await getDummyPasswordHash();
  assert.equal(await verifyPassword(dummy, "anything-else"), false);
});

test("Password policy: min 12, max length, common/trivial rejected", () => {
  assert.equal(validatePasswordPolicy("short1!"), "Password minimal 12 karakter");
  assert.ok(validatePasswordPolicy("password1234"));
  assert.ok(validatePasswordPolicy("123456789012"));
  assert.ok(validatePasswordPolicy("aaaaaaaaaaaa"));
  assert.ok(validatePasswordPolicy("x".repeat(129)));
  assert.equal(validatePasswordPolicy("KudaTerbang!2026"), null);
});

test("Tokens are random, hashed at rest, identifiers normalized", () => {
  const a = generateToken(32);
  const b = generateToken(32);
  assert.notEqual(a, b);
  assert.ok(a.length >= 40);
  const hashed = hashToken(a);
  assert.match(hashed, /^[0-9a-f]{64}$/);
  assert.ok(!hashed.includes(a));
  assert.equal(hashToken(a), hashed);
  assert.equal(hashIdentifier(" User@Example.Test "), hashIdentifier("user@example.test"));
  assert.notEqual(hashIdentifier("a@example.test"), hashIdentifier("b@example.test"));
});

test("MFA: base32 + RFC 4226 HOTP vector", () => {
  const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
  assert.equal(base32Encode(Buffer.from("12345678901234567890")), rfcSecret);
  assert.equal(Buffer.from(base32Decode(rfcSecret)).toString(), "12345678901234567890");
  assert.equal(hotp(rfcSecret, 1, 6), "287082");
});

test("AUTHN-T09: TOTP valid window, wrong code, replay protection", () => {
  const secret = generateTotpSecret();
  const now = 1_800_000_000_000;
  const step = currentTotpStep(now);
  const code = hotp(secret, step);
  const ok = verifyTotp(secret, code, { now });
  assert.equal(ok.valid, true);
  if (ok.valid) assert.equal(ok.step, step);

  // +/- 1 step clock skew accepted.
  const previous = hotp(secret, step - 1);
  assert.equal(verifyTotp(secret, previous, { now }).valid, true);

  // Replay of the same or older step rejected.
  const replay = verifyTotp(secret, code, { now, lastUsedStep: step });
  assert.deepEqual(replay, { valid: false, reason: "REPLAY" });
  const older = verifyTotp(secret, previous, { now, lastUsedStep: step });
  assert.deepEqual(older, { valid: false, reason: "REPLAY" });

  // Wrong code / malformed code.
  assert.deepEqual(verifyTotp(secret, "000000", { now }), {
    valid: false,
    reason: "INVALID",
  });
  assert.deepEqual(verifyTotp(secret, "abc", { now }), {
    valid: false,
    reason: "INVALID",
  });
});

test("TOTP secret at rest is AES-256-GCM encrypted, never plaintext", () => {
  const secret = generateTotpSecret();
  const encrypted = encryptMfaSecret(secret);
  assert.ok(!encrypted.includes(secret));
  assert.ok(encrypted.startsWith("v1:"));
  assert.equal(decryptMfaSecret(encrypted), secret);
  const parts = encrypted.split(":");
  const tag = parts[2]!;
  const tamperedTag = (tag[0] === "A" ? "B" : "A") + tag.slice(1);
  const tampered = [parts[0], parts[1], tamperedTag, parts[3]].join(":");
  assert.throws(() => decryptMfaSecret(tampered));
  assert.equal(
    encryptMfaSecret(secret) === encryptMfaSecret(secret),
    false,
    "random IV per encryption",
  );
});

test("MFA recovery codes: format, normalization, uniqueness", () => {
  const codes = generateRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) {
    assert.match(code, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
    assert.equal(normalizeRecoveryCode(` ${code.toLowerCase()} `), code.replace(/-/g, ""));
  }
  const uri = buildOtpAuthUri("JBSWY3DPEHPK3PXP", "user@example.test", "Engineer.PU CMMS");
  assert.ok(uri.startsWith("otpauth://totp/"));
  assert.ok(uri.includes("secret=JBSWY3DPEHPK3PXP"));
});

test("AUTHN-T05/T14/T15: session expiry / idle / absolute / revocation", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const base = {
    id: 1,
    revokedAt: null as Date | null,
    expiresAt: minutesFromNow(30, now),
    idleExpiresAt: minutesFromNow(30, now),
    mfaVerifiedAt: now,
  };
  assert.equal(isSessionActive(base, now), true);
  assert.equal(isSessionActive({ ...base, revokedAt: now }, now), false);
  assert.equal(isSessionActive({ ...base, expiresAt: now }, now), false);
  assert.equal(isSessionActive({ ...base, expiresAt: minutesFromNow(-1, now) }, now), false);
  assert.equal(isSessionActive({ ...base, idleExpiresAt: now }, now), false);

  const normal = sessionExpiryFor(false, now);
  const remembered = sessionExpiryFor(true, now);
  assert.ok(remembered.expiresAt > normal.expiresAt, "remember-me lasts longer");
  assert.equal(normal.expiresAt.toISOString(), daysFromNow(8 / 24, now).toISOString());
  assert.ok(normal.idleExpiresAt <= normal.expiresAt);
  assert.ok(remembered.idleExpiresAt <= remembered.expiresAt);
  assert.equal(
    remembered.idleExpiresAt.toISOString(),
    minutesFromNow(30, now).toISOString(),
  );
});

test("Context is rebuilt from trusted DB rows, fresh permissions each time", () => {
  const session = { id: 7, mfaVerifiedAt: new Date(), rememberMe: false };
  const user = {
    id: 3,
    employeeCode: "EMP-3",
    name: "Supervisor A",
    email: "sup@example.test",
    username: "sup",
    role: {
      code: "SUPERVISOR",
      permissions: [{ permission: { code: "asset.view" } }],
    },
    buildings: [{ buildingId: 1 }],
    families: [{ equipmentFamily: "HVAC" }],
  };
  const ctx = buildAuthContext(session, user);
  assert.ok(ctx);
  assert.equal(ctx.role, "SUPERVISOR");
  assert.deepEqual(ctx.permissions, ["asset.view"]);
  assert.equal(ctx.globalBuildingScope, false);
  assert.deepEqual(ctx.buildingIds, [1]);
  assert.deepEqual(ctx.familyRestrictions, ["HVAC"]);
  assert.equal(ctx.mfaVerified, true);

  // Permission revoked in DB => next context has no permissions.
  const revoked = buildAuthContext(session, {
    ...user,
    role: { code: "SUPERVISOR", permissions: [] },
  });
  assert.deepEqual(revoked?.permissions, []);

  const admin = buildAuthContext(session, {
    ...user,
    role: { code: "ADMIN", permissions: [] },
  });
  assert.equal(admin?.globalBuildingScope, true);

  assert.equal(
    buildAuthContext(session, { ...user, role: { code: "HACKER", permissions: [] } }),
    null,
  );
});

test("AUTHN-T03/T04: account eligibility and progressive lockout", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const active = { isActive: true, isLocked: false, lockedUntil: null as Date | null };
  assert.equal(isAccountEligible(active, now), true);
  assert.equal(isAccountEligible({ ...active, isActive: false }, now), false);
  assert.equal(isAccountEligible({ ...active, isLocked: true }, now), false);
  assert.equal(
    isAccountEligible({ ...active, lockedUntil: minutesFromNow(5, now) }, now),
    false,
  );
  assert.equal(
    isAccountEligible({ ...active, lockedUntil: minutesFromNow(-5, now) }, now),
    true,
  );

  const first = computeFailedLoginState(0, now);
  assert.deepEqual(first, { failedLoginAttempts: 1, lockedUntil: null, lockTriggered: false });
  const fourth = computeFailedLoginState(3, now);
  assert.equal(fourth.failedLoginAttempts, 4);
  assert.equal(fourth.lockTriggered, false);
  const fifth = computeFailedLoginState(4, now);
  assert.equal(fifth.failedLoginAttempts, 0);
  assert.equal(fifth.lockTriggered, true);
  assert.equal(fifth.lockedUntil?.toISOString(), minutesFromNow(15, now).toISOString());
});

test("AUTHN-T07: rate limiter blocks after threshold and recovers after window", () => {
  clearRateLimitStore();
  const now = 1_800_000_000_000;
  const key = "login:id:test";
  assert.equal(checkRateLimit(key, 2, 60_000, now).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60_000, now + 1).allowed, true);
  const blocked = checkRateLimit(key, 2, 60_000, now + 2);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  assert.equal(checkRateLimit(key, 2, 60_000, now + 60_001).allowed, true);
  resetRateLimit(key);
  assert.equal(checkRateLimit(key, 2, 60_000, now).allowed, true);
  clearRateLimitStore();
});

test("AUTHN-T13: session cookie options HttpOnly/SameSite/Secure/maxAge", () => {
  const sessionCookie = buildSessionCookieOptions();
  assert.equal(sessionCookie.httpOnly, true);
  assert.equal(sessionCookie.sameSite, "lax");
  assert.equal(sessionCookie.secure, false);
  assert.equal(sessionCookie.maxAge, undefined);

  const remembered = buildSessionCookieOptions(30 * 24 * 60 * 60);
  assert.equal(remembered.httpOnly, true);
  assert.equal(remembered.maxAge, 2_592_000);

  const env = process.env as Record<string, string | undefined>;
  const previous = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    assert.equal(buildSessionCookieOptions().secure, true);
  } finally {
    if (previous === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = previous;
  }
});

test("CSRF: same-origin accepted, cross-origin rejected", () => {
  const same = new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { origin: "http://localhost:3000" },
  });
  assert.equal(isSameOriginRequest(same), true);

  const cross = new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { origin: "http://evil.example" },
  });
  assert.equal(isSameOriginRequest(cross), false);

  const noOrigin = new Request("http://localhost:3000/api/auth/login", { method: "POST" });
  assert.equal(isSameOriginRequest(noOrigin), true);

  const malformed = new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { origin: "not-a-url" },
  });
  assert.equal(isSameOriginRequest(malformed), false);
});

test("AUTHZ-T23: proxy redirects missing-cookie page requests to /login", () => {
  const noCookie = proxy(new NextRequest("http://localhost:3000/"));
  assert.equal(noCookie.status, 307);
  assert.equal(noCookie.headers.get("location"), "http://localhost:3000/login");

  const loginNoCookie = proxy(new NextRequest("http://localhost:3000/login"));
  assert.equal(loginNoCookie.status, 200);

  const resetNoCookie = proxy(new NextRequest("http://localhost:3000/reset-password"));
  assert.equal(resetNoCookie.status, 200);

  const withCookieLogin = new NextRequest("http://localhost:3000/login", {
    headers: { cookie: `${authConfig.cookieName}=fake-token` },
  });
  const redirected = proxy(withCookieLogin);
  assert.equal(redirected.status, 307);
  assert.equal(redirected.headers.get("location"), "http://localhost:3000/");

  const withCookieHome = new NextRequest("http://localhost:3000/", {
    headers: { cookie: `${authConfig.cookieName}=fake-token` },
  });
  assert.equal(proxy(withCookieHome).status, 200);
});
