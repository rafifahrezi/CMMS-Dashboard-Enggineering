import test from "node:test";
import assert from "node:assert/strict";

import type { AuthContext } from "../../lib/types/auth";
import { readFileSync } from "node:fs";
import {
  ALL_PERMISSION_CODES,
  ROLE_PERMISSIONS,
  ROLES,
  WO_PERMISSION_MATRIX,
  WO_PERMISSIONS,
  INV_PERMISSION_MATRIX,
  INV_PERMISSIONS,
  REPORT_PERMISSION_MATRIX,
  REPORT_PERMISSIONS,
  type RoleCode,
} from "../../lib/authorization/permissions";
import {
  AuthorizationError,
  assetScopeWhere,
  canAccessAsset,
  canAccessBuilding,
  canAccessFamily,
  canAccessWorkOrder,
  hasPermission,
  requireBuildingAccess,
  requirePermission,
} from "../../lib/authorization/access-control";
import {
  canApprove,
  evaluateApprovalPolicy,
  isApprovalComplete,
  type ApprovalPolicyInput,
} from "../../lib/authorization/approval";
import {
  canModifyClosedWorkOrder,
  canTransitionWorkOrder,
} from "../../lib/authorization/status";
import {
  canAssignRole,
  canAssignScope,
  canDisableUser,
} from "../../lib/authorization/user-policy";
import { wrScope } from "../../lib/work-requests/scope";
import { woScope } from "../../lib/work-orders/scope";

function makeCtx(overrides: Partial<AuthContext> & { role: RoleCode }): AuthContext {
  const { role, ...rest } = overrides;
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
    ...rest,
  };
}

const BUILDING_A = 1;
const BUILDING_B = 2;

// ---------------------------------------------------------------------------
// RBAC matrix
// ---------------------------------------------------------------------------

test("Permission matrix: every role has a defined set and catalog codes resolve", () => {
  for (const role of ROLES) {
    assert.ok(Array.isArray(ROLE_PERMISSIONS[role]), `${role} has permissions`);
    for (const code of ROLE_PERMISSIONS[role]) {
      assert.ok(
        ALL_PERMISSION_CODES.includes(code),
        `${role} permission ${code} exists in catalog`,
      );
    }
    assert.equal(new Set(ROLE_PERMISSIONS[role]).size, ROLE_PERMISSIONS[role].length);
  }
  // Operational approval belongs to CHIEF/BUILDING_MANAGER/SUPERVISOR only.
  assert.ok(!ROLE_PERMISSIONS.ADMIN.includes("wo:approve"));
  assert.ok(!ROLE_PERMISSIONS.ADMIN.includes("wo:close"));
  assert.ok(!ROLE_PERMISSIONS.TECHNICIAN.includes("wo:verify"));
  assert.ok(!ROLE_PERMISSIONS.TECHNICIAN.includes("wo:close"));
  assert.ok(!ROLE_PERMISSIONS.BUILDING_MANAGER.includes("user.create"));
});

test("AUTHZ-T08/T23: default deny without context or permission", () => {
  assert.equal(hasPermission(null, "asset.view"), false);
  assert.equal(hasPermission(undefined, "asset.view"), false);
  const ctx = makeCtx({ role: "TECHNICIAN" });
  assert.equal(hasPermission(ctx, "asset.view"), true);
  assert.equal(hasPermission(ctx, "user.create"), false);

  // Unverified MFA session can never act.
  assert.equal(hasPermission({ ...ctx, mfaVerified: false }, "asset.view"), false);

  assert.throws(
    () => requirePermission(null, "asset.view"),
    (error: unknown) =>
      error instanceof AuthorizationError &&
      error.status === 401 &&
      error.code === "UNAUTHENTICATED",
  );
  assert.throws(
    () => requirePermission(ctx, "user.create"),
    (error: unknown) =>
      error instanceof AuthorizationError &&
      error.status === 403 &&
      error.code === "FORBIDDEN",
  );
  assert.doesNotThrow(() => requirePermission(ctx, "asset.view"));
});

test("AUTHZ-T01/T12/T24: building scope for all roles", () => {
  const admin = makeCtx({ role: "ADMIN" });
  const chief = makeCtx({ role: "CHIEF" });
  const bm = makeCtx({ role: "BUILDING_MANAGER", buildingIds: [BUILDING_A] });
  const supMulti = makeCtx({ role: "SUPERVISOR", buildingIds: [BUILDING_A, BUILDING_B] });

  assert.equal(canAccessBuilding(admin, BUILDING_A), true);
  assert.equal(canAccessBuilding(admin, BUILDING_B), true);
  assert.equal(canAccessBuilding(chief, BUILDING_B), true);
  assert.equal(canAccessBuilding(bm, BUILDING_A), true);
  assert.equal(canAccessBuilding(bm, BUILDING_B), false);
  assert.equal(canAccessBuilding(supMulti, BUILDING_A), true);
  assert.equal(canAccessBuilding(supMulti, BUILDING_B), true);
  assert.equal(canAccessBuilding(makeCtx({ role: "SUPERVISOR", buildingIds: [] }), BUILDING_A), false);
  assert.equal(canAccessBuilding(null, BUILDING_A), false);

  assert.throws(() => requireBuildingAccess(bm, BUILDING_B), /FORBIDDEN_BUILDING/);
  assert.doesNotThrow(() => requireBuildingAccess(bm, BUILDING_A));

  // Prisma scope filter derived from server context only.
  assert.deepEqual(assetScopeWhere(admin), {});
  assert.deepEqual(assetScopeWhere(chief), {});
  assert.deepEqual(assetScopeWhere(bm), { buildingId: { in: [BUILDING_A] } });
  assert.deepEqual(assetScopeWhere(makeCtx({ role: "SUPERVISOR", buildingIds: [] })), {
    buildingId: { in: [] },
  });
  assert.deepEqual(assetScopeWhere(null), { buildingId: { in: [] } });
});

test("AUTHZ-T13/T14: equipment-family restrictions", () => {
  const restricted = makeCtx({
    role: "SUPERVISOR",
    buildingIds: [BUILDING_A],
    familyRestrictions: ["HVAC"],
  });
  assert.equal(canAccessFamily(restricted, "HVAC"), true);
  assert.equal(canAccessFamily(restricted, "ELECTRICAL"), false);
  assert.equal(canAccessFamily(restricted, null), false);

  const unrestricted = makeCtx({ role: "SUPERVISOR", buildingIds: [BUILDING_A] });
  assert.equal(canAccessFamily(unrestricted, "ELECTRICAL"), true);
  assert.equal(canAccessFamily(unrestricted, null), true);

  assert.equal(canAccessAsset(restricted, { buildingId: BUILDING_A, equipmentFamily: "HVAC" }), true);
  assert.equal(
    canAccessAsset(restricted, { buildingId: BUILDING_A, equipmentFamily: "ELECTRICAL" }),
    false,
  );
  assert.equal(canAccessAsset(restricted, { buildingId: BUILDING_B, equipmentFamily: "HVAC" }), false);

  assert.deepEqual(assetScopeWhere(restricted), {
    buildingId: { in: [BUILDING_A] },
    equipmentType: { equipmentFamily: { in: ["HVAC"] } },
  });
});

test("AUTHZ-T02/T15: TECHNICIAN owns only assigned work orders", () => {
  const tech = makeCtx({ role: "TECHNICIAN", userId: 21, buildingIds: [BUILDING_A] });
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_A, assignedToUserId: 21 }),
    true,
  );
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_A, assignedToUserId: 22 }),
    false,
  );
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_A, assignedToUserId: null }),
    false,
  );
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_B, assignedToUserId: 21 }),
    false,
  );
  const supervisor = makeCtx({ role: "SUPERVISOR", userId: 11, buildingIds: [BUILDING_A] });
  assert.equal(
    canAccessWorkOrder(supervisor, { buildingId: BUILDING_A, assignedToUserId: 21 }),
    true,
  );
  assert.equal(canAccessWorkOrder(null, { buildingId: BUILDING_A, assignedToUserId: 21 }), false);
});

// ---------------------------------------------------------------------------
// Approval / SoD
// ---------------------------------------------------------------------------

const POLICIES: ApprovalPolicyInput[] = [
  {
    code: "WO_LOW",
    module: "work_order",
    requiresShutdown: false,
    minAmount: 0,
    maxAmount: 5_000_000,
    approverRoles: ["SUPERVISOR"],
    priority: 10,
    isActive: true,
  },
  {
    code: "WO_MEDIUM",
    module: "work_order",
    requiresShutdown: false,
    minAmount: 5_000_000,
    maxAmount: 25_000_000,
    approverRoles: ["CHIEF"],
    priority: 20,
    isActive: true,
  },
  {
    code: "WO_HIGH",
    module: "work_order",
    requiresShutdown: false,
    minAmount: 25_000_000,
    maxAmount: null,
    approverRoles: ["CHIEF", "BUILDING_MANAGER"],
    priority: 30,
    isActive: true,
  },
  {
    code: "WO_SHUTDOWN",
    module: "work_order",
    requiresShutdown: true,
    minAmount: 0,
    maxAmount: null,
    approverRoles: ["CHIEF", "BUILDING_MANAGER"],
    priority: 100,
    isActive: true,
  },
];

const txBase = {
  module: "work_order",
  createdByUserId: 99,
  buildingId: BUILDING_A,
};

test("Approval tiers come from policy rows, not hardcoded thresholds", () => {
  const low = evaluateApprovalPolicy({ ...txBase, amount: 1_000_000 }, POLICIES);
  assert.equal(low?.policy.code, "WO_LOW");
  assert.deepEqual(low?.requiredRoles, ["SUPERVISOR"]);

  const medium = evaluateApprovalPolicy({ ...txBase, amount: 5_000_000 }, POLICIES);
  assert.equal(medium?.policy.code, "WO_MEDIUM");
  assert.deepEqual(medium?.requiredRoles, ["CHIEF"]);

  const boundary = evaluateApprovalPolicy({ ...txBase, amount: 24_999_999 }, POLICIES);
  assert.equal(boundary?.policy.code, "WO_MEDIUM");

  const high = evaluateApprovalPolicy({ ...txBase, amount: 25_000_000 }, POLICIES);
  assert.equal(high?.policy.code, "WO_HIGH");
  assert.deepEqual(high?.requiredRoles, ["CHIEF", "BUILDING_MANAGER"]);

  const shutdown = evaluateApprovalPolicy(
    { ...txBase, amount: 100_000, requiresShutdown: true },
    POLICIES,
  );
  assert.equal(shutdown?.policy.code, "WO_SHUTDOWN");

  // Decimal/string amounts from Prisma Decimal are accepted.
  const decimalPolicy = POLICIES.map((p) =>
    p.code === "WO_MEDIUM" ? { ...p, minAmount: "5000000.00", maxAmount: "25000000.00" } : p,
  );
  assert.equal(
    evaluateApprovalPolicy({ ...txBase, amount: 6_000_000 }, decimalPolicy)?.policy.code,
    "WO_MEDIUM",
  );

  // No matching policy => no approval possible (fail closed).
  assert.equal(evaluateApprovalPolicy({ ...txBase, module: "unknown", amount: 1 }, POLICIES), null);
  assert.equal(evaluateApprovalPolicy({ ...txBase, amount: -1 }, POLICIES), null);
  const inactive = POLICIES.map((p) => ({ ...p, isActive: false }));
  assert.equal(evaluateApprovalPolicy({ ...txBase, amount: 1_000_000 }, inactive), null);
});

test("AUTHZ-T03: ADMIN cannot approve operational transactions", () => {
  const admin = makeCtx({ role: "ADMIN", userId: 1 });
  const decision = canApprove(admin, { ...txBase, amount: 1_000_000 }, POLICIES);
  assert.deepEqual(decision, { allowed: false, reason: "ADMIN_CANNOT_APPROVE_OPERATIONAL" });
});

test("AUTHZ-T04: creator cannot approve own transaction", () => {
  const chief = makeCtx({ role: "CHIEF", userId: 50 });
  const decision = canApprove(
    chief,
    { ...txBase, createdByUserId: 50, amount: 6_000_000 },
    POLICIES,
  );
  assert.deepEqual(decision, { allowed: false, reason: "CREATOR_CANNOT_APPROVE" });

  const other = canApprove(
    chief,
    { ...txBase, createdByUserId: 51, amount: 6_000_000 },
    POLICIES,
  );
  assert.equal(other.allowed, true);
});

test("AUTHZ-T25: building manager can only approve in assigned building", () => {
  const bmA = makeCtx({ role: "BUILDING_MANAGER", userId: 7, buildingIds: [BUILDING_A] });
  const allowed = canApprove(
    bmA,
    { ...txBase, buildingId: BUILDING_A, amount: 30_000_000 },
    POLICIES,
  );
  assert.equal(allowed.allowed, true);
  const denied = canApprove(
    bmA,
    { ...txBase, buildingId: BUILDING_B, amount: 30_000_000 },
    POLICIES,
  );
  assert.deepEqual(denied, { allowed: false, reason: "FORBIDDEN_BUILDING" });
});

test("Approval hierarchy: role must match tier; multi-role tier completes per role", () => {
  const chief = makeCtx({ role: "CHIEF", userId: 2 });
  const bm = makeCtx({ role: "BUILDING_MANAGER", userId: 3, buildingIds: [BUILDING_A] });
  const supervisor = makeCtx({ role: "SUPERVISOR", userId: 4, buildingIds: [BUILDING_A] });
  const bmNotTier = makeCtx({ role: "BUILDING_MANAGER", userId: 5, buildingIds: [BUILDING_A] });

  // Supervisor has no wo:approve permission.
  assert.deepEqual(
    canApprove(supervisor, { ...txBase, amount: 6_000_000 }, POLICIES),
    { allowed: false, reason: "FORBIDDEN" },
  );

  // BM cannot approve MEDIUM (CHIEF tier).
  assert.deepEqual(
    canApprove(bmNotTier, { ...txBase, amount: 6_000_000 }, POLICIES),
    { allowed: false, reason: "ROLE_NOT_APPROVER" },
  );

  // HIGH needs CHIEF + BUILDING_MANAGER.
  const chiefDecision = canApprove(chief, { ...txBase, amount: 30_000_000 }, POLICIES);
  assert.equal(chiefDecision.allowed, true);
  if (chiefDecision.allowed) {
    assert.deepEqual(chiefDecision.requiredRoles, ["CHIEF", "BUILDING_MANAGER"]);
    assert.deepEqual(chiefDecision.remainingRoles, ["BUILDING_MANAGER"]);
  }
  const bmDecision = canApprove(
    bm,
    { ...txBase, amount: 30_000_000 },
    POLICIES,
    [{ approverUserId: 2, role: "CHIEF" }],
  );
  assert.equal(bmDecision.allowed, true);

  // Same role cannot approve twice.
  const repeat = canApprove(
    chief,
    { ...txBase, amount: 30_000_000 },
    POLICIES,
    [{ approverUserId: 88, role: "CHIEF" }],
  );
  assert.deepEqual(repeat, { allowed: false, reason: "ROLE_ALREADY_APPROVED" });

  // Same user cannot approve twice.
  const duplicate = canApprove(
    chief,
    { ...txBase, amount: 30_000_000 },
    POLICIES,
    [{ approverUserId: 2, role: "CHIEF" }],
  );
  assert.deepEqual(duplicate, { allowed: false, reason: "ALREADY_APPROVED" });

  // MFA-unverified or null context is denied.
  assert.deepEqual(
    canApprove({ ...chief, mfaVerified: false }, { ...txBase, amount: 6_000_000 }, POLICIES),
    { allowed: false, reason: "MFA_REQUIRED" },
  );
  assert.deepEqual(
    canApprove(null, { ...txBase, amount: 6_000_000 }, POLICIES),
    { allowed: false, reason: "UNAUTHENTICATED" },
  );
});

test("Approval completion requires every tier role, ignoring creator", () => {
  assert.equal(
    isApprovalComplete(
      ["CHIEF", "BUILDING_MANAGER"],
      [
        { approverUserId: 2, role: "CHIEF" },
        { approverUserId: 3, role: "BUILDING_MANAGER" },
      ],
      99,
    ),
    true,
  );
  assert.equal(
    isApprovalComplete(
      ["CHIEF", "BUILDING_MANAGER"],
      [{ approverUserId: 2, role: "CHIEF" }],
      99,
    ),
    false,
  );
  // Creator's approval never counts.
  assert.equal(
    isApprovalComplete(
      ["CHIEF"],
      [{ approverUserId: 99, role: "CHIEF" }],
      99,
    ),
    false,
  );
});

// ---------------------------------------------------------------------------
// Work-order workflow
// ---------------------------------------------------------------------------

test("AUTHZ-T05: TECHNICIAN cannot verify or close work orders", () => {
  const tech = makeCtx({ role: "TECHNICIAN", userId: 21, buildingIds: [BUILDING_A] });
  const done = { buildingId: BUILDING_A, assignedToUserId: 21 };
  assert.deepEqual(
    canTransitionWorkOrder(tech, { from: "DONE", to: "VERIFIED", ...done }),
    { allowed: false, reason: "FORBIDDEN" },
  );
  assert.deepEqual(
    canTransitionWorkOrder(tech, { from: "VERIFIED", to: "CLOSED", ...done }),
    { allowed: false, reason: "FORBIDDEN" },
  );
  // Technician can execute own assigned work.
  assert.equal(
    canTransitionWorkOrder(tech, { from: "ASSIGNED", to: "IN_PROGRESS", ...done }).allowed,
    true,
  );
  assert.equal(
    canTransitionWorkOrder(tech, { from: "IN_PROGRESS", to: "DONE", ...done }).allowed,
    true,
  );
  // ...but not someone else's assignment.
  assert.deepEqual(
    canTransitionWorkOrder(tech, {
      from: "ASSIGNED",
      to: "IN_PROGRESS",
      buildingId: BUILDING_A,
      assignedToUserId: 22,
    }),
    { allowed: false, reason: "NOT_ASSIGNED_TECHNICIAN" },
  );
});

test("AUTHZ-T06: SUPERVISOR closes verified work order within scope only", () => {
  const supervisor = makeCtx({ role: "SUPERVISOR", userId: 11, buildingIds: [BUILDING_A] });
  assert.equal(
    canTransitionWorkOrder(supervisor, {
      from: "VERIFIED",
      to: "CLOSED",
      buildingId: BUILDING_A,
      assignedToUserId: 21,
    }).allowed,
    true,
  );
  assert.deepEqual(
    canTransitionWorkOrder(supervisor, {
      from: "VERIFIED",
      to: "CLOSED",
      buildingId: BUILDING_B,
      assignedToUserId: 21,
    }),
    { allowed: false, reason: "FORBIDDEN_BUILDING" },
  );
  // Cannot skip verification.
  assert.deepEqual(
    canTransitionWorkOrder(supervisor, {
      from: "DONE",
      to: "CLOSED",
      buildingId: BUILDING_A,
    }),
    { allowed: false, reason: "INVALID_STATUS_TRANSITION" },
  );
  // Cannot close directly from OPEN.
  assert.deepEqual(
    canTransitionWorkOrder(supervisor, {
      from: "OPEN",
      to: "CLOSED",
      buildingId: BUILDING_A,
    }),
    { allowed: false, reason: "INVALID_STATUS_TRANSITION" },
  );
});

test("ADMIN cannot execute operational transitions", () => {
  // Defense in depth: even if a permission were granted by mistake, the
  // role-level SoD rule still blocks ADMIN from executing operations.
  const admin = makeCtx({ role: "ADMIN" });
  const adminWithPermission = {
    ...admin,
    permissions: [...admin.permissions, "wo:close"],
  };
  const decision = canTransitionWorkOrder(adminWithPermission, {
    from: "VERIFIED",
    to: "CLOSED",
    buildingId: BUILDING_A,
  });
  assert.deepEqual(decision, { allowed: false, reason: "ADMIN_CANNOT_EXECUTE_OPERATIONS" });
});

test("AUTHZ-T10: closed work orders immutable without permission + reason", () => {
  const admin = makeCtx({ role: "ADMIN" });
  const supervisor = makeCtx({ role: "SUPERVISOR", buildingIds: [BUILDING_A] });
  const tech = makeCtx({ role: "TECHNICIAN", buildingIds: [BUILDING_A] });

  assert.equal(canModifyClosedWorkOrder(admin, "koreksi data").allowed, true);
  assert.deepEqual(canModifyClosedWorkOrder(admin, ""), {
    allowed: false,
    reason: "CORRECTION_REASON_REQUIRED",
  });
  assert.deepEqual(canModifyClosedWorkOrder(admin, "   "), {
    allowed: false,
    reason: "CORRECTION_REASON_REQUIRED",
  });
  assert.deepEqual(canModifyClosedWorkOrder(supervisor, "koreksi"), {
    allowed: false,
    reason: "CLOSED_WORK_ORDER_IMMUTABLE",
  });
  assert.deepEqual(canModifyClosedWorkOrder(tech, "koreksi"), {
    allowed: false,
    reason: "CLOSED_WORK_ORDER_IMMUTABLE",
  });
  assert.deepEqual(canModifyClosedWorkOrder(null, "koreksi"), {
    allowed: false,
    reason: "UNAUTHENTICATED",
  });

  assert.deepEqual(
    canTransitionWorkOrder(admin, {
      from: "CLOSED",
      to: "VERIFIED",
      buildingId: BUILDING_A,
      reason: "koreksi data",
    }),
    { allowed: true },
  );
  assert.deepEqual(
    canTransitionWorkOrder(admin, {
      from: "CLOSED",
      to: "VERIFIED",
      buildingId: BUILDING_A,
    }),
    { allowed: false, reason: "CORRECTION_REASON_REQUIRED" },
  );
  assert.deepEqual(
    canTransitionWorkOrder(supervisor, {
      from: "CLOSED",
      to: "VERIFIED",
      buildingId: BUILDING_A,
      reason: "koreksi",
    }),
    { allowed: false, reason: "CLOSED_WORK_ORDER_IMMUTABLE" },
  );
});

test("AUTHZ-T21: only users with wo:assign can assign", () => {
  const tech = makeCtx({ role: "TECHNICIAN" });
  const supervisor = makeCtx({ role: "SUPERVISOR", buildingIds: [BUILDING_A] });
  const bm = makeCtx({ role: "BUILDING_MANAGER", buildingIds: [BUILDING_A] });

  assert.equal(
    canTransitionWorkOrder(tech, { from: "OPEN", to: "ASSIGNED", buildingId: BUILDING_A }).allowed,
    false,
  );
  assert.equal(
    canTransitionWorkOrder(supervisor, { from: "OPEN", to: "ASSIGNED", buildingId: BUILDING_A })
      .allowed,
    true,
  );
  assert.deepEqual(
    canTransitionWorkOrder(bm, { from: "OPEN", to: "ASSIGNED", buildingId: BUILDING_A }),
    { allowed: false, reason: "FORBIDDEN" },
  );
});

// ---------------------------------------------------------------------------
// User administration guards
// ---------------------------------------------------------------------------

test("AUTHZ-T07: nobody can change own role; non-admin cannot assign roles", () => {
  const admin = makeCtx({ role: "ADMIN", userId: 1 });
  assert.deepEqual(canAssignRole(admin, { targetUserId: 1, newRoleCode: "CHIEF" }), {
    allowed: false,
    reason: "SELF_ROLE_CHANGE_FORBIDDEN",
  });
  assert.equal(canAssignRole(admin, { targetUserId: 2, newRoleCode: "CHIEF" }).allowed, true);
  assert.deepEqual(canAssignRole(admin, { targetUserId: 2, newRoleCode: "GOD" }), {
    allowed: false,
    reason: "INVALID_ROLE",
  });

  const supervisor = makeCtx({ role: "SUPERVISOR" });
  assert.deepEqual(canAssignRole(supervisor, { targetUserId: 2, newRoleCode: "ADMIN" }), {
    allowed: false,
    reason: "FORBIDDEN",
  });
  assert.deepEqual(canAssignRole(null, { targetUserId: 2, newRoleCode: "ADMIN" }), {
    allowed: false,
    reason: "UNAUTHENTICATED",
  });
});

test("ADMIN cannot deactivate or lock self", () => {
  const admin = makeCtx({ role: "ADMIN", userId: 1 });
  assert.deepEqual(canDisableUser(admin, { targetUserId: 1, disable: true }), {
    allowed: false,
    reason: "SELF_DISABLE_FORBIDDEN",
  });
  assert.equal(canDisableUser(admin, { targetUserId: 2, disable: true }).allowed, true);
  assert.deepEqual(canDisableUser(makeCtx({ role: "CHIEF" }), { targetUserId: 2, disable: true }), {
    allowed: false,
    reason: "FORBIDDEN",
  });
});

test("WR-RBAC: legacy DB without wr:* falls back to role matrix; DB wins once synced", () => {
  const legacy = (role: RoleCode) =>
    makeCtx({
      role,
      permissions: ["dashboard.view", "work_request.view", "work_request.create"],
    });

  for (const role of ROLES) {
    assert.equal(hasPermission(legacy(role), "wr:read"), true, `${role} can read WR`);
  }
  assert.equal(hasPermission(legacy("ADMIN"), "wr:correct"), true);
  assert.equal(hasPermission(legacy("ADMIN"), "wr:create"), false);
  assert.equal(hasPermission(legacy("ADMIN"), "wr:triage"), false);
  assert.equal(hasPermission(legacy("CHIEF"), "wr:triage"), true);
  assert.equal(hasPermission(legacy("CHIEF"), "wr:export"), true);
  assert.equal(hasPermission(legacy("CHIEF"), "wr:create"), false);
  assert.equal(hasPermission(legacy("BUILDING_MANAGER"), "wr:create"), true);
  assert.equal(hasPermission(legacy("BUILDING_MANAGER"), "wr:triage"), true);
  assert.equal(hasPermission(legacy("BUILDING_MANAGER"), "wr:convert"), false);
  assert.equal(hasPermission(legacy("BUILDING_MANAGER"), "wr:export"), false);
  assert.equal(hasPermission(legacy("SUPERVISOR"), "wr:triage"), true);
  assert.equal(hasPermission(legacy("SUPERVISOR"), "wr:convert"), true);
  assert.equal(hasPermission(legacy("SUPERVISOR"), "wr:export"), false);
  assert.equal(hasPermission(legacy("TECHNICIAN"), "wr:create"), true);
  assert.equal(hasPermission(legacy("TECHNICIAN"), "wr:update-own"), true);
  assert.equal(hasPermission(legacy("TECHNICIAN"), "wr:history"), false);
  assert.equal(hasPermission(legacy("TECHNICIAN"), "wr:triage"), false);

  // Once wr:* exists in DB, DB permissions are authoritative (revocation works).
  const synced = makeCtx({ role: "CHIEF", permissions: ["wr:read"] });
  assert.equal(hasPermission(synced, "wr:read"), true);
  assert.equal(hasPermission(synced, "wr:export"), false);
});

test("WR-SCOPE: role data scope matches plan", () => {
  const admin = makeCtx({ role: "ADMIN", userId: 1 });
  const chief = makeCtx({ role: "CHIEF", userId: 2 });
  const bm = makeCtx({ role: "BUILDING_MANAGER", userId: 3, buildingIds: [BUILDING_A] });
  const supervisor = makeCtx({
    role: "SUPERVISOR",
    userId: 4,
    buildingIds: [BUILDING_A],
  });
  const tech = makeCtx({
    role: "TECHNICIAN",
    userId: 5,
    buildingIds: [BUILDING_A],
  });

  assert.deepEqual(wrScope(admin), {});
  assert.deepEqual(wrScope(chief), {});
  assert.deepEqual(wrScope(bm), {
    OR: [{ buildingId: { in: [BUILDING_A] } }, { requesterId: 3 }],
  });
  assert.deepEqual(wrScope(supervisor), {
    OR: [{ buildingId: { in: [BUILDING_A] } }, { requesterId: 4 }],
  });
  assert.deepEqual(wrScope(tech), { requesterId: 5 });
  assert.deepEqual(
    wrScope(makeCtx({ role: "BUILDING_MANAGER", userId: 6, buildingIds: [] })),
    { requesterId: 6 },
  );
});

test("Scope assignment requires building for scoped roles and valid ids", () => {
  const admin = makeCtx({ role: "ADMIN", userId: 1 });
  assert.deepEqual(
    canAssignScope(admin, {
      targetUserId: 2,
      roleCode: "SUPERVISOR",
      buildingIds: [],
      familyRestrictions: [],
    }),
    { allowed: false, reason: "BUILDING_SCOPE_REQUIRED" },
  );
  assert.equal(
    canAssignScope(admin, {
      targetUserId: 2,
      roleCode: "SUPERVISOR",
      buildingIds: [BUILDING_A],
      familyRestrictions: ["HVAC"],
    }).allowed,
    true,
  );
  // Global roles may have empty building list.
  assert.equal(
    canAssignScope(admin, {
      targetUserId: 2,
      roleCode: "CHIEF",
      buildingIds: [],
      familyRestrictions: [],
    }).allowed,
    true,
  );
  assert.deepEqual(
    canAssignScope(admin, {
      targetUserId: 2,
      roleCode: "SUPERVISOR",
      buildingIds: [BUILDING_A, BUILDING_A],
      familyRestrictions: [],
    }),
    { allowed: false, reason: "INVALID_BUILDING_SCOPE" },
  );
  assert.deepEqual(
    canAssignScope(admin, {
      targetUserId: 2,
      roleCode: "SUPERVISOR",
      buildingIds: [-1],
      familyRestrictions: [],
    }),
    { allowed: false, reason: "INVALID_BUILDING_SCOPE" },
  );
  assert.deepEqual(
    canAssignScope(admin, {
      targetUserId: 1,
      roleCode: "SUPERVISOR",
      buildingIds: [BUILDING_A],
      familyRestrictions: [],
    }),
    { allowed: false, reason: "SELF_SCOPE_CHANGE_FORBIDDEN" },
  );
});

// ---------------------------------------------------------------------------
// Work Order mandatory security suites (authz.test.ts)
// ---------------------------------------------------------------------------

test("WO-AUTHZ-001: wo:* absent from real permissions denies every role (no fallback)", () => {
  for (const role of ROLES) {
    const ctx = makeCtx({
      role,
      permissions: ROLE_PERMISSIONS[role].filter((code) => !code.startsWith("wo:")),
    });
    for (const code of WO_PERMISSIONS) {
      assert.equal(hasPermission(ctx, code), false, `${role} must not fallback ${code}`);
    }
  }
});

test("WO-AUTHZ-002: DB-provided wo:* permission grants access exactly", () => {
  const ctx = makeCtx({ role: "TECHNICIAN", permissions: ["wo:read"] });
  assert.equal(hasPermission(ctx, "wo:read"), true);
  assert.equal(hasPermission(ctx, "wo:execute"), false);
});

test("WO-AUTHZ-003: unknown permission codes are always denied", () => {
  const ctx = makeCtx({ role: "ADMIN", permissions: [...WO_PERMISSIONS] });
  assert.equal(hasPermission(ctx, "wo:unknown"), false);
  assert.equal(hasPermission(ctx, "wo:*"), false);
  assert.equal(hasPermission(ctx, "*"), false);
});

test("WO-AUTHZ-004: unverified MFA session cannot use wo:* permissions", () => {
  const ctx = makeCtx({ role: "CHIEF", mfaVerified: false });
  for (const code of WO_PERMISSIONS) {
    assert.equal(hasPermission(ctx, code), false);
  }
});

test("WO-AUTHZ-005: null/undefined auth context is denied for wo:*", () => {
  for (const code of WO_PERMISSIONS) {
    assert.equal(hasPermission(null, code), false);
    assert.equal(hasPermission(undefined, code), false);
  }
});

test("WO-AUTHZ-006: ADMIN never receives execute/verify/close/approve permissions", () => {
  const admin = makeCtx({ role: "ADMIN" });
  for (const code of ["wo:create", "wo:update", "wo:assign", "wo:execute", "wo:verify", "wo:close", "wo:close-any", "wo:cancel", "wo:cancel-any", "wo:approve"] as const) {
    assert.equal(hasPermission(admin, code), false, `ADMIN lacks ${code}`);
  }
  assert.equal(hasPermission(admin, "wo:correct"), true);
});

test("WO-AUTHZ-007: legacy asset.* fallback still works but never grants wo:*", () => {
  const legacyAsset = makeCtx({
    role: "SUPERVISOR",
    permissions: ["asset.view"],
  });
  assert.equal(hasPermission(legacyAsset, "asset.read"), true);
  for (const code of WO_PERMISSIONS) {
    assert.equal(hasPermission(legacyAsset, code), false);
  }
});

test("WO-AUTHZ-008: legacy DB with work_order.* falls back to exact WO matrix; wo:* in DB wins", () => {
  for (const role of ROLES) {
    const legacy = makeCtx({
      role,
      permissions: ["work_order.view", "work_order.reopen", "work_order.correct"],
    });
    for (const code of WO_PERMISSIONS) {
      assert.equal(
        hasPermission(legacy, code),
        WO_PERMISSION_MATRIX[role].includes(code),
        `${role} legacy fallback ${code}`,
      );
    }
  }
  const synced = makeCtx({ role: "CHIEF", permissions: ["work_order.view", "wo:read"] });
  assert.equal(hasPermission(synced, "wo:read"), true);
  assert.equal(hasPermission(synced, "wo:close"), false, "DB wo:* is authoritative");
});

test("WO-AUTHZ-009: legacy WR fallback still works and wo:* stays DB-only", () => {
  const legacyWr = makeCtx({ role: "SUPERVISOR", permissions: ["work_request.view"] });
  assert.equal(hasPermission(legacyWr, "wr:read"), true);
  for (const code of WO_PERMISSIONS) {
    assert.equal(hasPermission(legacyWr, code), false);
  }
  const noWr = makeCtx({ role: "SUPERVISOR", permissions: ["wr:read"] });
  assert.equal(hasPermission(noWr, "wr:create"), false);
});

test("WO-RBAC-001: ADMIN matrix cell is exact", () => {
  assert.deepEqual([...WO_PERMISSION_MATRIX.ADMIN], ["wo:read", "wo:cost-read", "wo:correct"]);
});

test("WO-RBAC-002: CHIEF matrix cell is exact", () => {
  assert.deepEqual(
    [...WO_PERMISSION_MATRIX.CHIEF].sort(),
    [
      "wo:read", "wo:cost-read", "wo:create", "wo:update", "wo:assign", "wo:verify",
      "wo:close", "wo:close-any", "wo:cancel", "wo:cancel-any", "wo:approve", "wo:correct",
    ].sort(),
  );
});

test("WO-RBAC-003: BUILDING_MANAGER matrix cell is exact", () => {
  assert.deepEqual(
    [...WO_PERMISSION_MATRIX.BUILDING_MANAGER],
    ["wo:read", "wo:cost-read", "wo:approve"],
  );
});

test("WO-RBAC-004: SUPERVISOR matrix cell is exact", () => {
  assert.deepEqual(
    [...WO_PERMISSION_MATRIX.SUPERVISOR].sort(),
    [
      "wo:read", "wo:cost-read", "wo:create", "wo:update", "wo:assign",
      "wo:verify", "wo:close", "wo:cancel",
    ].sort(),
  );
});

test("WO-RBAC-005: TECHNICIAN matrix cell is exact", () => {
  assert.deepEqual([...WO_PERMISSION_MATRIX.TECHNICIAN], ["wo:read", "wo:execute"]);
});

test("WO-RBAC-006: permission catalog defines exactly 13 unique wo:* codes", () => {
  assert.equal(WO_PERMISSIONS.length, 13);
  assert.equal(new Set(WO_PERMISSIONS).size, 13);
  for (const code of WO_PERMISSIONS) {
    assert.ok(ALL_PERMISSION_CODES.includes(code), `${code} in catalog`);
  }
});

test("WO-RBAC-007: ROLE_PERMISSIONS matches WO_PERMISSION_MATRIX for every role", () => {
  for (const role of ROLES) {
    const actual = ROLE_PERMISSIONS[role]
      .filter((code) => code.startsWith("wo:"))
      .sort();
    const expected = [...WO_PERMISSION_MATRIX[role]].sort();
    assert.deepEqual(actual, expected, `${role} wo:* matrix drift`);
  }
});

test("WO-RBAC-008: no role holds wildcard or unknown wo:* codes", () => {
  for (const role of ROLES) {
    for (const code of ROLE_PERMISSIONS[role]) {
      if (code.startsWith("wo:")) {
        assert.ok((WO_PERMISSIONS as readonly string[]).includes(code), `${role} unknown ${code}`);
        assert.notEqual(code, "wo:*");
      }
    }
  }
});

test("WO-RBAC-009: migration grant SQL matches WO_PERMISSION_MATRIX", () => {
  const sql = readFileSync(
    "prisma/migrations/20261226000100_wo_permissions/migration.sql",
    "utf8",
  );
  for (const role of ROLES) {
    for (const code of WO_PERMISSIONS) {
      const expectedGrant = WO_PERMISSION_MATRIX[role].includes(code);
      const pair = sql.includes(`('${role}', '${code}')`);
      assert.equal(pair, expectedGrant, `migration grant ${role}/${code}`);
    }
  }
});

test("WO-RBAC-010: permission catalog has no legacy work_order.* entries", () => {
  assert.equal(
    ALL_PERMISSION_CODES.some((code) => code.startsWith("work_order.")),
    false,
  );
});

test("WO-RBAC-011: cost/approval read split from operational permissions", () => {
  for (const role of ROLES) {
    if (WO_PERMISSION_MATRIX[role].includes("wo:approve")) {
      assert.ok(WO_PERMISSION_MATRIX[role].includes("wo:cost-read"), `${role} approve needs cost-read`);
    }
  }
  assert.equal(WO_PERMISSION_MATRIX.TECHNICIAN.includes("wo:cost-read"), false);
});

test("WO-RBAC-012: only SUPERVISOR and CHIEF may create/assign/verify", () => {
  for (const code of ["wo:create", "wo:assign", "wo:verify"] as const) {
    const holders = ROLES.filter((role) => WO_PERMISSION_MATRIX[role].includes(code));
    assert.deepEqual([...holders].sort(), ["CHIEF", "SUPERVISOR"]);
  }
});

test("WO-RBAC-013: close-any and cancel-any belong only to CHIEF", () => {
  for (const code of ["wo:close-any", "wo:cancel-any"] as const) {
    const holders = ROLES.filter((role) => WO_PERMISSION_MATRIX[role].includes(code));
    assert.deepEqual(holders, ["CHIEF"]);
  }
});

test("WO-RBAC-014: approve belongs only to CHIEF and BUILDING_MANAGER", () => {
  const holders = ROLES.filter((role) => WO_PERMISSION_MATRIX[role].includes("wo:approve"));
  assert.deepEqual([...holders].sort(), ["BUILDING_MANAGER", "CHIEF"]);
});

test("WO-RBAC-015: correct belongs only to ADMIN and CHIEF", () => {
  const holders = ROLES.filter((role) => WO_PERMISSION_MATRIX[role].includes("wo:correct"));
  assert.deepEqual([...holders].sort(), ["ADMIN", "CHIEF"]);
});

test("WO-RBAC-016: unknown role cannot resolve wo:* permissions", () => {
  const rogue = {
    ...makeCtx({ role: "TECHNICIAN" }),
    role: "ROGUE" as RoleCode,
    permissions: [],
  };
  for (const code of WO_PERMISSIONS) {
    assert.equal(hasPermission(rogue, code), false);
  }
});

test("WO-SCOPE-001: ADMIN scope is global (empty where)", async () => {
  assert.deepEqual(await woScope(makeCtx({ role: "ADMIN" })), {});
});

test("WO-SCOPE-002: CHIEF scope is global (empty where)", async () => {
  assert.deepEqual(await woScope(makeCtx({ role: "CHIEF" })), {});
});

test("WO-SCOPE-003: BUILDING_MANAGER scope filters by assigned buildings", async () => {
  assert.deepEqual(
    await woScope(makeCtx({ role: "BUILDING_MANAGER", buildingIds: [BUILDING_A] })),
    { buildingId: { in: [BUILDING_A] } },
  );
});

test("WO-SCOPE-004: BUILDING_MANAGER family restriction narrows asset family", async () => {
  assert.deepEqual(
    await woScope(
      makeCtx({ role: "BUILDING_MANAGER", buildingIds: [BUILDING_A], familyRestrictions: ["HVAC"] }),
    ),
    { buildingId: { in: [BUILDING_A] }, asset: { equipmentType: { equipmentFamily: { in: ["HVAC"] } } } },
  );
});

test("WO-SCOPE-005: BUILDING_MANAGER with no buildings sees nothing", async () => {
  assert.deepEqual(
    await woScope(makeCtx({ role: "BUILDING_MANAGER", buildingIds: [] })),
    { id: { in: [] } },
  );
});

test("WO-SCOPE-006: SUPERVISOR scope filters by assigned buildings", async () => {
  assert.deepEqual(
    await woScope(makeCtx({ role: "SUPERVISOR", buildingIds: [BUILDING_A, BUILDING_B] })),
    { buildingId: { in: [BUILDING_A, BUILDING_B] } },
  );
});

test("WO-SCOPE-007: SUPERVISOR family restriction narrows asset family", async () => {
  assert.deepEqual(
    await woScope(
      makeCtx({ role: "SUPERVISOR", buildingIds: [BUILDING_A], familyRestrictions: ["ELECTRICAL"] }),
    ),
    { buildingId: { in: [BUILDING_A] }, asset: { equipmentType: { equipmentFamily: { in: ["ELECTRICAL"] } } } },
  );
});

test("WO-SCOPE-008: TECHNICIAN scope is own assigneeId only", async () => {
  assert.deepEqual(
    await woScope(makeCtx({ role: "TECHNICIAN", userId: 77, buildingIds: [BUILDING_A] })),
    { assigneeId: 77 },
  );
});

test("WO-SCOPE-009: TECHNICIAN scope ignores building/family lists", async () => {
  assert.deepEqual(
    await woScope(
      makeCtx({ role: "TECHNICIAN", userId: 78, buildingIds: [], familyRestrictions: ["HVAC"] }),
    ),
    { assigneeId: 78 },
  );
});

test("WO-SCOPE-010: unknown role scope denies all", async () => {
  const rogue = {
    ...makeCtx({ role: "TECHNICIAN" }),
    role: "ROGUE" as RoleCode,
    globalBuildingScope: false,
  };
  assert.deepEqual(await woScope(rogue), { id: { in: [] } });
});

test("WO-SCOPE-011: scoped role without buildings denies all", async () => {
  assert.deepEqual(
    await woScope(makeCtx({ role: "SUPERVISOR", buildingIds: [] })),
    { id: { in: [] } },
  );
});

test("WO-SCOPE-012: BM cannot access work order in another building", () => {
  const bm = makeCtx({ role: "BUILDING_MANAGER", buildingIds: [BUILDING_A] });
  assert.equal(canAccessWorkOrder(bm, { buildingId: BUILDING_B }), false);
  assert.equal(canAccessWorkOrder(bm, { buildingId: BUILDING_A }), true);
});

test("WO-SCOPE-013: family restriction denies mismatched work order", () => {
  const sup = makeCtx({
    role: "SUPERVISOR",
    buildingIds: [BUILDING_A],
    familyRestrictions: ["HVAC"],
  });
  assert.equal(canAccessWorkOrder(sup, { buildingId: BUILDING_A, equipmentFamily: "HVAC" }), true);
  assert.equal(canAccessWorkOrder(sup, { buildingId: BUILDING_A, equipmentFamily: "ELEC" }), false);
});

test("WO-SCOPE-014: TECHNICIAN can access own assigned work order", () => {
  const tech = makeCtx({ role: "TECHNICIAN", userId: 91, buildingIds: [BUILDING_A] });
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_A, assignedToUserId: 91 }),
    true,
  );
});

test("WO-SCOPE-015: TECHNICIAN cannot access another technician's work order", () => {
  const tech = makeCtx({ role: "TECHNICIAN", userId: 91, buildingIds: [BUILDING_A] });
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_A, assignedToUserId: 92 }),
    false,
  );
});

test("WO-SCOPE-016: unassigned work order and out-of-building deny TECHNICIAN", () => {
  const tech = makeCtx({ role: "TECHNICIAN", userId: 91, buildingIds: [BUILDING_A] });
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_A, assignedToUserId: null }),
    false,
  );
  assert.equal(
    canAccessWorkOrder(tech, { buildingId: BUILDING_B, assignedToUserId: 91 }),
    false,
  );
});

// ---------------------------------------------------------------------------
// Inventory RBAC
// ---------------------------------------------------------------------------

test("INV-RBAC-001: ROLE_PERMISSIONS matches INV_PERMISSION_MATRIX for every role", () => {
  for (const role of ROLES) {
    const actual = ROLE_PERMISSIONS[role]
      .filter((code) => code.startsWith("inv:"))
      .sort();
    const expected = [...INV_PERMISSION_MATRIX[role]].sort();
    assert.deepEqual(actual, expected, `${role} inv:* matrix drift`);
  }
});

test("INV-RBAC-002: inventory catalog has 9 codes and legacy codes remain intact", () => {
  assert.equal(INV_PERMISSIONS.length, 9);
  for (const code of INV_PERMISSIONS) {
    assert.ok(ALL_PERMISSION_CODES.includes(code), `${code} exists in catalog`);
    assert.ok(ROLE_PERMISSIONS.TECHNICIAN.includes("inv:read"));
  }
  for (const legacy of ["inventory.view", "inventory.create", "inventory.adjust", "inventory.adjust.approve", "inventory.purchase.approve"]) {
    assert.ok(ALL_PERMISSION_CODES.includes(legacy), `legacy ${legacy} preserved`);
  }
});

test("INV-RBAC-003: no role holds wildcard or unknown inv:* codes", () => {
  for (const role of ROLES) {
    for (const code of ROLE_PERMISSIONS[role]) {
      if (code.startsWith("inv:")) {
        assert.ok((INV_PERMISSIONS as readonly string[]).includes(code), `${role} unknown ${code}`);
        assert.notEqual(code, "inv:*");
      }
    }
  }
});

test("INV-RBAC-004: sensitive grants limited to designated roles", () => {
  assert.deepEqual(
    ROLES.filter((role) => INV_PERMISSION_MATRIX[role].includes("inv:adjust-approve")),
    ["CHIEF"],
  );
  assert.deepEqual(
    ROLES.filter((role) => INV_PERMISSION_MATRIX[role].includes("inv:pr-approve")).sort(),
    ["BUILDING_MANAGER", "CHIEF"],
  );
  assert.deepEqual(
    ROLES.filter((role) => INV_PERMISSION_MATRIX[role].includes("inv:part-manage")),
    ["ADMIN"],
  );
  for (const role of ROLES) {
    assert.ok(INV_PERMISSION_MATRIX[role].includes("inv:read"), `${role} reads inventory`);
  }
});

test("INV-RBAC-005: migration grant SQL matches INV_PERMISSION_MATRIX and is idempotent", () => {
  const sql = readFileSync(
    "prisma/migrations/20261226000400_inventory_maintenance/migration.sql",
    "utf8",
  );
  for (const code of INV_PERMISSIONS) {
    assert.ok(sql.includes(`('${code}'`), `migration defines ${code}`);
  }
  for (const role of ROLES) {
    for (const code of INV_PERMISSIONS) {
      const expectedGrant = INV_PERMISSION_MATRIX[role].includes(code);
      const pair = sql.includes(`('${role}', '${code}')`);
      assert.equal(pair, expectedGrant, `migration grant ${role}/${code}`);
    }
  }
  assert.ok(sql.includes("ON CONFLICT (\"code\") DO NOTHING"));
  assert.ok(sql.includes("ON CONFLICT (\"role_id\", \"permission_id\") DO NOTHING"));
  assert.ok(!/DELETE\s+FROM\s+"?permissions/i.test(sql));
});

test("INV-RBAC-006: WO parts routes require authenticated mutations and Inventory API routes guard permissions", () => {
  const woCreate = readFileSync("app/api/work-orders/[id]/parts/route.ts", "utf8");
  const woItem = readFileSync("app/api/work-orders/[id]/parts/[partId]/route.ts", "utf8");
  assert.ok(woCreate.includes("guardMutation(request)"));
  assert.ok(!woCreate.includes("guardMutation(request, \""));
  assert.ok(woItem.includes("guardMutation(request)"));
  assert.equal((woItem.match(/guardMutation\(request\)/g) ?? []).length, 2);

  const expectedGuards: Array<[string, string]> = [
    ["app/api/inventory/parts/route.ts", "guard(\"inv:read\""],
    ["app/api/inventory/parts/[id]/route.ts", "guard(\"inv:read\""],
    ["app/api/inventory/balances/route.ts", "guard(\"inv:read\""],
    ["app/api/inventory/low-stock/route.ts", "guard(\"inv:read\""],
    ["app/api/inventory/movements/route.ts", "guard(\"inv:read\""],
    ["app/api/inventory/movements/in/route.ts", "guardMutation(request, \"inv:stock-in\""],
    ["app/api/inventory/movements/adjust/route.ts", "guardMutation(request, \"inv:adjust\""],
    ["app/api/inventory/adjustments/[id]/approve/route.ts", "guardMutation(request, \"inv:adjust-approve\""],
    ["app/api/inventory/opname/route.ts", "guardMutation(request, \"inv:opname\""],
    ["app/api/inventory/purchase-requests/route.ts", "guard(\"inv:pr-read\""],
    ["app/api/inventory/reports/export/route.ts", "guard(\"inv:read\""],
  ];
  for (const [file, needle] of expectedGuards) {
    assert.ok(readFileSync(file, "utf8").includes(needle), `${file} missing ${needle}`);
  }
});

// ---------------------------------------------------------------------------
// Report RBAC
// ---------------------------------------------------------------------------

test("REPORT-RBAC-001: ROLE_PERMISSIONS matches REPORT_PERMISSION_MATRIX for every role", () => {
  for (const role of ROLES) {
    const actual = ROLE_PERMISSIONS[role]
      .filter((code) => code.startsWith("report:"))
      .sort();
    const expected = [...REPORT_PERMISSION_MATRIX[role]].sort();
    assert.deepEqual(actual, expected, `${role} report:* matrix drift`);
  }
});

test("REPORT-RBAC-002: report catalog keeps legacy report.view/report.export and adds exactly 3 codes", () => {
  assert.deepEqual([...REPORT_PERMISSIONS], ["report:read", "report:read-self", "report:export"]);
  assert.equal(new Set(REPORT_PERMISSIONS).size, 3);
  for (const code of REPORT_PERMISSIONS) assert.ok(ALL_PERMISSION_CODES.includes(code), code);
  for (const legacy of ["report.view", "report.export"]) {
    assert.ok(ALL_PERMISSION_CODES.includes(legacy), `legacy ${legacy}`);
  }
});

test("REPORT-RBAC-003: report:* has no fallback, wildcard, or legacy bypass", () => {
  for (const role of ROLES) {
    const legacyOnly = makeCtx({ role, permissions: ["report.view", "report.export"] });
    for (const code of REPORT_PERMISSIONS) {
      assert.equal(hasPermission(legacyOnly, code), false, `${role} legacy must not grant ${code}`);
    }
    const wildcard = makeCtx({ role, permissions: ["report:*"] });
    assert.equal(hasPermission(wildcard, "report:read"), false);
    assert.equal(hasPermission(makeCtx({ role, permissions: [] }), "report:read"), false);
  }
  const noMfa = makeCtx({ role: "ADMIN", permissions: [...REPORT_PERMISSIONS], mfaVerified: false });
  assert.equal(hasPermission(noMfa, "report:read"), false);
});

test("REPORT-RBAC-004: report permission migration SQL matches matrix and is idempotent", () => {
  const sql = readFileSync(
    "prisma/migrations/20261226000500_report_permissions/migration.sql",
    "utf8",
  );
  for (const code of REPORT_PERMISSIONS) {
    assert.ok(sql.includes(`('${code}'`), `migration defines ${code}`);
  }
  for (const role of ROLES) {
    for (const code of REPORT_PERMISSIONS) {
      const expectedGrant = REPORT_PERMISSION_MATRIX[role].includes(code);
      const pair = sql.includes(`('${role}', '${code}')`);
      assert.equal(pair, expectedGrant, `migration grant ${role}/${code}`);
    }
  }
  assert.ok(sql.includes("ON CONFLICT (\"code\") DO NOTHING"));
  assert.ok(sql.includes("ON CONFLICT (\"role_id\", \"permission_id\") DO NOTHING"));
  assert.ok(!/DELETEs+FROMs+"?permissions/i.test(sql));
});

test("REPORT-RBAC-005: report routes guard auth, no-store, and GET only", () => {
  const catalog = readFileSync("app/api/reports/route.ts", "utf8");
  const run = readFileSync("app/api/reports/[key]/route.ts", "utf8");
  const exp = readFileSync("app/api/reports/[key]/export/route.ts", "utf8");
  for (const src of [catalog, run, exp]) {
    assert.ok(src.includes("export async function GET"));
    assert.ok(!/export async function (POST|PUT|PATCH|DELETE)/.test(src));
    assert.ok(src.includes("guard(undefined, request)") || src.includes("guard("));
    assert.ok(src.includes("no-store"));
  }
  assert.ok(run.includes("await context.params"));
  assert.ok(exp.includes("await context.params"));
  assert.ok(exp.includes("report:export"));
});
