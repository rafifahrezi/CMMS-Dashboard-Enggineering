// Work Request scope derivation
import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";

/**
 * Derive Prisma where clause for Work Request queries based on user scope.
 * - Admin, Chief: global (no building filter)
 * - BM, Supervisor: assigned buildings OR own requests
 * - Technician: own requests only
 */
export function wrScope(user: AuthContext): Prisma.WorkRequestWhereInput {
  const isGlobal = user.globalBuildingScope;
  const role = user.role;

  if (isGlobal) {
    // Admin, Chief see all
    return {};
  }

  if (role === "TECHNICIAN") {
    // Technician only sees own requests
    return { requesterId: user.userId };
  }

  // BM, Supervisor: assigned buildings OR own requests
  const buildingIds = user.buildingIds;
  if (buildingIds.length === 0) {
    // No buildings assigned -> can only see own requests
    return { requesterId: user.userId };
  }

  return {
    OR: [
      { buildingId: { in: buildingIds } },
      { requesterId: user.userId },
    ],
  };
}

/**
 * Check if a building is in user's scope.
 * Used to validate buildingId from client input.
 */
export function isBuildingInWrScope(user: AuthContext, buildingId: number): boolean {
  if (user.globalBuildingScope) return true;
  return user.buildingIds.includes(buildingId);
}

/**
 * Get building IDs for WR scope (for API validation).
 */
export function getWrBuildingIds(user: AuthContext): number[] {
  if (user.globalBuildingScope) return []; // empty means global
  return [...user.buildingIds];
}
