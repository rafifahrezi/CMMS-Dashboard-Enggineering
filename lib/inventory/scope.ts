import type { Prisma } from "@/generated/prisma/client";
import { canAccessBuilding } from "@/lib/authorization/access-control";
import type { AuthContext } from "@/lib/types/auth";

/**
 * Inventory is scoped by building. Admin/Chief are global; all other roles
 * only see stock/movements in their assigned buildings. Empty scope denies all.
 */
export function inventoryScopeWhere(
  auth: AuthContext,
): Prisma.StockBalanceWhereInput & Prisma.StockMovementWhereInput {
  if (auth.globalBuildingScope) return {};
  if (auth.buildingIds.length === 0) return { buildingId: { in: [] } };
  return { buildingId: { in: [...auth.buildingIds] } };
}

export function inventoryBalancesScope(auth: AuthContext): Prisma.StockBalanceWhereInput {
  if (auth.globalBuildingScope) return {};
  if (auth.buildingIds.length === 0) return { buildingId: { in: [] } };
  return { buildingId: { in: [...auth.buildingIds] } };
}

export function inventoryMovementsScope(auth: AuthContext): Prisma.StockMovementWhereInput {
  if (auth.globalBuildingScope) return {};
  if (auth.buildingIds.length === 0) return { buildingId: { in: [] } };
  return { buildingId: { in: [...auth.buildingIds] } };
}

export function inventoryBuildingScope(auth: AuthContext): { in?: number[] } {
  if (auth.globalBuildingScope) return {};
  return { in: [...auth.buildingIds] };
}

export function canAccessInventoryBuilding(auth: AuthContext, buildingId: number): boolean {
  return canAccessBuilding(auth, buildingId);
}

export function scopedBuildingFilter(
  auth: AuthContext,
  requested: number | undefined,
): number | undefined | null {
  if (requested !== undefined) {
    return canAccessBuilding(auth, requested) ? requested : null;
  }
  return undefined;
}
