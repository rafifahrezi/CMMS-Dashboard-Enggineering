import { prisma } from "@/lib/prisma";
import { guard } from "@/lib/auth/guard";
import { canAccessBuilding } from "@/lib/authorization/access-control";
import { assetFilterWhere, parseAssetFilters } from "@/lib/assets/where";
import { jsonError } from "@/lib/http";

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Scoped asset export; requires asset.export and applies server-side scope. */
export async function GET(request: Request) {
  const result = await guard("asset.export");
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

  const assets = await prisma.asset.findMany({
    where: assetFilterWhere(ctx, filters),
    select: {
      assetCode: true,
      assetName: true,
      noAsset: true,
      status: true,
      building: { select: { buildingCode: true, buildingName: true } },
      floor: { select: { floorCode: true } },
      room: { select: { roomName: true } },
      category: { select: { categoryName: true } },
      equipmentType: { select: { equipmentTypeName: true, equipmentFamily: true } },
    },
    orderBy: { assetCode: "asc" },
    take: 10_000,
  });

  const header = [
    "assetCode",
    "assetName",
    "noAsset",
    "status",
    "buildingCode",
    "buildingName",
    "floorCode",
    "roomName",
    "categoryName",
    "equipmentTypeName",
    "equipmentFamily",
  ];
  const rows = assets.map((asset) =>
    [
      asset.assetCode,
      asset.assetName,
      asset.noAsset,
      asset.status,
      asset.building.buildingCode,
      asset.building.buildingName,
      asset.floor.floorCode,
      asset.room?.roomName,
      asset.category.categoryName,
      asset.equipmentType.equipmentTypeName,
      asset.equipmentType.equipmentFamily,
    ]
      .map(csvCell)
      .join(","),
  );
  const csv = `\uFEFF${[header.join(","), ...rows].join("\r\n")}`;

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="assets.csv"',
      "Cache-Control": "no-store",
    },
  });
}
