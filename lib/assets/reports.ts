import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";
import type { ReportFilters, ReportPayload } from "@/lib/reports/types";
import { periodToUtcRange } from "@/lib/reports/period";
import { assetScope } from "./scope";


export async function runAssetsSummary(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const and: Prisma.AssetWhereInput[] = [assetScope(auth)];
  if (filters.buildingId !== "ALL") and.push({ buildingId: filters.buildingId });
  if (filters.floorId) and.push({ floorId: filters.floorId });
  if (filters.categoryId) and.push({ categoryId: filters.categoryId });
  if (filters.typeId) and.push({ equipmentTypeId: filters.typeId });
  const where: Prisma.AssetWhereInput = { AND: and };

  const [byBuildingStatus, byCategory, byType, addedByBuilding, retiredByBuilding] =
    await Promise.all([
      tx.asset.groupBy({ by: ["buildingId", "status"], where, _count: { _all: true } }),
      tx.asset.groupBy({ by: ["categoryId"], where, _count: { _all: true } }),
      tx.asset.groupBy({ by: ["equipmentTypeId"], where, _count: { _all: true } }),
      tx.asset.groupBy({
        by: ["buildingId"],
        where: { AND: [where, { createdAt: { gte: range.start, lt: range.endExclusive } }] },
        _count: { _all: true },
      }),
      tx.asset.groupBy({
        by: ["buildingId"],
        where: {
          AND: [
            where,
            { retiredAt: { gte: range.start, lt: range.endExclusive } },
          ],
        },
        _count: { _all: true },
      }),
    ]);

  const buildingIds = new Set<number>();
  const categoryIds = new Set<number>();
  const typeIds = new Set<number>();
  for (const row of byBuildingStatus) buildingIds.add(row.buildingId);
  for (const row of addedByBuilding) buildingIds.add(row.buildingId);
  for (const row of retiredByBuilding) buildingIds.add(row.buildingId);
  for (const row of byCategory) categoryIds.add(row.categoryId);
  for (const row of byType) typeIds.add(row.equipmentTypeId);

  const [buildings, categories, types] = await Promise.all([
    buildingIds.size > 0
      ? tx.building.findMany({
          where: { id: { in: [...buildingIds] } },
          select: { id: true, buildingCode: true, buildingName: true },
        })
      : [],
    categoryIds.size > 0
      ? tx.assetCategory.findMany({
          where: { id: { in: [...categoryIds] } },
          select: { id: true, categoryName: true },
        })
      : [],
    typeIds.size > 0
      ? tx.equipmentType.findMany({
          where: { id: { in: [...typeIds] } },
          select: { id: true, equipmentTypeName: true, equipmentFamily: true },
        })
      : [],
  ]);

  const buildingMap = new Map(buildings.map((b) => [b.id, b]));
  const categoryMap = new Map(categories.map((c) => [c.id, c.categoryName]));
  const typeMap = new Map(types.map((t) => [t.id, t]));

  const statusCounts = new Map<string, number>();
  for (const row of byBuildingStatus) {
    statusCounts.set(`${row.buildingId}:${row.status}`, row._count._all);
  }
  const addedMap = new Map(addedByBuilding.map((r) => [r.buildingId, r._count._all]));
  const retiredMap = new Map(retiredByBuilding.map((r) => [r.buildingId, r._count._all]));

  const buildingRows = [...buildingIds]
    .map((id) => {
      const b = buildingMap.get(id);
      const active = statusCounts.get(`${id}:ACTIVE`) ?? 0;
      const oos = statusCounts.get(`${id}:OUT_OF_SERVICE`) ?? 0;
      const retired = statusCounts.get(`${id}:RETIRED`) ?? 0;
      return {
        building: b ? `${b.buildingCode} — ${b.buildingName}` : `#${id}`,
        active,
        outOfService: oos,
        retired,
        total: active + oos + retired,
        added: addedMap.get(id) ?? 0,
        retiredInPeriod: retiredMap.get(id) ?? 0,
      };
    })
    .sort((a, b) => b.total - a.total);

  const categoryRows = byCategory
    .map((row) => ({
      category: categoryMap.get(row.categoryId) ?? `#${row.categoryId}`,
      total: row._count._all,
    }))
    .sort((a, b) => b.total - a.total);

  const typeRows = byType
    .map((row) => {
      const t = typeMap.get(row.equipmentTypeId);
      return {
        type: t?.equipmentTypeName ?? `#${row.equipmentTypeId}`,
        family: t?.equipmentFamily ?? "—",
        total: row._count._all,
      };
    })
    .sort((a, b) => b.total - a.total);

  const total = byBuildingStatus.reduce((sum, r) => sum + r._count._all, 0);
  const active = byBuildingStatus
    .filter((r) => r.status === "ACTIVE")
    .reduce((sum, r) => sum + r._count._all, 0);
  const outOfService = byBuildingStatus
    .filter((r) => r.status === "OUT_OF_SERVICE")
    .reduce((sum, r) => sum + r._count._all, 0);
  const retired = byBuildingStatus
    .filter((r) => r.status === "RETIRED")
    .reduce((sum, r) => sum + r._count._all, 0);
  const added = addedByBuilding.reduce((sum, r) => sum + r._count._all, 0);
  const retiredInPeriod = retiredByBuilding.reduce((sum, r) => sum + r._count._all, 0);

  return {
    summary: [
      { key: "total", label: "Total Aset (potret saat ini)", value: total, unit: "aset" },
      { key: "active", label: "Aktif", value: active, unit: "aset" },
      { key: "outOfService", label: "Out of Service", value: outOfService, unit: "aset" },
      { key: "retired", label: "Retired", value: retired, unit: "aset" },
      { key: "added", label: "Ditambah dalam periode", value: added, unit: "aset" },
      { key: "retiredInPeriod", label: "Dipensiunkan dalam periode", value: retiredInPeriod, unit: "aset" },
    ],
    tables: [
      {
        name: "by-building",
        title: "Aset per Gedung × Status",
        columns: [
          { key: "building", label: "Gedung" },
          { key: "active", label: "Aktif", numeric: true },
          { key: "outOfService", label: "Out of Service", numeric: true },
          { key: "retired", label: "Retired", numeric: true },
          { key: "total", label: "Total", numeric: true },
          { key: "added", label: "Ditambah", numeric: true },
          { key: "retiredInPeriod", label: "Dipensiunkan", numeric: true },
        ],
        rows: buildingRows,
        total: buildingRows.length,
      },
      {
        name: "by-category",
        title: "Aset per Kategori",
        columns: [
          { key: "category", label: "Kategori" },
          { key: "total", label: "Total", numeric: true },
        ],
        rows: categoryRows,
      },
      {
        name: "by-type",
        title: "Aset per Tipe",
        columns: [
          { key: "type", label: "Tipe" },
          { key: "family", label: "Family" },
          { key: "total", label: "Total", numeric: true },
        ],
        rows: typeRows,
      },
    ],
    notes: [
      "Jumlah aset adalah potret saat laporan dibuat (tidak ada riwayat status aset).",
      "Filter lantai, kategori, dan tipe memakai lokasi serta klasifikasi aset saat ini.",
    ],
    definitions: {
      snapshot: "Jumlah per gedung/status/kategori/tipe diambil dari kondisi aset saat laporan dijalankan.",
      added: "Aset dengan created_at di dalam periode.",
      retired: "Aset dengan retired_at di dalam periode.",
    },
  };
}
