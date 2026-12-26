import type { Prisma } from "@/generated/prisma/client";
import { assetScope } from "@/lib/assets/scope";
import type { AuthContext } from "@/lib/types/auth";

/**
 * Prisma where clause for PM schedules:
 * - ADMIN / CHIEF: global
 * - BUILDING_MANAGER / SUPERVISOR: assigned buildings (+ family restriction)
 * - TECHNICIAN: assignedToId only (own schedule/task)
 * - unknown role / empty scope: deny all
 */
export function pmScope(auth: AuthContext): Prisma.PmScheduleWhereInput {
  if (auth.globalBuildingScope) return {};
  if (auth.role === "TECHNICIAN") {
    return { assignedToId: auth.userId };
  }
  if (auth.role === "BUILDING_MANAGER" || auth.role === "SUPERVISOR") {
    const ids = auth.buildingIds;
    if (ids.length === 0) return { id: { in: [] } };
    const where: Prisma.PmScheduleWhereInput = { buildingId: { in: [...ids] } };
    if (auth.familyRestrictions.length > 0) {
      where.asset = {
        equipmentType: { equipmentFamily: { in: [...auth.familyRestrictions] } },
      };
    }
    return where;
  }
  return { id: { in: [] } };
}

/** PM schedule relation filter for PM-origin WOs. */
export function pmScheduleRelationScope(auth: AuthContext): Prisma.PmScheduleWhereInput {
  return pmScope(auth);
}

/** Selectable PM asset scope (same building + family scope as assets). */
export function pmAssetScope(auth: AuthContext): Prisma.AssetWhereInput {
  return assetScope(auth);
}
