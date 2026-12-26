import { Prisma } from "@/generated/prisma/client";
import type { ApprovalStatus } from "@/generated/prisma/client";
import type { WoApprovalRole } from "@/lib/work-orders/rules";

export class ApprovalConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApprovalConfigError";
  }
}

export type ApprovalPolicy = {
  chiefAbove: Prisma.Decimal;
  bmAbove: Prisma.Decimal;
};

type Env = Record<string, string | undefined>;

function parseThreshold(name: string, env: Env): Prisma.Decimal {
  const raw = env[name]?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    throw new ApprovalConfigError(
      `${name} belum dikonfigurasi atau bukan bilangan bulat rupiah yang valid`,
    );
  }
  const value = new Prisma.Decimal(raw);
  if (value.lt(0)) {
    throw new ApprovalConfigError(`${name} harus bernilai >= 0`);
  }
  return value;
}

/** Reads thresholds from env only. No defaults. */
export function approvalPolicy(env: Env = process.env): ApprovalPolicy {
  const chiefAbove = parseThreshold("WO_APPROVAL_CHIEF_ABOVE", env);
  const bmAbove = parseThreshold("WO_APPROVAL_BM_ABOVE", env);
  if (!bmAbove.gt(chiefAbove)) {
    throw new ApprovalConfigError(
      "WO_APPROVAL_BM_ABOVE harus lebih besar dari WO_APPROVAL_CHIEF_ABOVE",
    );
  }
  return { chiefAbove, bmAbove };
}

export type RequiredRolesInput = {
  requiresShutdown: boolean;
  estimatedCost: Prisma.Decimal | string | number | null | undefined;
  actualCost: Prisma.Decimal | string | number | null | undefined;
};

function toDecimal(value: Prisma.Decimal | string | number | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) return new Prisma.Decimal(0);
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

/** Highest value between estimated and actual cost drives approvals. */
export function requiredRoles(wo: RequiredRolesInput): WoApprovalRole[] {
  const policy = approvalPolicy();
  const estimated = toDecimal(wo.estimatedCost);
  const actual = toDecimal(wo.actualCost);
  const cost = estimated.gt(actual) ? estimated : actual;

  const roles = new Set<WoApprovalRole>();
  if (wo.requiresShutdown) roles.add("BUILDING_MANAGER");
  if (cost.gt(policy.bmAbove)) {
    roles.add("BUILDING_MANAGER");
    roles.add("CHIEF");
  } else if (cost.gt(policy.chiefAbove)) {
    roles.add("CHIEF");
  }
  return (["BUILDING_MANAGER", "CHIEF"] as const).filter((role) => roles.has(role));
}

export type ApprovalRow = {
  requiredRole: string;
  status: ApprovalStatus;
};

export function missingApprovalRoles(
  required: readonly WoApprovalRole[],
  approvals: readonly ApprovalRow[],
): WoApprovalRole[] {
  return required.filter(
    (role) =>
      !approvals.some(
        (approval) =>
          approval.requiredRole === role && approval.status === "APPROVED",
      ),
  );
}

export function isSatisfied(
  wo: RequiredRolesInput,
  approvals: readonly ApprovalRow[],
): { satisfied: boolean; missing: WoApprovalRole[]; required: WoApprovalRole[] } {
  const required = requiredRoles(wo);
  const missing = missingApprovalRoles(required, approvals);
  return { satisfied: missing.length === 0, missing, required };
}

type ApprovalTx = Pick<Prisma.TransactionClient, "woApproval">;

/**
 * Creates PENDING rows for required roles that have no row yet and removes
 * PENDING rows that are no longer required. APPROVED/REJECTED rows are kept.
 */
export async function syncApprovals(
  tx: ApprovalTx,
  wo: RequiredRolesInput & { id: number },
): Promise<void> {
  const required = requiredRoles(wo);
  const existing = await tx.woApproval.findMany({
    where: { woId: wo.id },
    select: { id: true, requiredRole: true, status: true },
  });
  const stalePending = existing.filter(
    (row) =>
      row.status === "PENDING" &&
      !required.includes(row.requiredRole as WoApprovalRole),
  );
  if (stalePending.length > 0) {
    await tx.woApproval.deleteMany({
      where: { id: { in: stalePending.map((row) => row.id) }, status: "PENDING" },
    });
  }
  for (const role of required) {
    if (!existing.some((row) => row.requiredRole === role)) {
      try {
        await tx.woApproval.create({
          data: { woId: wo.id, requiredRole: role, status: "PENDING" },
        });
      } catch (error) {
        if (
          !(
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            (error as { code?: string }).code === "P2002"
          )
        ) {
          throw error;
        }
      }
    }
  }
}

/** Rejected rows return to PENDING when the planner revises cost/shutdown. */
export async function resetRejectedApprovals(
  tx: ApprovalTx,
  woId: number,
): Promise<void> {
  await tx.woApproval.updateMany({
    where: { woId, status: "REJECTED" },
    data: {
      status: "PENDING",
      decidedById: null,
      decidedAt: null,
      note: null,
    },
  });
}
