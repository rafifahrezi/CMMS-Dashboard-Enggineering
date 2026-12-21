import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  generateTemporaryPassword,
  hashPassword,
  validatePasswordPolicy,
} from "@/lib/auth/password";
import { revokeAllUserSessionsTx } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  BUILDING_SCOPED_ROLES,
  GLOBAL_SCOPE_ROLES,
  isRoleCode,
  type RoleCode,
} from "@/lib/authorization/permissions";
import {
  canAssignRole,
  canAssignScope,
  canDisableUser,
} from "@/lib/authorization/user-policy";
import {
  recordAudit,
  recordSecurityEvent,
  type AuditInput,
} from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import {
  USER_PAGE_SIZE,
  userListWhere,
  userOrderBy,
  userScopeWhere,
  type UserListFilters,
} from "@/lib/users/where";
import type { AuthContext } from "@/lib/types/auth";

type ServiceResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; code: string; message?: string };

type Meta = Partial<AuditMeta> | undefined;

function metaFields(meta: Meta) {
  return {
    requestId: meta?.requestId ?? null,
    ipAddress: meta?.ipAddress ?? null,
    userAgent: meta?.userAgent ?? null,
  };
}

const userSafeSelect = {
  id: true,
  employeeCode: true,
  name: true,
  email: true,
  username: true,
  isActive: true,
  isLocked: true,
  lockedUntil: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, code: true, name: true } },
  buildings: {
    select: {
      buildingId: true,
      building: { select: { buildingCode: true, buildingName: true } },
    },
  },
  families: { select: { equipmentFamily: true } },
  mfa: { select: { enabledAt: true } },
} as const;

type SafeUserRow = Prisma.UserGetPayload<{ select: typeof userSafeSelect }>;

export type SafeUser = {
  id: number;
  employeeCode: string;
  name: string;
  email: string;
  username: string;
  isActive: boolean;
  isLocked: boolean;
  lockedUntil: Date | null;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  role: { id: number; code: string; name: string };
  buildingIds: number[];
  buildings: { id: number; code: string; name: string }[];
  familyRestrictions: string[];
  mfaEnabled: boolean;
};

function toSafeUser(user: SafeUserRow): SafeUser {
  return {
    id: user.id,
    employeeCode: user.employeeCode,
    name: user.name,
    email: user.email,
    username: user.username,
    isActive: user.isActive,
    isLocked: user.isLocked,
    lockedUntil: user.lockedUntil,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    role: user.role,
    buildingIds: user.buildings.map((b) => b.buildingId),
    buildings: user.buildings.map((b) => ({
      id: b.buildingId,
      code: b.building.buildingCode,
      name: b.building.buildingName,
    })),
    familyRestrictions: user.families.map((f) => f.equipmentFamily),
    mfaEnabled: user.mfa?.enabledAt != null,
  };
}

function isSerializationError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2034"
  );
}

/**
 * Serializable transaction with one retry for write conflicts (P2034).
 * Returns null when the conflict persists so callers can return 409.
 */
async function runSerializable<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (attempt === 0 && isSerializationError(error)) continue;
      if (isSerializationError(error)) return null;
      throw error;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function listUsers(
  ctx: AuthContext,
  rawFilters: Partial<UserListFilters> = {},
): Promise<
  ServiceResult<{
    users: SafeUser[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!hasPermission(ctx, "user.view")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  const filters: UserListFilters = {
    sort: rawFilters.sort ?? "name",
    order: rawFilters.order ?? "asc",
    page: rawFilters.page ?? 1,
    pageSize: Math.min(rawFilters.pageSize ?? USER_PAGE_SIZE, 100),
    q: rawFilters.q,
    role: rawFilters.role,
    status: rawFilters.status,
    buildingId: rawFilters.buildingId,
  };
  const where = userListWhere(ctx, filters);
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: userOrderBy(filters),
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: userSafeSelect,
    }),
    prisma.user.count({ where }),
  ]);
  return {
    ok: true,
    users: users.map(toSafeUser),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

export async function getUser(
  ctx: AuthContext,
  targetUserId: number,
  meta?: Meta,
): Promise<ServiceResult<{ user: SafeUser }>> {
  if (!hasPermission(ctx, "user.view")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  const user = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: userSafeSelect,
  });
  if (!user) {
    await recordAudit({
      actorUserId: ctx.userId,
      action: "user.access.denied",
      module: "security",
      entityType: "User",
      entityId: targetUserId,
      newValues: { scope: "out_of_scope_or_missing" },
      result: "DENIED",
      ...metaFields(meta),
    });
    return { ok: false, code: "NOT_FOUND" };
  }
  return { ok: true, user: toSafeUser(user) };
}

export async function getRolePermissionMatrix(ctx: AuthContext): Promise<
  ServiceResult<{
    roles: {
      id: number;
      code: string;
      name: string;
      description: string | null;
      isSystem: boolean;
      permissions: string[];
      globalScope: boolean;
      requiresMfa: boolean;
      requiresBuilding: boolean;
    }[];
  }>
> {
  if (!hasPermission(ctx, "user.view")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  const roles = await prisma.role.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      isSystem: true,
      permissions: {
        select: { permission: { select: { code: true } } },
        orderBy: { permission: { code: "asc" } },
      },
    },
  });
  return {
    ok: true,
    roles: roles.map((role) => {
      const code = isRoleCode(role.code) ? (role.code as RoleCode) : null;
      return {
        id: role.id,
        code: role.code,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        permissions: role.permissions.map((rp) => rp.permission.code),
        globalScope: code ? GLOBAL_SCOPE_ROLES.includes(code) : false,
        requiresMfa: code ? ["ADMIN", "CHIEF"].includes(code) : false,
        requiresBuilding: code ? BUILDING_SCOPED_ROLES.includes(code) : false,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Create / profile
// ---------------------------------------------------------------------------

export async function createUser(
  ctx: AuthContext,
  input: {
    employeeCode: string;
    name: string;
    email: string;
    username: string;
    roleCode: string;
    password?: string;
    buildingIds?: number[];
    familyRestrictions?: string[];
  },
  meta?: Meta,
): Promise<ServiceResult<{ user: { id: number }; temporaryPassword?: string }>> {
  if (!hasPermission(ctx, "user.create")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (!isRoleCode(input.roleCode)) return { ok: false, code: "INVALID_ROLE" };
  const roleCode = input.roleCode;
  const buildingIds = [...new Set(input.buildingIds ?? [])];
  const familyRestrictions = [...new Set(input.familyRestrictions ?? [])];

  // New users are never the actor, so targetUserId 0 keeps the self checks inactive.
  const roleCheck = canAssignRole(ctx, {
    targetUserId: 0,
    newRoleCode: roleCode,
  });
  if (!roleCheck.allowed) {
    return { ok: false, code: roleCheck.reason };
  }
  const scopeCheck = canAssignScope(ctx, {
    targetUserId: 0,
    roleCode,
    buildingIds,
    familyRestrictions,
  });
  if (!scopeCheck.allowed) {
    return { ok: false, code: scopeCheck.reason };
  }

  let temporaryPassword: string | undefined;
  let password: string;
  if (input.password) {
    const policyError = validatePasswordPolicy(input.password);
    if (policyError) {
      return { ok: false, code: "WEAK_PASSWORD", message: policyError };
    }
    password = input.password;
  } else {
    temporaryPassword = generateTemporaryPassword();
    password = temporaryPassword;
  }

  const email = input.email.trim().toLowerCase();
  const username = input.username.trim().toLowerCase();
  const employeeCode = input.employeeCode.trim();

  const exists = await prisma.user.findFirst({
    where: {
      OR: [{ email }, { username }, { employeeCode }],
    },
    select: { id: true },
  });
  if (exists) return { ok: false, code: "DUPLICATE_USER" };

  if (buildingIds.length > 0) {
    const count = await prisma.building.count({
      where: { id: { in: buildingIds } },
    });
    if (count !== buildingIds.length) {
      return { ok: false, code: "INVALID_BUILDING_SCOPE" };
    }
  }

  const role = await prisma.role.findUnique({
    where: { code: roleCode },
    select: { id: true },
  });
  if (!role) return { ok: false, code: "ROLE_NOT_SEEDED" };

  const passwordHash = await hashPassword(password);
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        employeeCode,
        name: input.name.trim(),
        email,
        username,
        roleId: role.id,
        mustChangePassword: temporaryPassword !== undefined,
        credential: { create: { passwordHash } },
        ...(buildingIds.length > 0
          ? {
              buildings: {
                create: buildingIds.map((buildingId) => ({ buildingId })),
              },
            }
          : {}),
        ...(familyRestrictions.length > 0
          ? {
              families: {
                create: familyRestrictions.map((equipmentFamily) => ({
                  equipmentFamily,
                })),
              },
            }
          : {}),
      },
      select: { id: true },
    });
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: "user.create",
        module: "user",
        entityType: "User",
        entityId: user.id,
        newValues: {
          employeeCode,
          name: input.name.trim(),
          email,
          username,
          roleCode,
          buildingIds,
          familyRestrictions,
          mustChangePassword: temporaryPassword !== undefined,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return user;
  });

  return {
    ok: true,
    user: created,
    ...(temporaryPassword ? { temporaryPassword } : {}),
  };
}

export async function updateUserProfile(
  ctx: AuthContext,
  targetUserId: number,
  input: { name?: string; email?: string },
  meta?: Meta,
): Promise<ServiceResult<{ user: SafeUser }>> {
  if (!hasPermission(ctx, "user.update")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (targetUserId === ctx.userId && input.email !== undefined) {
    return { ok: false, code: "SELF_EMAIL_CHANGE_FORBIDDEN" };
  }
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: { id: true, name: true, email: true },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };

  const name = input.name?.trim();
  const email = input.email?.trim().toLowerCase();
  if (email && email !== target.email) {
    const duplicate = await prisma.user.findFirst({
      where: { email, id: { not: targetUserId } },
      select: { id: true },
    });
    if (duplicate) return { ok: false, code: "DUPLICATE_USER" };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: targetUserId },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(email !== undefined ? { email } : {}),
      },
      select: userSafeSelect,
    });
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: "user.profile.update",
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        oldValues: { name: target.name, email: target.email },
        newValues: {
          ...(name !== undefined ? { name } : {}),
          ...(email !== undefined ? { email } : {}),
        },
        ...metaFields(meta),
      },
      tx,
    );
    return user;
  });

  return { ok: true, user: toSafeUser(updated) };
}

export async function updateOwnProfile(
  ctx: AuthContext,
  input: { name: string },
  meta?: Meta,
): Promise<ServiceResult<{ name: string }>> {
  const name = input.name.trim();
  if (name.length === 0 || name.length > 100) {
    return { ok: false, code: "INVALID_INPUT" };
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: ctx.userId }, data: { name } });
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: "user.profile.update",
        module: "user",
        entityType: "User",
        entityId: ctx.userId,
        oldValues: { name: ctx.name },
        newValues: { name },
        ...metaFields(meta),
      },
      tx,
    );
  });
  return { ok: true, name };
}

// ---------------------------------------------------------------------------
// Access (role + scope) — atomic
// ---------------------------------------------------------------------------

type TargetForAccess = {
  id: number;
  name: string;
  role: { code: string };
  buildings: { buildingId: number }[];
  families: { equipmentFamily: string }[];
};

async function countOtherActiveAdmins(
  tx: Prisma.TransactionClient,
  excludeUserId: number,
): Promise<number> {
  return tx.user.count({
    where: {
      role: { code: "ADMIN" },
      isActive: true,
      id: { not: excludeUserId },
    },
  });
}

type AccessAuditMode = "access" | "role" | "scope";

const ACCESS_AUDIT_ACTION: Record<AccessAuditMode, string> = {
  access: "user.access.update",
  role: "user.role.assign",
  scope: "user.scope.assign",
};

async function applyUserAccess(
  ctx: AuthContext,
  targetUserId: number,
  input: {
    roleCode: string;
    buildingIds: number[];
    familyRestrictions?: string[];
    reason?: string;
  },
  meta: Meta,
  auditMode: AccessAuditMode,
): Promise<ServiceResult> {
  const requiredPermission =
    auditMode === "scope" ? "user.scope.assign" : "user.role.assign";
  if (!hasPermission(ctx, requiredPermission)) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (targetUserId === ctx.userId) {
    return {
      ok: false,
      code:
        auditMode === "scope"
          ? "SELF_SCOPE_CHANGE_FORBIDDEN"
          : "SELF_ROLE_CHANGE_FORBIDDEN",
    };
  }
  if (!isRoleCode(input.roleCode)) return { ok: false, code: "INVALID_ROLE" };
  const newRoleCode = input.roleCode;
  const buildingIds = [...new Set(input.buildingIds)];
  const familyRestrictions = [...new Set(input.familyRestrictions ?? [])];

  if (auditMode !== "scope") {
    const roleCheck = canAssignRole(ctx, {
      targetUserId,
      newRoleCode,
    });
    if (!roleCheck.allowed) return { ok: false, code: roleCheck.reason };
  }
  const scopeCheck = canAssignScope(ctx, {
    targetUserId,
    roleCode: newRoleCode,
    buildingIds,
    familyRestrictions,
  });
  if (!scopeCheck.allowed) return { ok: false, code: scopeCheck.reason };

  if (buildingIds.length > 0) {
    const count = await prisma.building.count({
      where: { id: { in: buildingIds } },
    });
    if (count !== buildingIds.length) {
      return { ok: false, code: "INVALID_BUILDING_SCOPE" };
    }
  }

  const role = await prisma.role.findUnique({
    where: { code: newRoleCode },
    select: { id: true },
  });
  if (!role) return { ok: false, code: "ROLE_NOT_SEEDED" };

  const result = await runSerializable(async (tx) => {
    const target: TargetForAccess | null = await tx.user.findFirst({
      where: { id: targetUserId, ...userScopeWhere(ctx) },
      select: {
        id: true,
        name: true,
        role: { select: { code: true } },
        buildings: { select: { buildingId: true } },
        families: { select: { equipmentFamily: true } },
      },
    });
    if (!target) return { ok: false as const, code: "NOT_FOUND" };

    if (target.role.code === "ADMIN" && newRoleCode !== "ADMIN") {
      const remaining = await countOtherActiveAdmins(tx, targetUserId);
      if (remaining === 0) {
        return { ok: false as const, code: "LAST_ADMIN_FORBIDDEN" };
      }
    }

    // Global roles never keep building rows; scoped roles store their assignment.
    const nextBuildings = GLOBAL_SCOPE_ROLES.includes(newRoleCode)
      ? []
      : buildingIds;

    await tx.user.update({
      where: { id: targetUserId },
      data: { roleId: role.id },
    });
    await tx.userBuilding.deleteMany({ where: { userId: targetUserId } });
    await tx.userFamily.deleteMany({ where: { userId: targetUserId } });
    if (nextBuildings.length > 0) {
      await tx.userBuilding.createMany({
        data: nextBuildings.map((buildingId) => ({
          userId: targetUserId,
          buildingId,
        })),
      });
    }
    if (familyRestrictions.length > 0) {
      await tx.userFamily.createMany({
        data: familyRestrictions.map((equipmentFamily) => ({
          userId: targetUserId,
          equipmentFamily,
        })),
      });
    }

    const oldAccess = {
      roleCode: target.role.code,
      buildingIds: target.buildings.map((b) => b.buildingId),
      familyRestrictions: target.families.map((f) => f.equipmentFamily),
    };
    const newAccess = {
      roleCode: newRoleCode,
      buildingIds: nextBuildings,
      familyRestrictions,
    };
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: ACCESS_AUDIT_ACTION[auditMode],
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        // Legacy role/scope endpoints keep their historical audit shape.
        oldValues:
          auditMode === "role"
            ? { roleCode: oldAccess.roleCode }
            : auditMode === "scope"
              ? {
                  buildingIds: oldAccess.buildingIds,
                  familyRestrictions: oldAccess.familyRestrictions,
                }
              : oldAccess,
        newValues:
          auditMode === "role"
            ? { roleCode: newAccess.roleCode }
            : auditMode === "scope"
              ? {
                  buildingIds: newAccess.buildingIds,
                  familyRestrictions: newAccess.familyRestrictions,
                }
              : newAccess,
        reason: input.reason ?? null,
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const };
  });

  if (result === null) return { ok: false, code: "CONFLICT" };
  return result;
}

export function updateUserAccess(
  ctx: AuthContext,
  targetUserId: number,
  input: {
    roleCode: string;
    buildingIds: number[];
    familyRestrictions?: string[];
    reason?: string;
  },
  meta?: Meta,
): Promise<ServiceResult> {
  return applyUserAccess(ctx, targetUserId, input, meta, "access");
}

export async function assignUserRole(
  ctx: AuthContext,
  targetUserId: number,
  newRoleCode: string,
  meta?: Meta,
): Promise<ServiceResult> {
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: {
      id: true,
      role: { select: { code: true } },
      buildings: { select: { buildingId: true } },
      families: { select: { equipmentFamily: true } },
    },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };
  return applyUserAccess(
    ctx,
    targetUserId,
    {
      roleCode: newRoleCode,
      buildingIds: target.buildings.map((b) => b.buildingId),
      familyRestrictions: target.families.map((f) => f.equipmentFamily),
    },
    meta,
    "role",
  );
}

export async function assignUserScope(
  ctx: AuthContext,
  targetUserId: number,
  input: { buildingIds: number[]; familyRestrictions?: string[] },
  meta?: Meta,
): Promise<ServiceResult> {
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: { role: { select: { code: true } } },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };
  if (!isRoleCode(target.role.code)) {
    return { ok: false, code: "INVALID_ROLE" };
  }
  return applyUserAccess(
    ctx,
    targetUserId,
    {
      roleCode: target.role.code,
      buildingIds: input.buildingIds,
      familyRestrictions: input.familyRestrictions,
    },
    meta,
    "scope",
  );
}

// ---------------------------------------------------------------------------
// Status: activate / deactivate / lock / unlock
// ---------------------------------------------------------------------------

export async function setUserActive(
  ctx: AuthContext,
  targetUserId: number,
  isActive: boolean,
  options: { reason?: string; meta?: Meta } = {},
): Promise<ServiceResult> {
  if (targetUserId === ctx.userId && !isActive) {
    return { ok: false, code: "SELF_DISABLE_FORBIDDEN" };
  }
  const decision = canDisableUser(ctx, { targetUserId, disable: !isActive });
  if (!decision.allowed) return { ok: false, code: decision.reason };

  const result = await runSerializable(async (tx) => {
    const target = await tx.user.findFirst({
      where: { id: targetUserId, ...userScopeWhere(ctx) },
      select: { id: true, isActive: true, role: { select: { code: true } } },
    });
    if (!target) return { ok: false as const, code: "NOT_FOUND" };

    if (target.role.code === "ADMIN" && !isActive) {
      const remaining = await countOtherActiveAdmins(tx, targetUserId);
      if (remaining === 0) {
        return { ok: false as const, code: "LAST_ADMIN_FORBIDDEN" };
      }
    }

    await tx.user.update({
      where: { id: targetUserId },
      data: isActive
        ? {
            isActive: true,
            isLocked: false,
            lockedUntil: null,
            failedLoginAttempts: 0,
          }
        : { isActive: false },
    });

    let revokedSessions = 0;
    if (!isActive) {
      revokedSessions = await revokeAllUserSessionsTx(tx, targetUserId, {
        eventType: "ACCOUNT_DISABLED",
      });
    }

    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: isActive ? "user.activate" : "user.disable",
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        oldValues: { isActive: target.isActive },
        newValues: { isActive, revokedSessions },
        reason: options.reason ?? null,
        ...metaFields(options.meta),
      },
      tx,
    );
    return { ok: true as const };
  });

  if (result === null) return { ok: false, code: "CONFLICT" };
  return result;
}

export async function setUserLocked(
  ctx: AuthContext,
  targetUserId: number,
  isLocked: boolean,
  options: { reason?: string; meta?: Meta } = {},
): Promise<ServiceResult> {
  if (targetUserId === ctx.userId) {
    return { ok: false, code: "SELF_LOCK_FORBIDDEN" };
  }
  const decision = canDisableUser(ctx, { targetUserId, disable: isLocked });
  if (!decision.allowed) return { ok: false, code: decision.reason };

  const result = await runSerializable(async (tx) => {
    const target = await tx.user.findFirst({
      where: { id: targetUserId, ...userScopeWhere(ctx) },
      select: { id: true, isLocked: true },
    });
    if (!target) return { ok: false as const, code: "NOT_FOUND" };

    await tx.user.update({
      where: { id: targetUserId },
      data: isLocked
        ? { isLocked: true }
        : { isLocked: false, lockedUntil: null, failedLoginAttempts: 0 },
    });

    let revokedSessions = 0;
    if (isLocked) {
      revokedSessions = await revokeAllUserSessionsTx(tx, targetUserId, {
        eventType: "ACCOUNT_LOCKED",
      });
      await recordSecurityEvent(
        {
          userId: targetUserId,
          eventType: "ACCOUNT_LOCKED_BY_ADMIN",
          severity: "WARNING",
          metadata: { actorUserId: ctx.userId },
        },
        tx,
      );
    }

    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: isLocked ? "user.lock" : "user.unlock",
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        oldValues: { isLocked: target.isLocked },
        newValues: { isLocked, revokedSessions },
        reason: options.reason ?? null,
        ...metaFields(options.meta),
      },
      tx,
    );
    return { ok: true as const };
  });

  if (result === null) return { ok: false, code: "CONFLICT" };
  return result;
}

// ---------------------------------------------------------------------------
// Administrative password reset / sessions / scope removal
// ---------------------------------------------------------------------------

export async function resetUserPassword(
  ctx: AuthContext,
  targetUserId: number,
  options: { reason?: string; meta?: Meta } = {},
): Promise<ServiceResult<{ temporaryPassword: string; revokedSessions: number }>> {
  if (!hasPermission(ctx, "user.disable")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (targetUserId === ctx.userId) {
    return { ok: false, code: "SELF_PASSWORD_RESET_FORBIDDEN" };
  }
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: { id: true, isActive: true },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const result = await runSerializable(async (tx) => {
    await tx.userCredential.upsert({
      where: { userId: targetUserId },
      update: { passwordHash, passwordChangedAt: new Date() },
      create: { userId: targetUserId, passwordHash },
    });
    await tx.user.update({
      where: { id: targetUserId },
      data: {
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        isLocked: false,
      },
    });
    const revokedSessions = await revokeAllUserSessionsTx(tx, targetUserId, {
      eventType: "PASSWORD_RESET_BY_ADMIN",
    });
    await recordSecurityEvent(
      {
        userId: targetUserId,
        eventType: "PASSWORD_RESET_BY_ADMIN",
        severity: "WARNING",
        metadata: { actorUserId: ctx.userId, revokedSessions },
      },
      tx,
    );
    // Never write the temporary password to the audit trail.
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: "user.password.reset.admin",
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        oldValues: { mustChangePassword: true },
        newValues: { mustChangePassword: true, revokedSessions },
        reason: options.reason ?? null,
        ...metaFields(options.meta),
      },
      tx,
    );
    return { ok: true as const, revokedSessions };
  });

  if (result === null) return { ok: false, code: "CONFLICT" };
  return { ok: true, temporaryPassword, revokedSessions: result.revokedSessions };
}

export async function revokeUserSessions(
  ctx: AuthContext,
  targetUserId: number,
  options: { reason?: string; meta?: Meta } = {},
): Promise<ServiceResult<{ revokedSessions: number }>> {
  if (!hasPermission(ctx, "user.session.revoke")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (targetUserId === ctx.userId) {
    return { ok: false, code: "SELF_SESSION_REVOKE_FORBIDDEN" };
  }
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: { id: true },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };

  const revokedSessions = await prisma.$transaction(async (tx) => {
    const count = await revokeAllUserSessionsTx(tx, targetUserId, {
      eventType: "REVOKED_BY_ADMIN",
    });
    await recordSecurityEvent(
      {
        userId: targetUserId,
        eventType: "SESSIONS_REVOKED_BY_ADMIN",
        severity: "WARNING",
        metadata: { actorUserId: ctx.userId, count },
      },
      tx,
    );
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: "user.sessions.revoke",
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        newValues: { revokedSessions: count },
        reason: options.reason ?? null,
        ...metaFields(options.meta),
      },
      tx,
    );
    return count;
  });

  return { ok: true, revokedSessions };
}

export async function removeUserBuilding(
  ctx: AuthContext,
  targetUserId: number,
  buildingId: number,
  options: { reason?: string; meta?: Meta } = {},
): Promise<ServiceResult> {
  if (!hasPermission(ctx, "user.scope.assign")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (targetUserId === ctx.userId) {
    return { ok: false, code: "SELF_SCOPE_CHANGE_FORBIDDEN" };
  }
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: {
      id: true,
      role: { select: { code: true } },
      buildings: { select: { buildingId: true } },
    },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };
  if (!target.buildings.some((b) => b.buildingId === buildingId)) {
    return { ok: false, code: "NOT_FOUND" };
  }
  const remaining = target.buildings
    .map((b) => b.buildingId)
    .filter((id) => id !== buildingId);
  if (
    isRoleCode(target.role.code) &&
    BUILDING_SCOPED_ROLES.includes(target.role.code) &&
    remaining.length === 0
  ) {
    return { ok: false, code: "BUILDING_SCOPE_REQUIRED" };
  }

  const result = await runSerializable(async (tx) => {
    const fresh = await tx.userBuilding.findMany({
      where: { userId: targetUserId },
      select: { buildingId: true },
    });
    const freshRemaining = fresh
      .map((b) => b.buildingId)
      .filter((id) => id !== buildingId);
    if (
      isRoleCode(target.role.code) &&
      BUILDING_SCOPED_ROLES.includes(target.role.code) &&
      freshRemaining.length === 0
    ) {
      return { ok: false as const, code: "BUILDING_SCOPE_REQUIRED" };
    }
    await tx.userBuilding.deleteMany({
      where: { userId: targetUserId, buildingId },
    });
    await recordAudit(
      {
        actorUserId: ctx.userId,
        action: "user.building.remove",
        module: "user",
        entityType: "User",
        entityId: targetUserId,
        oldValues: {
          buildingIds: fresh.map((b) => b.buildingId),
        },
        newValues: { buildingIds: freshRemaining },
        reason: options.reason ?? null,
        ...metaFields(options.meta),
      },
      tx,
    );
    return { ok: true as const };
  });
  if (result === null) return { ok: false, code: "CONFLICT" };
  return result;
}

// ---------------------------------------------------------------------------
// Audit read (per user and global)
// ---------------------------------------------------------------------------

const auditSelect = {
  id: true,
  actorUserId: true,
  action: true,
  module: true,
  entityType: true,
  entityId: true,
  oldValues: true,
  newValues: true,
  reason: true,
  result: true,
  requestId: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
  actor: { select: { id: true, name: true, email: true } },
} as const;

export async function listUserAudit(
  ctx: AuthContext,
  targetUserId: number,
  options: { page?: number; pageSize?: number } = {},
): Promise<
  ServiceResult<{
    logs: Prisma.AuditLogGetPayload<{ select: typeof auditSelect }>[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!hasPermission(ctx, "audit.view")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, ...userScopeWhere(ctx) },
    select: { id: true },
  });
  if (!target) return { ok: false, code: "NOT_FOUND" };

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(Math.max(1, options.pageSize ?? 20), 100);
  const where: Prisma.AuditLogWhereInput = {
    OR: [
      { entityType: "User", entityId: String(targetUserId) },
      { actorUserId: targetUserId },
    ],
  };
  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: auditSelect,
    }),
    prisma.auditLog.count({ where }),
  ]);
  return { ok: true, logs, total, page, pageSize };
}

export async function listAuditLogs(
  ctx: AuthContext,
  options: {
    actorUserId?: number;
    action?: string;
    entityType?: string;
    from?: Date;
    to?: Date;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<
  ServiceResult<{
    logs: Prisma.AuditLogGetPayload<{ select: typeof auditSelect }>[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!hasPermission(ctx, "audit.view")) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (options.from && options.to) {
    if (options.from.getTime() > options.to.getTime()) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    if (options.to.getTime() - options.from.getTime() > 90 * 24 * 60 * 60 * 1000) {
      return { ok: false, code: "INVALID_INPUT" };
    }
  }
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(Math.max(1, options.pageSize ?? 20), 100);
  const where: Prisma.AuditLogWhereInput = {
    ...(options.actorUserId !== undefined
      ? { actorUserId: options.actorUserId }
      : {}),
    ...(options.action ? { action: options.action } : {}),
    ...(options.entityType ? { entityType: options.entityType } : {}),
    ...(options.from || options.to
      ? {
          createdAt: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.to ? { lte: options.to } : {}),
          },
        }
      : {}),
  };
  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: auditSelect,
    }),
    prisma.auditLog.count({ where }),
  ]);
  return { ok: true, logs, total, page, pageSize };
}

export type { AuditInput };
