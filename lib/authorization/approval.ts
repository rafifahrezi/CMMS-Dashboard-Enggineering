import type { AuthContext } from "@/lib/types/auth";
import { canAccessBuilding, hasPermission } from "@/lib/authorization/access-control";
import { isRoleCode, type RoleCode } from "@/lib/authorization/permissions";

type DecimalLike = number | string | { toString(): string };

export type ApprovalPolicyInput = {
  code: string;
  module: string;
  transactionType?: string | null;
  riskLevel?: string | null;
  requiresShutdown: boolean;
  minAmount: DecimalLike;
  maxAmount?: DecimalLike | null;
  approverRoles: string[];
  priority: number;
  isActive: boolean;
};

export type ApprovalTransaction = {
  module: string;
  transactionType?: string | null;
  amount: number;
  riskLevel?: string | null;
  requiresShutdown?: boolean;
  createdByUserId: number;
  buildingId: number;
};

export type ApprovalRecord = {
  approverUserId: number;
  role: RoleCode;
};

export type PolicyMatch = {
  policy: ApprovalPolicyInput;
  requiredRoles: RoleCode[];
};

function toAmount(value: DecimalLike): number {
  return typeof value === "number" ? value : Number(value.toString());
}

/**
 * Select the highest-priority active policy matching a transaction.
 * Thresholds are never hardcoded here; they come from Master Data rows.
 */
export function evaluateApprovalPolicy(
  tx: ApprovalTransaction,
  policies: readonly ApprovalPolicyInput[],
): PolicyMatch | null {
  const shutdown = tx.requiresShutdown === true;
  const amount = tx.amount;
  if (!Number.isFinite(amount) || amount < 0) return null;

  const candidates = policies.filter((policy) => {
    if (!policy.isActive) return false;
    if (policy.module !== tx.module) return false;
    if (
      policy.transactionType &&
      policy.transactionType !== tx.transactionType
    ) {
      return false;
    }
    if (policy.riskLevel && policy.riskLevel !== tx.riskLevel) return false;
    if (policy.requiresShutdown && !shutdown) return false;
    const min = toAmount(policy.minAmount);
    const max =
      policy.maxAmount === null || policy.maxAmount === undefined
        ? null
        : toAmount(policy.maxAmount);
    if (amount < min) return false;
    if (max !== null && amount >= max) return false;
    if (!policy.approverRoles.every(isRoleCode)) return false;
    return true;
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.priority - a.priority);
  const policy = candidates[0]!;
  return {
    policy,
    requiredRoles: [...new Set(policy.approverRoles as RoleCode[])],
  };
}

export type ApprovalDecision =
  | {
      allowed: true;
      policyCode: string;
      requiredRoles: RoleCode[];
      remainingRoles: RoleCode[];
    }
  | { allowed: false; reason: string };

/**
 * Separation-of-duties + approval hierarchy check.
 * Creators never approve their own transactions except ADMIN (full override).
 */
export function canApprove(
  ctx: AuthContext | null | undefined,
  tx: ApprovalTransaction,
  policies: readonly ApprovalPolicyInput[],
  existingApprovals: readonly ApprovalRecord[] = [],
): ApprovalDecision {
  if (!ctx) return { allowed: false, reason: "UNAUTHENTICATED" };
  if (!ctx.mfaVerified) return { allowed: false, reason: "MFA_REQUIRED" };
  const isAdmin = ctx.role === "ADMIN";
  if (tx.createdByUserId === ctx.userId && !isAdmin) {
    return { allowed: false, reason: "CREATOR_CANNOT_APPROVE" };
  }
  if (!canAccessBuilding(ctx, tx.buildingId)) {
    return { allowed: false, reason: "FORBIDDEN_BUILDING" };
  }
  // Module-level RBAC must also allow the approval action.
  const approvalPermission =
    tx.module === "work_order" ? "wo:approve" : `${tx.module}.approve`;
  if (!hasPermission(ctx, approvalPermission)) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  const match = evaluateApprovalPolicy(tx, policies);
  if (!match) return { allowed: false, reason: "NO_APPROVAL_POLICY" };
  if (!isAdmin && !match.requiredRoles.includes(ctx.role)) {
    return { allowed: false, reason: "ROLE_NOT_APPROVER" };
  }
  if (existingApprovals.some((a) => a.approverUserId === ctx.userId)) {
    return { allowed: false, reason: "ALREADY_APPROVED" };
  }
  if (!isAdmin && existingApprovals.some((a) => a.role === ctx.role)) {
    return { allowed: false, reason: "ROLE_ALREADY_APPROVED" };
  }
  const remainingRoles = match.requiredRoles.filter(
    (role) => !existingApprovals.some((a) => a.role === role),
  );
  return {
    allowed: true,
    policyCode: match.policy.code,
    requiredRoles: match.requiredRoles,
    remainingRoles: isAdmin
      ? remainingRoles
      : remainingRoles.filter((role) => role !== ctx.role),
  };
}

/** True only when every required role (except creator's own role assignment void) has approved. */
export function isApprovalComplete(
  requiredRoles: readonly RoleCode[],
  approvals: readonly ApprovalRecord[],
  creatorUserId: number,
): boolean {
  const valid = approvals.filter((a) => a.approverUserId !== creatorUserId);
  return requiredRoles.every((role) =>
    valid.some((approval) => approval.role === role),
  );
}
