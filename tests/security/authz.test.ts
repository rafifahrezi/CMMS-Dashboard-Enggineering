import test from "node:test";
import assert from "node:assert/strict";

import type { AuthContext } from "../../lib/types/auth";
import {
  ALL_PERMISSION_CODES,
  ROLE_PERMISSIONS,
  ROLES,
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
  assert.ok(!ROLE_PERMISSIONS.ADMIN.includes("work_order.approve"));
  assert.ok(!ROLE_PERMISSIONS.ADMIN.includes("work_order.close"));
  assert.ok(!ROLE_PERMISSIONS.TECHNICIAN.includes("work_order.verify"));
  assert.ok(!ROLE_PERMISSIONS.TECHNICIAN.includes("work_order.close"));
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
  const supervisor = makeCtx({ role: "SUPERVISOR", userId: 50, buildingIds: [BUILDING_A] });
  const decision = canApprove(
    supervisor,
    { ...txBase, createdByUserId: 50, amount: 1_000_000 },
    POLICIES,
  );
  assert.deepEqual(decision, { allowed: false, reason: "CREATOR_CANNOT_APPROVE" });

  const other = canApprove(
    supervisor,
    { ...txBase, createdByUserId: 51, amount: 1_000_000 },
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

  // Supervisor cannot approve MEDIUM (CHIEF tier).
  assert.deepEqual(
    canApprove(supervisor, { ...txBase, amount: 6_000_000 }, POLICIES),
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
    permissions: [...admin.permissions, "work_order.close"],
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

test("AUTHZ-T21: only users with work_order.assign can assign", () => {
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
