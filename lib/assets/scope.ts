import type { Prisma } from "@/generated/prisma/client";
import { canAccessBuilding } from "@/lib/authorization/access-control";
import type { AuthContext } from "@/lib/types/auth";

/** Server-derived building/family scope. Non-global role with no buildings => deny all. */
export function assetScope(user: AuthContext): Prisma.AssetWhereInput {
  const where: Prisma.AssetWhereInput = {};
  if (!user.globalBuildingScope) {
    where.buildingId = { in: [...user.buildingIds] };
  }
  if (user.familyRestrictions.length > 0) {
    where.equipmentType = {
      equipmentFamily: { in: [...user.familyRestrictions] },
    };
  }
  return where;
}

export function isBuildingInScope(user: AuthContext, buildingId: number): boolean {
  return canAccessBuilding(user, buildingId);
}

export function assertBuildingInScope(user: AuthContext, buildingId: number): void {
  if (!isBuildingInScope(user, buildingId)) {
    throw new Error("FORBIDDEN_BUILDING");
  }
}
