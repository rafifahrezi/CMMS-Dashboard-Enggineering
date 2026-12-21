import test from "node:test";
import assert from "node:assert/strict";

import type { AuthContext } from "../../lib/types/auth";
import {
  ROLE_PERMISSIONS,
  type RoleCode,
} from "../../lib/authorization/permissions";
import {
  canAssignRole,
  canAssignScope,
  canDisableUser,
} from "../../lib/authorization/user-policy";
import {
  generateTemporaryPassword,
  validatePasswordPolicy,
} from "../../lib/auth/password";
import { deriveAccountStatus } from "../../lib/users/status";
import {
  createUserSchema,
  updateUserAccessSchema,
  updateUserStatusSchema,
} from "../../lib/users/schemas";
import {
  parseUserListFilters,
  userFiltersToSearchParams,
  userListWhere,
  userOrderBy,
  userScopeWhere,
} from "../../lib/users/where";

function ctx(
  role: RoleCode,
  overrides: Partial<AuthContext> = {},
): AuthContext {
  return {
    sessionId: 1,
    userId: 10,
    employeeCode: "EMP-10",
    name: "Test User",
    email: "user@example.test",
    username: "user",
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    globalBuildingScope: role === "ADMIN" || role === "CHIEF",
    buildingIds: role === "ADMIN" || role === "CHIEF" ? [] : [1],
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
    ...overrides,
  };
}

test("parseUserListFilters applies defaults, clamps page size, and flags invalid values", () => {
  const defaults = parseUserListFilters(new URLSearchParams());
  assert.deepEqual(defaults.filters, {
    sort: "name",
    order: "asc",
    page: 1,
    pageSize: 20,
    q: undefined,
    role: undefined,
    status: undefined,
    buildingId: undefined,
  });
  assert.equal(defaults.invalid, false);

  const bounded = parseUserListFilters(
    new URLSearchParams("pageSize=500&page=0&q=" + "x".repeat(150)),
  );
  assert.equal(bounded.filters.pageSize, 100);
  assert.equal(bounded.filters.page, 1);
  assert.equal(bounded.filters.q?.length, 100);

  const valid = parseUserListFilters(
    new URLSearchParams(
      "role=SUPERVISOR&status=LOCKED&buildingId=7&sort=lastLoginAt&order=desc&page=3",
    ),
  );
  assert.equal(valid.invalid, false);
  assert.equal(valid.filters.role, "SUPERVISOR");
  assert.equal(valid.filters.status, "LOCKED");
  assert.equal(valid.filters.buildingId, 7);
  assert.equal(valid.filters.sort, "lastLoginAt");
  assert.equal(valid.filters.order, "desc");
  assert.equal(valid.filters.page, 3);

  const invalid = parseUserListFilters(
    new URLSearchParams("role=OWNER&status=PENDING&buildingId=abc"),
  );
  assert.equal(invalid.invalid, true);

  const roundTrip = userFiltersToSearchParams(valid.filters);
  assert.equal(roundTrip.get("role"), "SUPERVISOR");
  assert.equal(roundTrip.get("pageSize"), null);
});

test("userScopeWhere is server-derived: global sees all, scoped sees assigned buildings, null denies", () => {
  assert.deepEqual(userScopeWhere(ctx("ADMIN")), {});
  assert.deepEqual(userScopeWhere(ctx("CHIEF")), {});
  assert.deepEqual(userScopeWhere(ctx("BUILDING_MANAGER", { buildingIds: [2, 3] })), {
    buildings: { some: { buildingId: { in: [2, 3] } } },
  });
  assert.deepEqual(userScopeWhere(null), { id: { in: [] } });
});

test("userListWhere refuses to widen beyond server scope and supports filters", () => {
  const scoped = ctx("TECHNICIAN", { buildingIds: [4] });
  const where = userListWhere(scoped, {
    q: "budi",
    role: "TECHNICIAN",
    status: "LOCKED",
    buildingId: 9,
  });
  assert.ok(Array.isArray(where.AND));
  const serialized = JSON.stringify(where);
  assert.ok(serialized.includes('"buildingId":{"in":[4]}'));
  assert.ok(serialized.includes('"buildingId":9'));
  assert.ok(serialized.includes('"isLocked":true'));
  assert.ok(serialized.includes("budi"));

  assert.deepEqual(userOrderBy({ sort: "role", order: "desc" }), [
    { role: { code: "desc" } },
    { name: "asc" },
  ]);
  assert.deepEqual(userOrderBy({ sort: "status", order: "desc" }), [
    { isActive: "desc" },
    { isLocked: "desc" },
    { name: "asc" },
  ]);
});

test("deriveAccountStatus precedence: inactive before locked, temporary lock respected", () => {
  const now = new Date("2026-12-20T10:00:00Z");
  assert.equal(
    deriveAccountStatus({ isActive: true, isLocked: false, lockedUntil: null }, now),
    "ACTIVE",
  );
  assert.equal(
    deriveAccountStatus(
      { isActive: true, isLocked: false, lockedUntil: new Date("2026-12-20T10:01:00Z") },
      now,
    ),
    "LOCKED",
  );
  assert.equal(
    deriveAccountStatus(
      { isActive: true, isLocked: false, lockedUntil: new Date("2026-12-20T09:59:00Z") },
      now,
    ),
    "ACTIVE",
  );
  assert.equal(
    deriveAccountStatus({ isActive: false, isLocked: true, lockedUntil: null }, now),
    "INACTIVE",
  );
});

test("zod user schemas are strict and enforce scope shape", () => {
  assert.equal(
    createUserSchema.safeParse({
      employeeCode: "E-1",
      name: "Budi",
      email: "Budi@Example.TEST",
      username: "budi",
      roleCode: "TECHNICIAN",
    }).success,
    true,
  );
  assert.equal(
    createUserSchema.safeParse({
      employeeCode: "E-1",
      name: "Budi",
      email: "budi@example.test",
      username: "budi",
      roleCode: "TECHNICIAN",
      unexpected: true,
    }).success,
    false,
  );
  assert.equal(
    createUserSchema.safeParse({
      employeeCode: "E-1",
      name: "Budi",
      email: "budi@example.test",
      username: "budi",
      roleCode: "OWNER",
    }).success,
    false,
  );
  assert.equal(
    updateUserAccessSchema.safeParse({
      roleCode: "SUPERVISOR",
      buildingIds: [1, 1],
    }).success,
    true,
  );
  assert.equal(
    updateUserStatusSchema.safeParse({}).success,
    false,
  );
  assert.equal(
    updateUserStatusSchema.safeParse({ isActive: false, note: "x" }).success,
    false,
  );
});

test("temporary passwords satisfy the policy and are unique", () => {
  const passwords = new Set<string>();
  for (let index = 0; index < 20; index += 1) {
    const password = generateTemporaryPassword();
    assert.equal(validatePasswordPolicy(password), null);
    passwords.add(password);
  }
  assert.equal(passwords.size, 20);
});

test("user policy denies self changes, missing permissions, and missing building scope", () => {
  const admin = ctx("ADMIN");
  assert.deepEqual(
    canAssignRole(admin, { targetUserId: admin.userId, newRoleCode: "CHIEF" }),
    { allowed: false, reason: "SELF_ROLE_CHANGE_FORBIDDEN" },
  );
  assert.deepEqual(
    canAssignRole(ctx("CHIEF"), { targetUserId: 99, newRoleCode: "TECHNICIAN" }),
    { allowed: false, reason: "FORBIDDEN" },
  );
  assert.deepEqual(
    canAssignScope(admin, {
      targetUserId: 99,
      roleCode: "SUPERVISOR",
      buildingIds: [],
      familyRestrictions: [],
    }),
    { allowed: false, reason: "BUILDING_SCOPE_REQUIRED" },
  );
  assert.deepEqual(
    canAssignScope(admin, {
      targetUserId: 99,
      roleCode: "SUPERVISOR",
      buildingIds: [1, 1],
      familyRestrictions: [],
    }),
    { allowed: false, reason: "INVALID_BUILDING_SCOPE" },
  );
  assert.deepEqual(
    canDisableUser(admin, { targetUserId: admin.userId, disable: true }),
    { allowed: false, reason: "SELF_DISABLE_FORBIDDEN" },
  );
  assert.deepEqual(
    canDisableUser(ctx("BUILDING_MANAGER"), { targetUserId: 99, disable: true }),
    { allowed: false, reason: "FORBIDDEN" },
  );
});