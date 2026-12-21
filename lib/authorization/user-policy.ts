import type { AuthContext } from "@/lib/types/auth";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  BUILDING_SCOPED_ROLES,
  isRoleCode,
  type RoleCode,
} from "@/lib/authorization/permissions";

export type UserPolicyDecision = { allowed: true } | { allowed: false; reason: string };

export function canAssignRole(
  ctx: AuthContext | null | undefined,
  input: { targetUserId: number; newRoleCode: string },
): UserPolicyDecision {
  if (!ctx) return { allowed: false, reason: "UNAUTHENTICATED" };
  if (!hasPermission(ctx, "user.role.assign")) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  if (!isRoleCode(input.newRoleCode)) {
    return { allowed: false, reason: "INVALID_ROLE" };
  }
  // Privilege escalation guard: nobody can change their own role.
  if (input.targetUserId === ctx.userId) {
    return { allowed: false, reason: "SELF_ROLE_CHANGE_FORBIDDEN" };
  }
  return { allowed: true };
}

export function canAssignScope(
  ctx: AuthContext | null | undefined,
  input: {
    targetUserId: number;
    roleCode: RoleCode;
    buildingIds: number[];
    familyRestrictions: string[];
  },
): UserPolicyDecision {
  if (!ctx) return { allowed: false, reason: "UNAUTHENTICATED" };
  if (!hasPermission(ctx, "user.scope.assign")) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  if (input.targetUserId === ctx.userId) {
    return { allowed: false, reason: "SELF_SCOPE_CHANGE_FORBIDDEN" };
  }
  if (!isRoleCode(input.roleCode)) {
    return { allowed: false, reason: "INVALID_ROLE" };
  }
  if (
    input.buildingIds.some((id) => !Number.isInteger(id) || id <= 0) ||
    new Set(input.buildingIds).size !== input.buildingIds.length
  ) {
    return { allowed: false, reason: "INVALID_BUILDING_SCOPE" };
  }
  if (
    BUILDING_SCOPED_ROLES.includes(input.roleCode) &&
    input.buildingIds.length === 0
  ) {
    return { allowed: false, reason: "BUILDING_SCOPE_REQUIRED" };
  }
  if (
    input.familyRestrictions.some(
      (family) => family.trim().length === 0 || family.length > 120,
    ) ||
    new Set(input.familyRestrictions).size !== input.familyRestrictions.length
  ) {
    return { allowed: false, reason: "INVALID_FAMILY_SCOPE" };
  }
  return { allowed: true };
}

export function canDisableUser(
  ctx: AuthContext | null | undefined,
  input: { targetUserId: number; disable: boolean },
): UserPolicyDecision {
  if (!ctx) return { allowed: false, reason: "UNAUTHENTICATED" };
  if (!hasPermission(ctx, "user.disable")) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  if (input.targetUserId === ctx.userId) {
    return { allowed: false, reason: "SELF_DISABLE_FORBIDDEN" };
  }
  return { allowed: true };
}
