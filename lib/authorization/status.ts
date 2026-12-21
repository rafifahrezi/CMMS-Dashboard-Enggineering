import type { AuthContext } from "@/lib/types/auth";
import {
  canAccessBuilding,
  hasPermission,
} from "@/lib/authorization/access-control";

export const WORK_ORDER_STATUSES = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "WAITING_PART",
  "DONE",
  "VERIFIED",
  "CLOSED",
] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

type TransitionRule = {
  permission: string;
  requiresAssignee?: boolean;
};

const TRANSITIONS: Record<
  Exclude<WorkOrderStatus, "CLOSED">,
  Partial<Record<WorkOrderStatus, TransitionRule>>
> = {
  OPEN: {
    ASSIGNED: { permission: "work_order.assign" },
  },
  ASSIGNED: {
    IN_PROGRESS: { permission: "work_order.execute", requiresAssignee: true },
  },
  IN_PROGRESS: {
    WAITING_PART: {
      permission: "work_order.execute",
      requiresAssignee: true,
    },
    DONE: { permission: "work_order.execute", requiresAssignee: true },
  },
  WAITING_PART: {
    IN_PROGRESS: {
      permission: "work_order.execute",
      requiresAssignee: true,
    },
  },
  DONE: {
    VERIFIED: { permission: "work_order.verify" },
  },
  VERIFIED: {
    CLOSED: { permission: "work_order.close" },
  },
};

export type TransitionInput = {
  from: WorkOrderStatus;
  to: WorkOrderStatus;
  buildingId: number;
  assignedToUserId?: number | null;
  reason?: string;
};

export type TransitionDecision =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Validate work-order status transitions against RBAC, scope, assignment,
 * and closed-record protection. Centralized so every module shares one policy.
 */
export function canTransitionWorkOrder(
  ctx: AuthContext | null | undefined,
  input: TransitionInput,
): TransitionDecision {
  if (!ctx) return { allowed: false, reason: "UNAUTHENTICATED" };
  if (!ctx.mfaVerified) return { allowed: false, reason: "MFA_REQUIRED" };
  if (!canAccessBuilding(ctx, input.buildingId)) {
    return { allowed: false, reason: "FORBIDDEN_BUILDING" };
  }

  if (input.from === "CLOSED") {
    if (!hasPermission(ctx, "work_order.correct")) {
      return { allowed: false, reason: "CLOSED_WORK_ORDER_IMMUTABLE" };
    }
    if (!input.reason || input.reason.trim().length === 0) {
      return { allowed: false, reason: "CORRECTION_REASON_REQUIRED" };
    }
    return { allowed: true };
  }

  const rule = TRANSITIONS[input.from]?.[input.to];
  if (!rule) return { allowed: false, reason: "INVALID_STATUS_TRANSITION" };
  if (!hasPermission(ctx, rule.permission)) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  if (ctx.role === "ADMIN") {
    return { allowed: false, reason: "ADMIN_CANNOT_EXECUTE_OPERATIONS" };
  }
  if (ctx.role === "TECHNICIAN" && input.to === "CLOSED") {
    return { allowed: false, reason: "TECHNICIAN_CANNOT_CLOSE" };
  }
  if (rule.requiresAssignee) {
    if (
      input.assignedToUserId === null ||
      input.assignedToUserId === undefined ||
      input.assignedToUserId !== ctx.userId
    ) {
      return { allowed: false, reason: "NOT_ASSIGNED_TECHNICIAN" };
    }
  }
  return { allowed: true };
}

/** Closed work orders are immutable except for authorized, reasoned correction. */
export function canModifyClosedWorkOrder(
  ctx: AuthContext | null | undefined,
  reason: string | null | undefined,
): TransitionDecision {
  if (!ctx) return { allowed: false, reason: "UNAUTHENTICATED" };
  if (!hasPermission(ctx, "work_order.correct")) {
    return { allowed: false, reason: "CLOSED_WORK_ORDER_IMMUTABLE" };
  }
  if (!reason || reason.trim().length === 0) {
    return { allowed: false, reason: "CORRECTION_REASON_REQUIRED" };
  }
  return { allowed: true };
}
