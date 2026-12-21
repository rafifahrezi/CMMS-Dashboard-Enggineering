import { prisma } from "@/lib/prisma";
import { guard, guardMutation } from "@/lib/auth/guard";
import { canAccessBuilding } from "@/lib/authorization/access-control";
import { assetFilterWhere, parseAssetFilters } from "@/lib/assets/where";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { z } from "zod";
import type { AuthContext } from "@/lib/types/auth";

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
  manufacturer: true,
  model: true,
  serialNumber: true,
  installationDate: true,
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  floor: { select: { id: true, floorCode: true, floorName: true } },
  room: { select: { id: true, roomName: true } },
  category: { select: { id: true, categoryCode: true, categoryName: true } },
  equipmentType: {
    select: {
      id: true,
      equipmentTypeCode: true,
      equipmentTypeName: true,
      equipmentFamily: true,
    },
  },
  division: { select: { id: true, divisionCode: true, divisionName: true } },
} as const;

export async function GET(request: Request) {
  const result = await guard("asset.view");
  if (result.response) return result.response;
  const ctx = result.ctx;

  const url = new URL(request.url);
  const filters = parseAssetFilters(url.searchParams);
  if (url.searchParams.has("buildingId") && filters.buildingId === undefined) {
    return jsonError(400, "INVALID_INPUT");
  }
  if (filters.buildingId !== undefined && !canAccessBuilding(ctx, filters.buildingId)) {
    return jsonError(403, "FORBIDDEN_BUILDING");
  }

  const pageParam = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const pageSizeParam = Number.parseInt(url.searchParams.get("pageSize") ?? "50", 10);
  const pageSize = Number.isInteger(pageSizeParam) && pageSizeParam > 0
    ? Math.min(pageSizeParam, 100)
    : 50;
  const where = assetFilterWhere(ctx, filters);

  const [assets, total] = await Promise.all([
    prisma.asset.findMany({
      where,
      select: assetSelect,
      orderBy: { assetCode: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.asset.count({ where }),
  ]);

  return jsonOk({
    assets,
    total,
    page,
    pageSize,
    scope: { global: ctx.globalBuildingScope },
  });
}

export async function validateAssetLocation(
  ctx: AuthContext,
  input: { buildingId: number; floorId: number; roomId?: number | null },
): Promise<{ ok: true } | { ok: false; code: string }> {
  if (!canAccessBuilding(ctx, input.buildingId)) {
    return { ok: false, code: "FORBIDDEN_BUILDING" };
  }
  const floor = await prisma.floor.findUnique({
    where: { id: input.floorId },
    select: { id: true, buildingId: true },
  });
  if (!floor || floor.buildingId !== input.buildingId) {
    return { ok: false, code: "INVALID_FLOOR_FOR_BUILDING" };
  }
  if (input.roomId !== null && input.roomId !== undefined) {
    const room = await prisma.room.findUnique({
      where: { id: input.roomId },
      select: { id: true, floorId: true },
    });
    if (!room || room.floorId !== input.floorId) {
      return { ok: false, code: "INVALID_ROOM_FOR_FLOOR" };
    }
  }
  return { ok: true };
}

const createAssetSchema = z.object({
  assetCode: z.string().trim().min(1).max(64),
  assetName: z.string().trim().min(1).max(255),
  noAsset: z.string().trim().max(128).nullable().optional(),
  categoryId: z.number().int().positive(),
  equipmentTypeId: z.number().int().positive(),
  divisionId: z.number().int().positive(),
  buildingId: z.number().int().positive(),
  floorId: z.number().int().positive(),
  roomId: z.number().int().positive().nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});

export async function POST(request: Request) {
  const result = await guardMutation(request, "asset.create");
  if (result.response) return result.response;
  const ctx = result.ctx;

  const body = await readJsonBody(request);
  const parsed = createAssetSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const input = parsed.data;

  const location = await validateAssetLocation(ctx, input);
  if (!location.ok) return jsonError(403, location.code);

  const equipmentType = await prisma.equipmentType.findUnique({
    where: { id: input.equipmentTypeId },
    select: { equipmentFamily: true },
  });
  if (!equipmentType) return jsonError(400, "INVALID_EQUIPMENT_TYPE");
  if (
    ctx.familyRestrictions.length > 0 &&
    !ctx.familyRestrictions.includes(equipmentType.equipmentFamily ?? "")
  ) {
    return jsonError(403, "FORBIDDEN_FAMILY");
  }

  const exists = await prisma.asset.findUnique({
    where: { assetCode: input.assetCode },
    select: { id: true },
  });
  if (exists) return jsonError(409, "DUPLICATE_ASSET_CODE");

  const created = await prisma.asset.create({
    data: {
      assetCode: input.assetCode,
      assetName: input.assetName,
      noAsset: input.noAsset ?? null,
      categoryId: input.categoryId,
      equipmentTypeId: input.equipmentTypeId,
      divisionId: input.divisionId,
      buildingId: input.buildingId,
      floorId: input.floorId,
      roomId: input.roomId ?? null,
      description: input.description ?? null,
    },
    select: { id: true, assetCode: true },
  });
  return jsonOk({ asset: created }, 201);
}
