import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";
import type { ReportFilters, ReportPayload } from "@/lib/reports/types";
import { periodToUtcRange, buildBuckets, bucketKey } from "@/lib/reports/period";
import { hoursBetween, mean, median, p90, round2 } from "@/lib/reports/stats";
import { wrScope } from "./scope";

const DAY_MS = 86_400_000;
const MAX_FETCH = 50_001;

async function boundedRows<T>(query: Promise<T[]>): Promise<T[]> {
  const rows = await query;
  if (rows.length > 50_000) {
    const error = new Error("Data terlalu banyak; persempit filter laporan");
    Object.assign(error, { code: "TOO_MANY_ROWS" });
    throw error;
  }
  return rows;
}

export async function runWrSummary(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const scope = wrScope(auth);
  const and: Prisma.WorkRequestWhereInput[] = [scope];
  if (filters.buildingId !== "ALL") and.push({ buildingId: filters.buildingId });

  const assetFilter: Prisma.AssetWhereInput = {};
  if (filters.floorId) assetFilter.floorId = filters.floorId;
  if (filters.categoryId) assetFilter.categoryId = filters.categoryId;
  if (filters.typeId) assetFilter.equipmentTypeId = filters.typeId;
  const hasAssetFilter = Object.keys(assetFilter).length > 0;
  if (hasAssetFilter) and.push({ asset: { is: assetFilter } });

  const baseWhere: Prisma.WorkRequestWhereInput = { AND: and };
  const createdWhere: Prisma.WorkRequestWhereInput = {
    AND: [baseWhere, { createdAt: { gte: range.start, lt: range.endExclusive } }],
  };

  const [byStatus, byPriority, triaged, newCount, aging2, aging7, buildingRows, trendRows] =
    await Promise.all([
      tx.workRequest.groupBy({ by: ["status"], where: createdWhere, _count: { _all: true } }),
      tx.workRequest.groupBy({ by: ["priority"], where: createdWhere, _count: { _all: true } }),
      boundedRows(
        tx.workRequest.findMany({
          where: { AND: [baseWhere, { triagedAt: { gte: range.start, lt: range.endExclusive } }] },
          select: { createdAt: true, triagedAt: true },
          take: MAX_FETCH,
        }),
      ),
      tx.workRequest.count({ where: { AND: [baseWhere, { status: "NEW" }] } }),
      tx.workRequest.count({
        where: {
          AND: [baseWhere, { status: "NEW" }, { createdAt: { lt: new Date(Date.now() - 2 * DAY_MS) } }],
        },
      }),
      tx.workRequest.count({
        where: {
          AND: [baseWhere, { status: "NEW" }, { createdAt: { lt: new Date(Date.now() - 7 * DAY_MS) } }],
        },
      }),
      tx.workRequest.groupBy({
        by: ["buildingId"],
        where: createdWhere,
        _count: { _all: true },
      }),
      boundedRows(
        tx.workRequest.findMany({
          where: createdWhere,
          select: { createdAt: true },
          take: MAX_FETCH,
        }),
      ),
    ]);

  const triageHours = triaged
    .map((row) => hoursBetween(row.createdAt, row.triagedAt))
    .filter((value): value is number => value !== null);

  const buckets = buildBuckets(filters.from, filters.to, filters.bucket);
  const counts = new Map<string, number>();
  for (const row of trendRows) {
    const key = bucketKey(row.createdAt, filters.bucket);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const buildingIds = buildingRows.map((r) => r.buildingId);
  const buildings = buildingIds.length
    ? await tx.building.findMany({
        where: { id: { in: buildingIds } },
        select: { id: true, buildingCode: true, buildingName: true },
      })
    : [];
  const buildingMap = new Map(buildings.map((b) => [b.id, b]));

  const totalCreated = byStatus.reduce((sum, r) => sum + r._count._all, 0);

  return {
    summary: [
      { key: "created", label: "WR dibuat dalam periode", value: totalCreated, unit: "WR" },
      { key: "new", label: "Antrean NEW saat ini", value: newCount, unit: "WR" },
      { key: "aging2", label: "NEW lebih dari 2 hari", value: aging2, unit: "WR" },
      { key: "aging7", label: "NEW lebih dari 7 hari", value: aging7, unit: "WR" },
      {
        key: "triageMean",
        label: "Rata-rata waktu triase",
        value: round2(mean(triageHours)),
        unit: "jam",
        state: triageHours.length ? "ok" : "undefined",
      },
      {
        key: "triageMedian",
        label: "Median waktu triase",
        value: round2(median(triageHours)),
        unit: "jam",
        state: triageHours.length ? "ok" : "undefined",
      },
      {
        key: "triageP90",
        label: "P90 waktu triase",
        value: round2(p90(triageHours)),
        unit: "jam",
        state: triageHours.length ? "ok" : "undefined",
      },
      { key: "triaged", label: "Jumlah WR dengan triase di periode", value: triageHours.length, unit: "WR" },
    ],
    tables: [
      {
        name: "by-status",
        title: "Status WR (kohor dibuat dalam periode)",
        columns: [
          { key: "status", label: "Status" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: byStatus
          .map((r) => ({ status: r.status, count: r._count._all }))
          .sort((a, b) => b.count - a.count),
      },
      {
        name: "by-priority",
        title: "Prioritas WR (kohor dibuat dalam periode)",
        columns: [
          { key: "priority", label: "Prioritas" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: byPriority
          .map((r) => ({ priority: r.priority, count: r._count._all }))
          .sort((a, b) => b.count - a.count),
      },
      {
        name: "by-building",
        title: "WR per Gedung (kohor dibuat dalam periode)",
        columns: [
          { key: "building", label: "Gedung" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: buildingRows
          .map((r) => {
            const b = buildingMap.get(r.buildingId);
            return {
              building: b ? `${b.buildingCode} — ${b.buildingName}` : `#${r.buildingId}`,
              count: r._count._all,
            };
          })
          .sort((a, b) => b.count - a.count),
      },
    ],
    series: [
      {
        key: "created",
        name: "WR dibuat",
        unit: "WR",
        chart: "bar",
        points: buckets.map((b) => ({ label: b.label, value: counts.get(b.key) ?? 0 })),
      },
    ],
    notes: [
      "Waktu triase dihitung dari WR yang triaged_at-nya berada di dalam periode.",
      "Antrean menua adalah kondisi NEW saat laporan dijalankan.",
      ...(hasAssetFilter
        ? ["Saat filter lantai/kategori/tipe aset dipakai, WR tanpa aset tidak ikut dihitung."]
        : []),
    ],
    definitions: {
      created: "WR dengan created_at di dalam periode.",
      triage: "triaged_at − created_at, untuk WR dengan triaged_at di dalam periode. Ditampilkan rata-rata, median, P90.",
      aging: "Jumlah WR berstatus NEW saat ini yang lebih tua dari 2 atau 7 hari.",
    },
  };
}


