import "dotenv/config";
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../lib/prisma";
import { hashPassword, validatePasswordPolicy } from "../../lib/auth/password";
import {
  adminRevokeUserSessions,
  changePassword,
  disableMfa,
  requestPasswordReset,
  resetPassword,
  startMfaSetupForPendingSession,
  verifyMfaCode,
} from "../../lib/auth/account";
import {
  currentTotpStep,
  decryptMfaSecret,
  hotp,
} from "../../lib/auth/mfa";
import { hashIdentifier, hashToken } from "../../lib/auth/tokens";
import {
  createSession,
  listActiveSessions,
  resolveAuthContextFromToken,
  revokeSessionByToken,
  sessionUserInclude,
} from "../../lib/auth/session";
import { login } from "../../lib/auth/login";
import {
  assetScopeWhere,
  hasPermission,
} from "../../lib/authorization/access-control";
import { clearRateLimitStore } from "../../lib/security/rate-limit";
import {
  assignUserRole,
  assignUserScope,
  createUser,
  getUser,
  listAuditLogs,
  listUserAudit,
  listUsers,
  removeUserBuilding,
  resetUserPassword,
  revokeUserSessions,
  setUserActive,
  setUserLocked,
  updateUserAccess,
  updateUserProfile,
} from "../../services/user.service";
import { buildAuthContext } from "../../lib/auth/session";
import type { AuthContext } from "../../lib/types/auth";
import { isRoleCode, type RoleCode } from "../../lib/authorization/permissions";

// ---------------------------------------------------------------------------
// Fixtures (isolated: unique prefix per run, cleaned up in `after`)
// ---------------------------------------------------------------------------

const PASSWORD = "KudaTerbang!2026";
const NEW_PASSWORD = "ElangMelesat!2027";
const tag = `t${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
const startedAt = new Date();

const userIds: number[] = [];
const trackedHashes = new Set<string>();
const assetIds: number[] = [];
let roleIdByCode: Record<string, number> = {};
let buildingIds: number[] = [];
const floorByBuilding = new Map<number, number>();
let equipmentTypeId = 0;
let categoryId = 0;
let divisionId = 0;
let equipmentFamily = "";

function track(identifier: string) {
  const normalized = identifier.trim().toLowerCase();
  trackedHashes.add(hashIdentifier(normalized));
}

async function makeUser(
  suffix: string,
  roleCode: RoleCode,
  options: {
    password?: string;
    buildingIds?: number[];
    families?: string[];
    isActive?: boolean;
    isLocked?: boolean;
  } = {},
) {
  const email = `${tag}.${suffix}@example.test`;
  const username = `${tag}.${suffix}`;
  track(email);
  track(username);
  const passwordHash = await hashPassword(options.password ?? PASSWORD);
  const user = await prisma.user.create({
    data: {
      employeeCode: `E2E-${tag}-${suffix}`.toUpperCase(),
      name: `Fixture ${suffix}`,
      email,
      username,
      roleId: roleIdByCode[roleCode]!,
      isActive: options.isActive ?? true,
      isLocked: options.isLocked ?? false,
      credential: { create: { passwordHash } },
      ...(options.buildingIds?.length
        ? {
            buildings: {
              create: options.buildingIds.map((buildingId) => ({ buildingId })),
            },
          }
        : {}),
      ...(options.families?.length
        ? {
            families: {
              create: options.families.map((equipmentFamily) => ({
                equipmentFamily,
              })),
            },
          }
        : {}),
    },
  });
  userIds.push(user.id);
  return { ...user, email, username, password: options.password ?? PASSWORD };
}

async function buildCtxForUser(userId: number): Promise<AuthContext> {
  const session = await prisma.session.findFirst({
    where: { userId },
    orderBy: { id: "desc" },
  });
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: sessionUserInclude.user.include,
  });
  const ctx = buildAuthContext(
    {
      id: session?.id ?? 0,
      mfaVerifiedAt: session?.mfaVerifiedAt ?? new Date(),
      rememberMe: session?.rememberMe ?? false,
    },
    user,
  );
  assert.ok(ctx, "fixture context must be valid");
  return ctx;
}

function adminCtxFor(userId: number): AuthContext {
  return {
    sessionId: 0,
    userId,
    employeeCode: "ADMIN-FIXTURE",
    name: "Admin Fixture",
    email: "admin-fixture@example.test",
    username: "admin-fixture",
    role: "ADMIN",
    permissions: [
      "user.view",
      "user.create",
      "user.update",
      "user.role.assign",
      "user.scope.assign",
      "user.disable",
      "user.session.revoke",
      "audit.view",
    ],
    globalBuildingScope: true,
    buildingIds: [],
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

before(async () => {
  const roles = await prisma.role.findMany({ select: { id: true, code: true } });
  roleIdByCode = Object.fromEntries(roles.map((r) => [r.code, r.id]));
  for (const code of ["ADMIN", "CHIEF", "BUILDING_MANAGER", "SUPERVISOR", "TECHNICIAN"]) {
    assert.ok(roleIdByCode[code], `missing seeded role ${code}; run migrate + seed first`);
  }
  const policies = await prisma.approvalPolicy.count();
  assert.ok(policies >= 4, "approval policies seeded");

  const buildings = await prisma.building.findMany({
    orderBy: { id: "asc" },
    take: 2,
    select: { id: true },
  });
  buildingIds = buildings.map((b) => b.id);
  assert.ok(buildingIds.length >= 2, "at least 2 seeded buildings");
  for (const buildingId of buildingIds) {
    const floor = await prisma.floor.findFirst({
      where: { buildingId },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    if (floor) floorByBuilding.set(buildingId, floor.id);
  }
  const equipmentType = await prisma.equipmentType.findFirstOrThrow({
    select: { id: true, equipmentFamily: true },
  });
  equipmentTypeId = equipmentType.id;
  equipmentFamily = equipmentType.equipmentFamily ?? "HVAC";
  categoryId = (await prisma.assetCategory.findFirstOrThrow({ select: { id: true } })).id;
  divisionId = (await prisma.division.findFirstOrThrow({ select: { id: true } })).id;
});

beforeEach(() => {
  clearRateLimitStore();
});

after(async () => {
  if (userIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { actorUserId: { in: userIds } },
          { entityType: "User", entityId: { in: userIds.map(String) } },
          ...(assetIds.length
            ? [{ entityType: "Asset", entityId: { in: assetIds.map(String) } }]
            : []),
        ],
      },
    });
    await prisma.securityEvent.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          {
            userId: null,
            createdAt: { gte: startedAt },
            eventType: { in: ["LOGIN_FAILED", "LOGIN_RATE_LIMITED"] },
          },
        ],
      },
    });
    await prisma.loginAttempt.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          ...(trackedHashes.size
            ? [{ identifierHash: { in: [...trackedHashes] } }]
            : []),
        ],
      },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  if (assetIds.length > 0) {
    await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  }
  await prisma.$disconnect();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test("AUTHN-T01/T20: login creates hashed session; secrets never plaintext in DB", async () => {
  const tech = await makeUser("tech-ok", "TECHNICIAN", { buildingIds: [buildingIds[0]!] });
  const result = await login({
    identifier: tech.email,
    password: PASSWORD,
    ipAddress: "198.51.100.1",
  });
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.ok(result.token.length > 20);

  const session = await prisma.session.findUniqueOrThrow({
    where: { tokenHash: hashToken(result.token) },
  });
  assert.equal(session.userId, tech.id);
  assert.notEqual(session.tokenHash, result.token);
  assert.ok(!session.tokenHash.includes(result.token));
  assert.ok(session.mfaVerifiedAt);
  assert.ok(session.revokedAt === null);

  const credential = await prisma.userCredential.findUniqueOrThrow({
    where: { userId: tech.id },
  });
  assert.ok(credential.passwordHash.startsWith("$argon2id$"));
  assert.ok(!credential.passwordHash.includes(PASSWORD));

  const ctx = await resolveAuthContextFromToken(result.token);
  assert.ok(ctx);
  assert.equal(ctx.role, "TECHNICIAN");
  assert.equal(ctx.mfaVerified, true);
  assert.equal(hasPermission(ctx, "asset.view"), true);
  assert.equal(hasPermission(ctx, "user.create"), false);
  assert.equal(hasPermission(ctx, "asset.export"), false);

  const attempt = await prisma.loginAttempt.findFirst({
    where: { userId: tech.id, success: true },
  });
  assert.ok(attempt);
  assert.ok(!JSON.stringify(attempt).includes(PASSWORD));
});

test("AUTHN-T02/T03/T04/T17: wrong/inactive/locked/unknown all get generic invalid result", async () => {
  const tech = await makeUser("tech-cred", "TECHNICIAN", { buildingIds: [buildingIds[0]!] });
  const wrong = await login({
    identifier: tech.email,
    password: "WrongPassword!999",
    ipAddress: "198.51.100.2",
  });
  assert.equal(wrong.status, "invalid");

  const afterFailure = await prisma.user.findUniqueOrThrow({ where: { id: tech.id } });
  assert.equal(afterFailure.failedLoginAttempts, 1);
  assert.equal(
    await prisma.session.count({ where: { userId: tech.id } }),
    0,
    "failed login must not create a session",
  );
  const failure = await prisma.loginAttempt.findFirst({
    where: { userId: tech.id, success: false },
    orderBy: { id: "desc" },
  });
  assert.equal(failure?.failureReason, "INVALID_CREDENTIALS");

  const inactive = await makeUser("inactive", "TECHNICIAN", {
    buildingIds: [buildingIds[0]!],
    isActive: false,
  });
  const inactiveResult = await login({
    identifier: inactive.email,
    password: PASSWORD,
    ipAddress: "198.51.100.2",
  });
  assert.equal(inactiveResult.status, "invalid");
  assert.equal(await prisma.session.count({ where: { userId: inactive.id } }), 0);
  const inactiveAttempt = await prisma.loginAttempt.findFirst({
    where: { userId: inactive.id },
    orderBy: { id: "desc" },
  });
  assert.equal(inactiveAttempt?.failureReason, "ACCOUNT_INACTIVE");

  const locked = await makeUser("locked", "TECHNICIAN", {
    buildingIds: [buildingIds[0]!],
    isLocked: true,
  });
  const lockedResult = await login({
    identifier: locked.email,
    password: PASSWORD,
    ipAddress: "198.51.100.2",
  });
  assert.equal(lockedResult.status, "invalid");
  assert.equal(await prisma.session.count({ where: { userId: locked.id } }), 0);
  assert.ok(
    await prisma.securityEvent.findFirst({
      where: { userId: locked.id, eventType: "LOGIN_BLOCKED" },
    }),
  );

  const unknown = `${tag}.ghost@example.test`;
  track(unknown);
  const unknownResult = await login({
    identifier: unknown,
    password: "WhateverPassword!1",
    ipAddress: "198.51.100.2",
  });
  assert.equal(unknownResult.status, "invalid");
  assert.deepEqual(Object.keys(unknownResult).sort(), Object.keys(wrong).sort());
  const ghostAttempt = await prisma.loginAttempt.findFirst({
    where: { identifierHash: hashIdentifier(unknown), userId: null },
  });
  assert.equal(ghostAttempt?.failureReason, "INVALID_CREDENTIALS");
});

test("AUTHN-T07: progressive lockout after repeated failures", async () => {
  const tech = await makeUser("bruteforce", "TECHNICIAN", { buildingIds: [buildingIds[0]!] });
  for (let i = 0; i < 5; i += 1) {
    const result = await login({
      identifier: tech.email,
      password: "WrongPassword!999",
      ipAddress: "198.51.100.3",
    });
    assert.equal(result.status, "invalid");
  }
  const locked = await prisma.user.findUniqueOrThrow({ where: { id: tech.id } });
  assert.ok(locked.lockedUntil && locked.lockedUntil > new Date(), "temporary lock set");
  assert.equal(locked.failedLoginAttempts, 0, "counter resets when lock triggers");
  assert.ok(
    await prisma.securityEvent.findFirst({
      where: { userId: tech.id, eventType: "ACCOUNT_TEMPORARILY_LOCKED" },
    }),
  );
  assert.equal(
    await prisma.session.count({ where: { userId: tech.id } }),
    0,
  );

  // Correct password is still rejected while locked.
  const blocked = await login({
    identifier: tech.email,
    password: PASSWORD,
    ipAddress: "198.51.100.3",
  });
  assert.equal(blocked.status, "invalid");

  // After lock expiry, login succeeds.
  await prisma.user.update({
    where: { id: tech.id },
    data: { lockedUntil: new Date(Date.now() - 1000) },
  });
  const unlocked = await login({
    identifier: tech.email,
    password: PASSWORD,
    ipAddress: "198.51.100.3",
  });
  assert.equal(unlocked.status, "ok");
});

test("AUTHN-T09/T16: privileged login requires MFA; wrong code rejected; recovery code single-use", async () => {
  const admin = await makeUser("admin-mfa", "ADMIN");

  const first = await login({
    identifier: admin.email,
    password: PASSWORD,
    ipAddress: "198.51.100.4",
  });
  assert.equal(first.status, "mfa_required");
  if (first.status !== "mfa_required") return;
  assert.equal(first.setupRequired, true);

  // Pending MFA session cannot authorize protected requests.
  assert.equal(await resolveAuthContextFromToken(first.token), null);

  const setup = await startMfaSetupForPendingSession({ userId: admin.id });
  assert.equal(setup.ok, true);
  if (!setup.ok) return;
  const step = currentTotpStep();
  const validCode = hotp(setup.secret, step);
  const wrongCode = validCode === "000000" ? "111111" : "000000";

  const wrong = await verifyMfaCode({ token: first.token, code: wrongCode });
  assert.deepEqual(wrong, { ok: false, code: "INVALID_CODE" });
  assert.equal(await resolveAuthContextFromToken(first.token), null);

  const verified = await verifyMfaCode({ token: first.token, code: validCode });
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  assert.equal(verified.mfaEnabledNow, true);
  assert.equal(verified.recoveryCodes?.length, 10);

  const ctx = await resolveAuthContextFromToken(first.token);
  assert.ok(ctx);
  assert.equal(ctx.role, "ADMIN");
  assert.equal(ctx.mfaVerified, true);
  assert.equal(ctx.globalBuildingScope, true);

  // MFA secret encrypted at rest; recovery codes stored only as hashes.
  const mfa = await prisma.userMfa.findUniqueOrThrow({ where: { userId: admin.id } });
  assert.ok(!mfa.encryptedSecret.includes(setup.secret));
  assert.equal(decryptMfaSecret(mfa.encryptedSecret), setup.secret);
  assert.equal(mfa.lastUsedStep, step);
  const storedCodes = await prisma.userRecoveryCode.findMany({
    where: { userId: admin.id },
  });
  assert.equal(storedCodes.length, 10);
  const rawCodes = verified.recoveryCodes!;
  for (const raw of rawCodes) {
    assert.ok(!storedCodes.some((c) => c.codeHash.includes(raw)));
  }

  // Second login: MFA already enabled, setup not required. Replay of TOTP
  // step is rejected; recovery code works once.
  const second = await login({
    identifier: admin.email,
    password: PASSWORD,
    ipAddress: "198.51.100.4",
  });
  assert.equal(second.status, "mfa_required");
  if (second.status !== "mfa_required") return;
  assert.equal(second.setupRequired, false);

  const replay = await verifyMfaCode({ token: second.token, code: validCode });
  assert.deepEqual(replay, { ok: false, code: "INVALID_CODE" });

  const recovery = await verifyMfaCode({ token: second.token, code: rawCodes[0]! });
  assert.equal(recovery.ok, true);
  if (recovery.ok) {
    assert.equal(recovery.mfaEnabledNow, false);
    assert.equal(recovery.recoveryCodes, undefined);
  }
  assert.ok(await resolveAuthContextFromToken(second.token));

  const third = await login({
    identifier: admin.email,
    password: PASSWORD,
    ipAddress: "198.51.100.4",
  });
  assert.equal(third.status, "mfa_required");
  if (third.status !== "mfa_required") return;
  const reused = await verifyMfaCode({ token: third.token, code: rawCodes[0]! });
  assert.deepEqual(reused, { ok: false, code: "INVALID_CODE" });

  // Privileged roles cannot disable MFA.
  const disabled = await disableMfa({
    userId: admin.id,
    sessionId: ctx.sessionId,
    currentPassword: PASSWORD,
    code: hotp(setup.secret, currentTotpStep()),
  });
  assert.deepEqual(disabled, { ok: false, code: "MFA_REQUIRED_FOR_ROLE" });
});

test("AUTHN-T18: logging out one session leaves the other valid; admin can revoke all", async () => {
  const tech = await makeUser("sessions", "TECHNICIAN", { buildingIds: [buildingIds[0]!] });
  const one = await login({ identifier: tech.email, password: PASSWORD, ipAddress: "198.51.100.5" });
  const two = await login({ identifier: tech.email, password: PASSWORD, ipAddress: "198.51.100.5" });
  assert.equal(one.status, "ok");
  assert.equal(two.status, "ok");
  if (one.status !== "ok" || two.status !== "ok") return;

  assert.ok(await resolveAuthContextFromToken(one.token));
  assert.ok(await resolveAuthContextFromToken(two.token));
  assert.ok((await listActiveSessions(tech.id)).length >= 2);

  const sessionOne = await prisma.session.findUniqueOrThrow({
    where: { tokenHash: hashToken(one.token) },
  });
  await revokeSessionByToken(one.token, "LOGOUT");
  assert.equal(await resolveAuthContextFromToken(one.token), null);
  assert.ok(await resolveAuthContextFromToken(two.token), "other session still valid");
  const revoked = await prisma.session.findUniqueOrThrow({
    where: { id: sessionOne.id },
  });
  assert.ok(revoked.revokedAt);

  // Admin revokes all sessions of the user.
  const adminUser = await makeUser("admin-revoke", "ADMIN");
  const adminCtx = adminCtxFor(adminUser.id);
  const count = await adminRevokeUserSessions(adminCtx, tech.id);
  assert.ok(count >= 1);
  assert.equal(await resolveAuthContextFromToken(two.token), null);
  assert.ok(
    await prisma.auditLog.findFirst({
      where: { actorUserId: adminUser.id, action: "user.sessions.revoke" },
    }),
  );
  assert.ok(
    await prisma.securityEvent.findFirst({
      where: { userId: tech.id, eventType: "SESSIONS_REVOKED_BY_ADMIN" },
    }),
  );
});

test("AUTHN-T05/T06/T14/T15: expired, idle-timed-out, revoked, and pending sessions are rejected", async () => {
  const tech = await makeUser("expiry", "TECHNICIAN", { buildingIds: [buildingIds[0]!] });

  const expired = await login({ identifier: tech.email, password: PASSWORD, ipAddress: "198.51.100.6" });
  assert.equal(expired.status, "ok");
  if (expired.status !== "ok") return;
  await prisma.session.update({
    where: { tokenHash: hashToken(expired.token) },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(await resolveAuthContextFromToken(expired.token), null);

  const idle = await login({ identifier: tech.email, password: PASSWORD, ipAddress: "198.51.100.6" });
  assert.equal(idle.status, "ok");
  if (idle.status !== "ok") return;
  await prisma.session.update({
    where: { tokenHash: hashToken(idle.token) },
    data: { idleExpiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(await resolveAuthContextFromToken(idle.token), null);

  const revoked = await login({ identifier: tech.email, password: PASSWORD, ipAddress: "198.51.100.6" });
  assert.equal(revoked.status, "ok");
  if (revoked.status !== "ok") return;
  await prisma.session.update({
    where: { tokenHash: hashToken(revoked.token) },
    data: { revokedAt: new Date() },
  });
  assert.equal(await resolveAuthContextFromToken(revoked.token), null);

  // Pending MFA session (mfaVerifiedAt null) is rejected.
  const pending = await createSession({
    userId: tech.id,
    rememberMe: false,
    mfaVerified: false,
  });
  assert.equal(await resolveAuthContextFromToken(pending.token), null);

  // Remember-me yields a persistent 30-day cap while idle timeout still applies.
  const remembered = await login({
    identifier: tech.email,
    password: PASSWORD,
    rememberMe: true,
    ipAddress: "198.51.100.6",
  });
  assert.equal(remembered.status, "ok");
  if (remembered.status !== "ok") return;
  const rememberedSession = await prisma.session.findUniqueOrThrow({
    where: { tokenHash: hashToken(remembered.token) },
  });
  assert.equal(rememberedSession.rememberMe, true);
  assert.ok(
    rememberedSession.expiresAt.getTime() > Date.now() + 29 * 24 * 60 * 60 * 1000,
  );
  assert.ok(
    rememberedSession.idleExpiresAt.getTime() < Date.now() + 60 * 60 * 1000,
    "idle expiry stays short even with remember-me",
  );
});

test("AUTHN-T08/T11/T12: reset token single-use & expiry; change password revokes other sessions", async () => {
  const tech = await makeUser("reset", "TECHNICIAN", { buildingIds: [buildingIds[0]!] });

  const resetRequest = await requestPasswordReset(tech.email);
  assert.ok(resetRequest.token);
  const token = resetRequest.token!;
  const stored = await prisma.passwordResetToken.findFirstOrThrow({
    where: { userId: tech.id, usedAt: null },
  });
  assert.equal(stored.tokenHash, hashToken(token));
  assert.notEqual(stored.tokenHash, token);

  const reset = await resetPassword({ token, newPassword: NEW_PASSWORD });
  assert.deepEqual(reset, { ok: true });
  const reused = await resetPassword({ token, newPassword: "AnotherPassword!1" });
  assert.deepEqual(reused, { ok: false, code: "INVALID_OR_EXPIRED_TOKEN" });

  clearRateLimitStore();
  const oldPassword = await login({ identifier: tech.email, password: PASSWORD, ipAddress: "198.51.100.7" });
  assert.equal(oldPassword.status, "invalid");
  const newPassword = await login({ identifier: tech.email, password: NEW_PASSWORD, ipAddress: "198.51.100.7" });
  assert.equal(newPassword.status, "ok");

  // Expired token is rejected.
  const second = await makeUser("reset-expired", "TECHNICIAN", {
    buildingIds: [buildingIds[0]!],
  });
  const expiring = await requestPasswordReset(second.email);
  assert.ok(expiring.token);
  await prisma.passwordResetToken.updateMany({
    where: { userId: second.id, usedAt: null },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const expiredResult = await resetPassword({
    token: expiring.token!,
    newPassword: NEW_PASSWORD,
  });
  assert.deepEqual(expiredResult, { ok: false, code: "INVALID_OR_EXPIRED_TOKEN" });

  // Weak password rejected by policy.
  const weakRequest = await requestPasswordReset(second.email);
  const weak = await resetPassword({
    token: weakRequest.token!,
    newPassword: "password1234",
  });
  assert.equal(weak.ok, false);
  assert.ok(validatePasswordPolicy("password1234"));

  // Change password revokes other sessions, keeps current one.
  const third = await makeUser("change-pw", "TECHNICIAN", {
    buildingIds: [buildingIds[0]!],
  });
  clearRateLimitStore();
  const current = await login({ identifier: third.email, password: PASSWORD, ipAddress: "198.51.100.8" });
  const other = await login({ identifier: third.email, password: PASSWORD, ipAddress: "198.51.100.8" });
  assert.equal(current.status, "ok");
  assert.equal(other.status, "ok");
  if (current.status !== "ok" || other.status !== "ok") return;
  const currentSession = await prisma.session.findUniqueOrThrow({
    where: { tokenHash: hashToken(current.token) },
  });
  const changed = await changePassword({
    userId: third.id,
    sessionId: currentSession.id,
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
  });
  assert.deepEqual(changed, { ok: true });
  assert.ok(await resolveAuthContextFromToken(current.token));
  assert.equal(await resolveAuthContextFromToken(other.token), null);
  clearRateLimitStore();
  assert.equal(
    (await login({ identifier: third.email, password: PASSWORD, ipAddress: "198.51.100.8" })).status,
    "invalid",
  );
  assert.equal(
    (await login({ identifier: third.email, password: NEW_PASSWORD, ipAddress: "198.51.100.8" })).status,
    "ok",
  );
});

test("AUTHZ-T07/T09/T11: user administration guards, scope validation, audit logs", async () => {
  const admin = await makeUser("admin-svc", "ADMIN");
  const adminCtx = adminCtxFor(admin.id);
  const b1 = buildingIds[0]!;
  const b2 = buildingIds[1]!;

  const created = await createUser(adminCtx, {
    employeeCode: `E2E-${tag}-CREATED`,
    name: "Created Supervisor",
    email: `${tag}.created@example.test`,
    username: `${tag}.created`,
    roleCode: "SUPERVISOR",
    password: PASSWORD,
    buildingIds: [b1],
    familyRestrictions: [equipmentFamily],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  userIds.push(created.user.id);
  track(`${tag}.created@example.test`);
  track(`${tag}.created`);

  const createdRow = await prisma.user.findUniqueOrThrow({
    where: { id: created.user.id },
    include: {
      credential: true,
      role: true,
      buildings: true,
      families: true,
    },
  });
  assert.equal(createdRow.role.code, "SUPERVISOR");
  assert.deepEqual(createdRow.buildings.map((b) => b.buildingId), [b1]);
  assert.deepEqual(createdRow.families.map((f) => f.equipmentFamily), [equipmentFamily]);
  assert.ok(createdRow.credential?.passwordHash.startsWith("$argon2id$"));
  assert.ok(
    await prisma.auditLog.findFirst({
      where: { action: "user.create", entityId: String(created.user.id) },
    }),
  );

  // Scoped role needs at least one building.
  const missingBuilding = await createUser(adminCtx, {
    employeeCode: `E2E-${tag}-NOBLD`,
    name: "No Building",
    email: `${tag}.nobld@example.test`,
    username: `${tag}.nobld`,
    roleCode: "SUPERVISOR",
    password: PASSWORD,
    buildingIds: [],
  });
  assert.deepEqual(missingBuilding, { ok: false, code: "BUILDING_SCOPE_REQUIRED" });

  // Self role/scope changes forbidden.
  assert.deepEqual(
    await assignUserRole(adminCtx, admin.id, "CHIEF"),
    { ok: false, code: "SELF_ROLE_CHANGE_FORBIDDEN" },
  );
  assert.deepEqual(
    await assignUserScope(adminCtx, admin.id, { buildingIds: [b1] }),
    { ok: false, code: "SELF_SCOPE_CHANGE_FORBIDDEN" },
  );

  // Invalid building id rejected.
  assert.deepEqual(
    await assignUserScope(adminCtx, created.user.id, { buildingIds: [999_999] }),
    { ok: false, code: "INVALID_BUILDING_SCOPE" },
  );

  const roleChanged = await assignUserRole(adminCtx, created.user.id, "TECHNICIAN");
  assert.deepEqual(roleChanged, { ok: true });
  const roleAudit = await prisma.auditLog.findFirst({
    where: { action: "user.role.assign", entityId: String(created.user.id) },
    orderBy: { id: "desc" },
  });
  assert.deepEqual(roleAudit?.oldValues, { roleCode: "SUPERVISOR" });
  assert.deepEqual(roleAudit?.newValues, { roleCode: "TECHNICIAN" });

  const scopeChanged = await assignUserScope(adminCtx, created.user.id, {
    buildingIds: [b2],
    familyRestrictions: [],
  });
  assert.deepEqual(scopeChanged, { ok: true });
  const moved = await prisma.userBuilding.findMany({
    where: { userId: created.user.id },
    select: { buildingId: true },
  });
  assert.deepEqual(moved.map((b) => b.buildingId), [b2]);
  assert.ok(
    await prisma.auditLog.findFirst({
      where: { action: "user.scope.assign", entityId: String(created.user.id) },
    }),
  );

  // Scope change is reflected on the next authorization load (fresh DB read).
  const createdLogin = await login({
    identifier: `${tag}.created`,
    password: PASSWORD,
    ipAddress: "198.51.100.9",
  });
  assert.equal(createdLogin.status, "ok");
  if (createdLogin.status !== "ok") return;
  const beforeCtx = await resolveAuthContextFromToken(createdLogin.token);
  assert.ok(beforeCtx);
  assert.deepEqual(beforeCtx.buildingIds, [b2]);
  assert.equal(beforeCtx.role, "TECHNICIAN");
  assert.equal(hasPermission(beforeCtx, "wo:close"), false);
  assert.equal(hasPermission(beforeCtx, "wo:execute"), true);

  // Admin cannot disable self; disabling a user revokes sessions + audits.
  assert.deepEqual(await setUserActive(adminCtx, admin.id, false), {
    ok: false,
    code: "SELF_DISABLE_FORBIDDEN",
  });
  assert.deepEqual(await setUserActive(adminCtx, created.user.id, false), { ok: true });
  assert.equal(await resolveAuthContextFromToken(createdLogin.token), null);
  assert.ok(
    await prisma.auditLog.findFirst({
      where: { action: "user.disable", entityId: String(created.user.id) },
    }),
  );

  // Non-global listUsers is limited to users in own buildings.
  const bm = await makeUser("bm-scope", "BUILDING_MANAGER", { buildingIds: [b1] });
  const bmInScope = await makeUser("bm-visible", "TECHNICIAN", { buildingIds: [b1] });
  const bmCtx = await buildCtxForUser(bm.id);
  const listed = await listUsers(bmCtx);
  assert.equal(listed.ok, true);
  if (listed.ok) {
    const ids = listed.users.map((u) => u.id);
    assert.ok(ids.includes(bmInScope.id));
    assert.ok(!ids.includes(created.user.id), "user in another building must be hidden");
    const serialized = JSON.stringify(listed.users);
    assert.ok(!serialized.includes("passwordHash"));
    assert.ok(!serialized.includes("$argon2id$"));
  }
  assert.deepEqual(await listUsers(await buildCtxForUser(bmInScope.id)), {
    ok: false,
    code: "FORBIDDEN",
  });
});

test("AUTHZ-T01/T09/T12/T13/T15/T24: DB asset queries apply building/family scope", async () => {
  const b1 = buildingIds[0]!;
  const b2 = buildingIds[1]!;
  assert.ok(floorByBuilding.get(b1), "floor for building 1");

  const suffix = Math.random().toString(36).slice(2, 6);
  const asset = await prisma.asset.create({
    data: {
      assetCode: `E2E-${tag}-${suffix}`,
      assetName: "Scoped Test Asset",
      equipmentTypeId,
      categoryId,
      divisionId,
      buildingId: b1,
      floorId: floorByBuilding.get(b1)!,
      roomId: null,
      status: "ACTIVE",
    },
  });
  assetIds.push(asset.id);

  const scopeUser = async (
    suffixName: string,
    role: RoleCode,
    buildings: number[],
    families: string[] = [],
  ) => {
    const u = await makeUser(suffixName, role, {
      buildingIds: buildings,
      families,
    });
    return buildCtxForUser(u.id);
  };

  const supervisorB1 = await scopeUser("sup-b1", "SUPERVISOR", [b1]);
  const supervisorB2 = await scopeUser("sup-b2", "SUPERVISOR", [b2]);
  const supervisorFamilyMismatch = await scopeUser(
    "sup-family",
    "SUPERVISOR",
    [b1],
    [`NOT-${equipmentFamily}`],
  );
  const chief = await scopeUser("chief", "CHIEF", []);

  const findById = (ctx: AuthContext) =>
    prisma.asset.findFirst({
      where: { id: asset.id, ...assetScopeWhere(ctx) },
      select: { id: true },
    });

  assert.ok(await findById(supervisorB1), "assigned building sees asset (even roomId null)");
  assert.equal(await findById(supervisorB2), null, "other building hidden");
  assert.equal(await findById(supervisorFamilyMismatch), null, "family restriction enforced");
  assert.ok(await findById(chief), "global role scope");

  const listForB2 = await prisma.asset.findMany({
    where: { assetCode: asset.assetCode, ...assetScopeWhere(supervisorB2) },
  });
  assert.equal(listForB2.length, 0);

  // Forging buildingId in a query only narrows within server scope.
  const forcedB2 = await prisma.asset.findFirst({
    where: { id: asset.id, ...assetScopeWhere(supervisorB1), buildingId: b2 },
  });
  assert.equal(forcedB2, null);
});

test("AUTHZ-T16/T18/T20/T23: role/permission checks deny by default for every role", async () => {
  const expected: Record<RoleCode, { allowed: string[]; denied: string[] }> = {
    ADMIN: {
      allowed: [
        "user.create",
        "user.role.assign",
        "asset.export",
        "wo:read",
        "wo:cost-read",
        "wo:create",
        "wo:update",
        "wo:assign",
        "wo:execute",
        "wo:verify",
        "wo:close",
        "wo:close-any",
        "wo:cancel",
        "wo:cancel-any",
        "wo:approve",
        "wo:correct",
      ],
      denied: ["inventory.adjust-approve"],
    },
    CHIEF: {
      allowed: ["wo:approve", "wo:close", "wo:close-any", "asset.export", "inventory.adjust.approve"],
      denied: ["user.create", "user.role.assign", "user.disable", "wo:execute"],
    },
    BUILDING_MANAGER: {
      allowed: ["wo:approve", "asset.export", "work_request.approve"],
      denied: ["user.create", "wo:close", "wo:verify", "wo:execute", "wo:create", "asset.update"],
    },
    SUPERVISOR: {
      allowed: ["wo:close", "wo:verify", "wo:create", "wo:assign", "asset.create"],
      denied: ["user.create", "asset.export", "inventory.adjust.approve", "wo:execute", "wo:approve", "wo:close-any", "wo:cancel-any"],
    },
    TECHNICIAN: {
      allowed: ["asset.view", "wo:read", "wo:execute"],
      denied: ["asset.export", "asset.create", "wo:close", "wo:verify", "wo:approve", "wo:cost-read", "user.view"],
    },
  };

  for (const role of Object.keys(expected) as RoleCode[]) {
    const user = await makeUser(`role-${role.toLowerCase()}`, role, {
      buildingIds: role === "ADMIN" || role === "CHIEF" ? [] : [buildingIds[0]!],
    });
    const roleRow = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      include: sessionUserInclude.user.include,
    });
    const ctx = buildAuthContext(
      { id: 0, mfaVerifiedAt: new Date(), rememberMe: false },
      roleRow,
    );
    assert.ok(ctx, `${role} context valid`);
    assert.ok(isRoleCode(ctx.role));
    for (const permission of expected[role].allowed) {
      assert.equal(hasPermission(ctx, permission), true, `${role} should have ${permission}`);
    }
    for (const permission of expected[role].denied) {
      assert.equal(hasPermission(ctx, permission), false, `${role} should lack ${permission}`);
    }
    // Unverified MFA denies everything regardless of role.
    assert.equal(hasPermission({ ...ctx, mfaVerified: false }, expected[role].allowed[0]!), false);
  }
  assert.equal(hasPermission(null, "asset.view"), false);
});

test("USERMGMT: mutations stay scoped, transactional, audited, and leak no credentials", async () => {
  const admin = await makeUser("um-admin", "ADMIN");
  const adminCtx = adminCtxFor(admin.id);
  const b1 = buildingIds[0]!;
  const b2 = buildingIds[1]!;
  const username = `${tag}.managed`;
  const email = `${tag}.managed@example.test`;

  const created = await createUser(adminCtx, {
    employeeCode: `E2E-${tag}-UM`,
    name: "Managed User",
    email,
    username,
    roleCode: "SUPERVISOR",
    buildingIds: [b1],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  userIds.push(created.user.id);
  track(username);
  assert.equal(typeof created.temporaryPassword, "string");
  if (typeof created.temporaryPassword !== "string") return;
  const firstTemp = created.temporaryPassword;
  assert.equal(validatePasswordPolicy(firstTemp), null);

  const createdRow = await prisma.user.findUniqueOrThrow({
    where: { id: created.user.id },
    include: { credential: true, role: true, buildings: true },
  });
  assert.equal(createdRow.mustChangePassword, true);
  assert.ok(createdRow.credential?.passwordHash.startsWith("$argon2id$"));
  const createAudit = await prisma.auditLog.findFirstOrThrow({
    where: { action: "user.create", entityId: String(created.user.id) },
  });
  const createAuditText = JSON.stringify(createAudit);
  assert.ok(!createAuditText.includes(firstTemp));
  assert.ok(!createAuditText.includes("$argon2"));

  const detail = await getUser(adminCtx, created.user.id);
  assert.equal(detail.ok, true);
  if (detail.ok) {
    const serialized = JSON.stringify(detail.user);
    for (const forbidden of ["passwordHash", "tokenHash", "$argon2", "temporaryPassword"]) {
      assert.ok(!serialized.includes(forbidden), `detail must not include ${forbidden}`);
    }
    assert.deepEqual(detail.user.buildingIds, [b1]);
  }
  assert.deepEqual(await getUser(adminCtx, 2_000_000_000), {
    ok: false,
    code: "NOT_FOUND",
  });

  const profile = await updateUserProfile(adminCtx, created.user.id, {
    name: "Managed Renamed",
    email: `${tag}.managed2@example.test`,
  });
  assert.equal(profile.ok, true);
  assert.deepEqual(
    await updateUserProfile(adminCtx, created.user.id, { email: admin.email }),
    { ok: false, code: "DUPLICATE_USER" },
  );
  assert.deepEqual(
    await updateUserProfile(adminCtx, admin.id, { email: `${tag}.other@example.test` }),
    { ok: false, code: "SELF_EMAIL_CHANGE_FORBIDDEN" },
  );

  const access = await updateUserAccess(adminCtx, created.user.id, {
    roleCode: "TECHNICIAN",
    buildingIds: [b2],
    familyRestrictions: [equipmentFamily],
    reason: "mutasi",
  });
  assert.deepEqual(access, { ok: true });
  const afterAccess = await prisma.user.findUniqueOrThrow({
    where: { id: created.user.id },
    include: { role: true, buildings: true, families: true },
  });
  assert.equal(afterAccess.role.code, "TECHNICIAN");
  assert.deepEqual(afterAccess.buildings.map((b) => b.buildingId), [b2]);
  assert.deepEqual(afterAccess.families.map((f) => f.equipmentFamily), [equipmentFamily]);
  const accessAudit = await prisma.auditLog.findFirstOrThrow({
    where: { action: "user.access.update", entityId: String(created.user.id) },
    orderBy: { id: "desc" },
  });
  assert.equal(accessAudit.reason, "mutasi");
  assert.deepEqual(
    (accessAudit.newValues as { roleCode?: string }).roleCode,
    "TECHNICIAN",
  );

  // Cross-building BM gets 404 (not 403) and the attempt is audited.
  const bm = await makeUser("um-bm", "BUILDING_MANAGER", { buildingIds: [b1] });
  const bmCtx = await buildCtxForUser(bm.id);
  assert.deepEqual(await getUser(bmCtx, created.user.id), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.ok(
    await prisma.auditLog.findFirst({
      where: {
        actorUserId: bm.id,
        action: "user.access.denied",
        entityId: String(created.user.id),
      },
    }),
  );
  assert.deepEqual(
    await updateUserAccess(bmCtx, created.user.id, {
      roleCode: "TECHNICIAN",
      buildingIds: [b1],
    }),
    { ok: false, code: "FORBIDDEN" },
  );

  // Last active admin cannot be demoted or deactivated.
  const lastAdmin = await makeUser("um-last-admin", "ADMIN");
  const activeOtherAdmins = await prisma.user.findMany({
    where: { role: { code: "ADMIN" }, isActive: true, id: { not: lastAdmin.id } },
    select: { id: true },
  });
  await prisma.user.updateMany({
    where: { role: { code: "ADMIN" }, isActive: true, id: { not: lastAdmin.id } },
    data: { isActive: false },
  });
  try {
    assert.deepEqual(
      await updateUserAccess(adminCtx, lastAdmin.id, {
        roleCode: "TECHNICIAN",
        buildingIds: [b1],
      }),
      { ok: false, code: "LAST_ADMIN_FORBIDDEN" },
    );
    assert.deepEqual(
      await setUserActive(adminCtx, lastAdmin.id, false),
      { ok: false, code: "LAST_ADMIN_FORBIDDEN" },
    );
  } finally {
    await prisma.user.updateMany({
      where: { id: { in: activeOtherAdmins.map((a) => a.id) } },
      data: { isActive: true },
    });
  }

  // Lock/unlock revokes sessions and is audited.
  const loginBeforeLock = await login({
    identifier: username,
    password: firstTemp,
    ipAddress: "198.51.100.11",
  });
  assert.equal(loginBeforeLock.status, "ok");
  assert.deepEqual(
    await setUserLocked(adminCtx, created.user.id, true, { reason: "investigasi" }),
    { ok: true },
  );
  if (loginBeforeLock.status === "ok") {
    assert.equal(await resolveAuthContextFromToken(loginBeforeLock.token), null);
  }
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: created.user.id } })).isLocked,
    true,
  );
  assert.ok(
    await prisma.auditLog.findFirst({
      where: { action: "user.lock", entityId: String(created.user.id) },
    }),
  );
  assert.deepEqual(await setUserLocked(adminCtx, created.user.id, false), { ok: true });

  // Admin reset returns temporary password once, revokes sessions, never audits it.
  const loginTemp = await login({
    identifier: username,
    password: firstTemp,
    ipAddress: "198.51.100.11",
  });
  assert.equal(loginTemp.status, "ok");
  const reset = await resetUserPassword(adminCtx, created.user.id, {
    reason: "lupa password",
  });
  assert.equal(reset.ok, true);
  if (!reset.ok) return;
  assert.equal(typeof reset.temporaryPassword, "string");
  assert.notEqual(reset.temporaryPassword, firstTemp);
  assert.ok(reset.revokedSessions >= 1);
  if (loginTemp.status === "ok") {
    assert.equal(await resolveAuthContextFromToken(loginTemp.token), null);
  }
  const resetRow = await prisma.user.findUniqueOrThrow({
    where: { id: created.user.id },
    include: { credential: true },
  });
  assert.equal(resetRow.mustChangePassword, true);
  const resetLogin = await login({
    identifier: username,
    password: reset.temporaryPassword,
    ipAddress: "198.51.100.11",
  });
  assert.equal(resetLogin.status, "ok");
  const resetAudit = await prisma.auditLog.findFirstOrThrow({
    where: {
      action: "user.password.reset.admin",
      entityId: String(created.user.id),
    },
    orderBy: { id: "desc" },
  });
  const resetAuditText = JSON.stringify(resetAudit);
  assert.ok(!resetAuditText.includes(reset.temporaryPassword));
  assert.ok(!resetAuditText.includes("$argon2"));

  // Admin session revocation.
  if (resetLogin.status === "ok") {
    assert.ok(await resolveAuthContextFromToken(resetLogin.token));
  }
  const revoked = await revokeUserSessions(adminCtx, created.user.id, {
    reason: "keluar paksa",
  });
  assert.equal(revoked.ok, true);
  if (revoked.ok) assert.ok(revoked.revokedSessions >= 1);
  if (resetLogin.status === "ok") {
    assert.equal(await resolveAuthContextFromToken(resetLogin.token), null);
  }

  // Building removal: scoped role cannot lose its last building.
  assert.deepEqual(await removeUserBuilding(adminCtx, created.user.id, b2), {
    ok: false,
    code: "BUILDING_SCOPE_REQUIRED",
  });
  assert.deepEqual(
    await updateUserAccess(adminCtx, created.user.id, {
      roleCode: "TECHNICIAN",
      buildingIds: [b1, b2],
    }),
    { ok: true },
  );
  assert.deepEqual(await removeUserBuilding(adminCtx, created.user.id, b1), {
    ok: true,
  });
  assert.deepEqual(await removeUserBuilding(adminCtx, created.user.id, b2), {
    ok: false,
    code: "BUILDING_SCOPE_REQUIRED",
  });

  // Deactivate/reactivate without deleting history.
  assert.deepEqual(
    await setUserActive(adminCtx, created.user.id, false, { reason: "offboarding" }),
    { ok: true },
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: created.user.id } })).isActive,
    false,
  );
  assert.deepEqual(await setUserActive(adminCtx, created.user.id, true), { ok: true });

  // Audit reads are permission-gated and paginated.
  const auditCtx = adminCtxFor(admin.id);
  const userAudit = await listUserAudit(auditCtx, created.user.id, {
    page: 1,
    pageSize: 50,
  });
  assert.equal(userAudit.ok, true);
  if (userAudit.ok) assert.ok(userAudit.total >= 6);
  const globalAudit = await listAuditLogs(auditCtx, {
    action: "user.create",
    page: 1,
    pageSize: 20,
  });
  assert.equal(globalAudit.ok, true);
  const bmAudit = await listAuditLogs(bmCtx, { page: 1, pageSize: 20 });
  assert.deepEqual(bmAudit, { ok: false, code: "FORBIDDEN" });
});
