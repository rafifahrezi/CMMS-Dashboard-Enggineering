import type { Prisma } from "@/generated/prisma/client";
import { OPEN_STATUSES } from "@/lib/work-orders/rules";

/**
 * Count non-terminal Work Orders for an asset.
 * Used by Asset lifecycle guards (retire / building move). No asset imports here
 * to avoid circular dependencies.
 */
export async function countOpenWorkOrders(
  tx: Pick<Prisma.TransactionClient, "workOrder">,
  assetId: number,
): Promise<number> {
  return tx.workOrder.count({
    where: { assetId, status: { in: [...OPEN_STATUSES] } },
  });
}
