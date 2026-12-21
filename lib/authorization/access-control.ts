import type { AuthContext } from "@/lib/types/auth";

export class AuthorizationError extends Error {
  status: number;
  code: string;

  constructor(code: string, status = 403, message?: string) {
    super(message ?? code);
    this.name = "AuthorizationError";
    this.code = code;
    this.status = status;
  }
}

/** Default deny: missing context or missing permission => false. */
export function hasPermission(
  ctx: AuthContext | null | undefined,
  permission: string,
): boolean {
  if (!ctx) return false;
  if (!ctx.mfaVerified) return false;
  return ctx.permissions.includes(permission);
}

export function requirePermission(
  ctx: AuthContext | null | undefined,
  permission: string,
): void {
  if (!ctx) throw new AuthorizationError("UNAUTHENTICATED", 401);
  if (!hasPermission(ctx, permission)) {
    throw new AuthorizationError("FORBIDDEN", 403);
  }
}

export function isGlobalScope(ctx: AuthContext): boolean {
  return ctx.globalBuildingScope;
}

export function canAccessBuilding(
  ctx: AuthContext | null | undefined,
  buildingId: number,
): boolean {
  if (!ctx) return false;
  if (isGlobalScope(ctx)) return true;
  return ctx.buildingIds.includes(buildingId);
}

export function requireBuildingAccess(
  ctx: AuthContext | null | undefined,
  buildingId: number,
): void {
  if (!ctx) throw new AuthorizationError("UNAUTHENTICATED", 401);
  if (!canAccessBuilding(ctx, buildingId)) {
    throw new AuthorizationError("FORBIDDEN_BUILDING", 403);
  }
}

export function canAccessFamily(
  ctx: AuthContext | null | undefined,
  equipmentFamily: string | null | undefined,
): boolean {
  if (!ctx) return false;
  if (ctx.familyRestrictions.length === 0) return true;
  if (!equipmentFamily) return false;
  return ctx.familyRestrictions.includes(equipmentFamily);
}

export type AssetScopeTarget = {
  buildingId: number;
  equipmentFamily?: string | null;
};

export function canAccessAsset(
  ctx: AuthContext | null | undefined,
  asset: AssetScopeTarget,
): boolean {
  if (!ctx) return false;
  if (!canAccessBuilding(ctx, asset.buildingId)) return false;
  return canAccessFamily(ctx, asset.equipmentFamily);
}

/**
 * Prisma `where` fragment derived only from verified server-side context.
 * Global roles get no building filter; scoped roles get `buildingId IN (...)`.
 * Empty scope for a non-global role yields an impossible filter (deny all).
 */
export function assetScopeWhere(ctx: AuthContext | null | undefined): {
  buildingId?: { in: number[] };
  equipmentType?: { equipmentFamily: { in: string[] } };
} {
  if (!ctx) return { buildingId: { in: [] } };
  const where: {
    buildingId?: { in: number[] };
    equipmentType?: { equipmentFamily: { in: string[] } };
  } = {};
  if (!isGlobalScope(ctx)) {
    where.buildingId = { in: [...ctx.buildingIds] };
  }
  if (ctx.familyRestrictions.length > 0) {
    where.equipmentType = {
      equipmentFamily: { in: [...ctx.familyRestrictions] },
    };
  }
  return where;
}

export type WorkOrderScopeTarget = {
  buildingId: number;
  assignedToUserId?: number | null;
  equipmentFamily?: string | null;
};

/** TECHNICIAN ownership is mandatory on top of building + family scope. */
export function canAccessWorkOrder(
  ctx: AuthContext | null | undefined,
  workOrder: WorkOrderScopeTarget,
): boolean {
  if (!ctx) return false;
  if (!hasPermission(ctx, "work_order.view")) return false;
  if (!canAccessBuilding(ctx, workOrder.buildingId)) return false;
  if (!canAccessFamily(ctx, workOrder.equipmentFamily)) return false;
  if (ctx.role === "TECHNICIAN") {
    return (
      workOrder.assignedToUserId !== null &&
      workOrder.assignedToUserId !== undefined &&
      workOrder.assignedToUserId === ctx.userId
    );
  }
  return true;
}
