import type { Prisma } from "@/generated/prisma/client";
import {
  assetScopeWhere,
  canAccessBuilding,
} from "@/lib/authorization/access-control";
import type { AuthContext } from "@/lib/types/auth";

export const ASSET_STATUS_FILTERS = [
  "ACTIVE",
  "OUT_OF_SERVICE",
  "RETIRED",
] as const;

export type AssetStatusFilter = (typeof ASSET_STATUS_FILTERS)[number];

export type AssetFilters = {
  q?: string;
  buildingId?: number;
  floorId?: number;
  roomId?: number;
  categoryId?: number;
  equipmentTypeId?: number;
  status?: AssetStatusFilter;
};

function positiveInt(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function parseAssetFilters(params: URLSearchParams): AssetFilters {
  const q = params.get("q")?.trim().slice(0, 100) || undefined;
  const statusRaw = params.get("status");
  const status = ASSET_STATUS_FILTERS.includes(statusRaw as AssetStatusFilter)
    ? (statusRaw as AssetStatusFilter)
    : undefined;

  return {
    q,
    buildingId: positiveInt(params.get("buildingId")),
    floorId: positiveInt(params.get("floorId")),
    roomId: positiveInt(params.get("roomId")),
    categoryId: positiveInt(params.get("categoryId")),
    equipmentTypeId: positiveInt(params.get("equipmentTypeId")),
    status,
  };
}

export function assetFiltersToSearchParams(
  filters: AssetFilters,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.buildingId) params.set("buildingId", String(filters.buildingId));
  if (filters.floorId) params.set("floorId", String(filters.floorId));
  if (filters.roomId) params.set("roomId", String(filters.roomId));
  if (filters.categoryId) params.set("categoryId", String(filters.categoryId));
  if (filters.equipmentTypeId) {
    params.set("equipmentTypeId", String(filters.equipmentTypeId));
  }
  if (filters.status) params.set("status", filters.status);
  return params;
}

/** Server-derived scope is always applied before any user filter. */
export function assetFilterWhere(
  ctx: AuthContext,
  filters: AssetFilters,
): Prisma.AssetWhereInput {
  const where: Prisma.AssetWhereInput = { ...assetScopeWhere(ctx) };

  if (filters.buildingId !== undefined) {
    if (!canAccessBuilding(ctx, filters.buildingId)) {
      return { ...where, buildingId: { in: [] } };
    }
    where.buildingId = filters.buildingId;
  }
  if (filters.floorId !== undefined) where.floorId = filters.floorId;
  if (filters.roomId !== undefined) where.roomId = filters.roomId;
  if (filters.categoryId !== undefined) where.categoryId = filters.categoryId;
  if (filters.equipmentTypeId !== undefined) {
    where.equipmentTypeId = filters.equipmentTypeId;
  }
  if (filters.status !== undefined) where.status = filters.status;
  if (filters.q) {
    const q = filters.q;
    where.OR = [
      { assetCode: { contains: q, mode: "insensitive" } },
      { assetName: { contains: q, mode: "insensitive" } },
      { noAsset: { contains: q, mode: "insensitive" } },
    ];
  }

  return where;
}
