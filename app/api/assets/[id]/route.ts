import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { guard, guardMutation } from "@/lib/auth/guard";
import {
  assetScopeWhere,
  canAccessAsset,
  hasPermission,
} from "@/lib/authorization/access-control";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { recordAudit } from "@/lib/security/audit";

const assetSelect = {
  id: true,
  assetCode: true,
  assetName: true,
  noAsset: true,
  status: true,
  buildingId: true,
  floorId: true,
  roomId: true,
  categoryId: true,
  equipmentTypeId: true,
  divisionId: true,
  description: true,
  equipmentType: {
    select: { equipmentTypeCode: true, equipmentTypeName: true, equipmentFamily: true },
  },
} as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guard("asset.view");
  if (result.response) return result.response;
  const { id } = await context.params;
  const assetId = Number.parseInt(id, 10);
  if (!Number.isInteger(assetId) || assetId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }

  // IDOR protection: server-derived scope is part of the lookup, so an
  // out-of-scope asset is indistinguishable from a missing asset (404).
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, ...assetScopeWhere(result.ctx) },
    select: assetSelect,
  });
  if (!asset) return jsonError(404, "NOT_FOUND");
  return jsonOk({
    asset: {
      ...asset,
      equipmentFamily: asset.equipmentType.equipmentFamily,
    },
  });
}

const updateSchema = z.object({
  assetName: z.string().trim().min(1).max(255).optional(),
  noAsset: z.string().trim().max(128).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(["ACTIVE", "OUT_OF_SERVICE", "RETIRED"]).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const result = await guardMutation(request, "asset.update");
  if (result.response) return result.response;
  const ctx = result.ctx;
  const { id } = await context.params;
  const assetId = Number.parseInt(id, 10);
  if (!Number.isInteger(assetId) || assetId <= 0) {
    return jsonError(400, "INVALID_INPUT");
  }
  const body = await readJsonBody(request);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");

  const existing = await prisma.asset.findUnique({
    where: { id: assetId },
    select: {
      id: true,
      status: true,
      buildingId: true,
      equipmentType: { select: { equipmentFamily: true } },
    },
  });
  if (
    !existing ||
    !canAccessAsset(ctx, {
      buildingId: existing.buildingId,
      equipmentFamily: existing.equipmentType.equipmentFamily,
    })
  ) {
    return jsonError(404, "NOT_FOUND");
  }

  // Out-of-service / retirement are controlled statuses, not plain updates.
  const nextStatus = parsed.data.status;
  if (nextStatus && nextStatus !== existing.status) {
    if (
      nextStatus === "OUT_OF_SERVICE" &&
      !hasPermission(ctx, "asset.status.out_of_service")
    ) {
      return jsonError(403, "FORBIDDEN");
    }
    if (
      nextStatus === "RETIRED" &&
      !hasPermission(ctx, "asset.retire.approve")
    ) {
      return jsonError(403, "FORBIDDEN");
    }
  }

  const updated = await prisma.asset.update({
    where: { id: assetId },
    data: parsed.data,
    select: assetSelect,
  });
  await recordAudit({
    actorUserId: ctx.userId,
    action: "asset.update",
    module: "asset",
    entityType: "Asset",
    entityId: assetId,
    oldValues: { status: existing.status },
    newValues: parsed.data,
  });
  return jsonOk({
    asset: {
      ...updated,
      equipmentFamily: updated.equipmentType.equipmentFamily,
    },
  });
}
