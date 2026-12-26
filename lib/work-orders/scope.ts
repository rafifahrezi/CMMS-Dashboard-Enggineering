// Work Order scope derivation
import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";

/** Server-derived building ids for scoped roles. Global roles get an empty list. */
export async function buildingIds(auth: AuthContext): Promise<number[]> {
  if (auth.globalBuildingScope) return [];
  return [...auth.buildingIds];
}

/**
 * Prisma where clause for Work Orders:
 * - Admin, Chief: global (no filter)
 * - Building Manager, Supervisor: assigned buildings (+ optional equipment family)
 * - Technician: active assignment only
 * - Unknown/empty scope: deny all
 */
export async function woScope(auth: AuthContext): Promise<Prisma.WorkOrderWhereInput> {
  if (auth.globalBuildingScope) return {};
  if (auth.role === "TECHNICIAN") {
    return { assigneeId: auth.userId };
  }
  if (auth.role === "BUILDING_MANAGER" || auth.role === "SUPERVISOR") {
    const ids = await buildingIds(auth);
    const where: Prisma.WorkOrderWhereInput = { buildingId: { in: ids } };
    if (ids.length === 0) return { id: { in: [] } };
    if (auth.familyRestrictions.length > 0) {
      where.asset = {
        equipmentType: { equipmentFamily: { in: [...auth.familyRestrictions] } },
      };
    }
    return where;
  }
  // Unknown role => deny all.
  return { id: { in: [] } };
}
