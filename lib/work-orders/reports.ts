import { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";
import { hasPermission } from "@/lib/authorization/access-control";
import type { ReportFilters, ReportPayload } from "@/lib/reports/types";
import { buildBuckets, bucketKey, periodToUtcRange } from "@/lib/reports/period";
import { hoursBetween, mean, median, p90, rate, round2 } from "@/lib/reports/stats";
import { woScope } from "./scope";

const DAY_MS = 86_400_000;
const OPEN_STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_PART"] as const;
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

async function baseWhere(
  auth: AuthContext,
  filters: ReportFilters,
): Promise<Prisma.WorkOrderWhereInput> {
  const scope = await woScope(auth);
  const and: Prisma.WorkOrderWhereInput[] = [scope];
  if (filters.buildingId !== "ALL") and.push({ buildingId: filters.buildingId });
  if (filters.floorId || filters.categoryId || filters.typeId) {
    const asset: Prisma.AssetWhereInput = {};
    if (filters.floorId) asset.floorId = filters.floorId;
    if (filters.categoryId) asset.categoryId = filters.categoryId;
    if (filters.typeId) asset.equipmentTypeId = filters.typeId;
    and.push({ asset: { is: asset } });
  }
  return { AND: and };
}

function inRange(field: string, range: { start: Date; endExclusive: Date }) {
  return { [field]: { gte: range.start, lt: range.endExclusive } };
}

function assetFilterNote(filters: ReportFilters): string[] {
  return filters.floorId || filters.categoryId || filters.typeId
    ? ["Filter lantai, kategori, dan tipe memakai lokasi serta klasifikasi aset saat ini, bukan snapshot WO."]
    : [];
}

function emptyMetric(key: string, label: string, unit: string) {
  return { key, label, value: null, unit, state: "undefined" as const };
}

// ---------------------------------------------------------------------------
// wo-summary
// ---------------------------------------------------------------------------

export async function runWoSummary(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const base = await baseWhere(auth, filters);
  const createdWhere: Prisma.WorkOrderWhereInput = { AND: [base, inRange("createdAt", range)] };

  const [createdTotal, byType, byPriority, byBuilding, onTimeRows, trendRows] = await Promise.all([
    tx.workOrder.count({ where: createdWhere }),
    tx.workOrder.groupBy({ by: ["type"], where: createdWhere, _count: { _all: true } }),
    tx.workOrder.groupBy({ by: ["priority"], where: createdWhere, _count: { _all: true } }),
    tx.workOrder.groupBy({ by: ["buildingId"], where: createdWhere, _count: { _all: true } }),
    boundedRows(
      tx.workOrder.findMany({
        where: {
          AND: [
            base,
            { dueAt: { gte: range.start, lt: range.endExclusive } },
            { doneAt: { gte: range.start, lt: range.endExclusive } },
            { status: { not: "CANCELLED" } },
          ],
        },
        select: { dueAt: true, doneAt: true },
        take: MAX_FETCH,
      }),
    ),
    boundedRows(
      tx.workOrder.findMany({
        where: {
          AND: [
            base,
            {
              OR: [
                inRange("createdAt", range),
                inRange("closedAt", range),
                inRange("cancelledAt", range),
              ],
            },
          ],
        },
        select: { createdAt: true, closedAt: true, cancelledAt: true },
        take: MAX_FETCH,
      }),
    ),
  ]);

  const buildingIds = byBuilding.map((r) => r.buildingId);
  const buildings = buildingIds.length
    ? await tx.building.findMany({
        where: { id: { in: buildingIds } },
        select: { id: true, buildingCode: true, buildingName: true },
      })
    : [];
  const buildingMap = new Map(buildings.map((b) => [b.id, b]));

  let closedInPeriod = 0;
  let cancelledInPeriod = 0;
  const buckets = buildBuckets(filters.from, filters.to, filters.bucket);
  const createdByBucket = new Map<string, number>();
  const closedByBucket = new Map<string, number>();
  const cancelledByBucket = new Map<string, number>();
  for (const row of trendRows) {
    if (row.createdAt >= range.start && row.createdAt < range.endExclusive) {
      const key = bucketKey(row.createdAt, filters.bucket);
      createdByBucket.set(key, (createdByBucket.get(key) ?? 0) + 1);
    }
    if (row.closedAt && row.closedAt >= range.start && row.closedAt < range.endExclusive) {
      closedInPeriod += 1;
      const key = bucketKey(row.closedAt, filters.bucket);
      closedByBucket.set(key, (closedByBucket.get(key) ?? 0) + 1);
    }
    if (row.cancelledAt && row.cancelledAt >= range.start && row.cancelledAt < range.endExclusive) {
      cancelledInPeriod += 1;
      const key = bucketKey(row.cancelledAt, filters.bucket);
      cancelledByBucket.set(key, (cancelledByBucket.get(key) ?? 0) + 1);
    }
  }

  const onTimeCount = onTimeRows.filter(
    (row) => row.dueAt !== null && row.doneAt !== null && row.doneAt.getTime() <= row.dueAt.getTime(),
  ).length;
  const onTimeRate = rate(onTimeCount, onTimeRows.length);
  const completionRate = rate(closedInPeriod, createdTotal);

  return {
    summary: [
      { key: "created", label: "WO dibuat dalam periode", value: createdTotal, unit: "WO" },
      { key: "closed", label: "WO ditutup dalam periode", value: closedInPeriod, unit: "WO" },
      { key: "cancelled", label: "WO dibatalkan dalam periode", value: cancelledInPeriod, unit: "WO" },
      {
        key: "completionRate",
        label: "WO Completion Rate",
        value: completionRate,
        unit: "%",
        state: completionRate === null ? "undefined" : "ok",
        hint: "WO ditutup dalam periode ÷ WO dibuat dalam periode",
      },
      {
        key: "onTimeRate",
        label: "Tepat waktu",
        value: onTimeRate,
        unit: "%",
        state: onTimeRate === null ? "undefined" : "ok",
        hint: "due_at dan done_at dalam periode",
      },
      { key: "onTimeCount", label: "WO tepat waktu / populasi", value: onTimeCount, unit: `dari ${onTimeRows.length}` },
    ],
    tables: [
      {
        name: "by-type",
        title: "WO per Tipe (kohor dibuat dalam periode)",
        columns: [
          { key: "type", label: "Tipe" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: byType.map((r) => ({ type: r.type, count: r._count._all })).sort((a, b) => b.count - a.count),
      },
      {
        name: "by-priority",
        title: "WO per Prioritas (kohor dibuat dalam periode)",
        columns: [
          { key: "priority", label: "Prioritas" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: byPriority.map((r) => ({ priority: r.priority, count: r._count._all })).sort((a, b) => b.count - a.count),
      },
      {
        name: "by-building",
        title: "WO per Gedung (kohor dibuat dalam periode)",
        columns: [
          { key: "building", label: "Gedung" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: byBuilding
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
        name: "WO dibuat",
        unit: "WO",
        chart: "bar",
        points: buckets.map((b) => ({ label: b.label, value: createdByBucket.get(b.key) ?? 0 })),
      },
      {
        key: "closed",
        name: "WO ditutup",
        unit: "WO",
        chart: "line",
        points: buckets.map((b) => ({ label: b.label, value: closedByBucket.get(b.key) ?? 0 })),
      },
      {
        key: "cancelled",
        name: "WO dibatalkan",
        unit: "WO",
        chart: "line",
        points: buckets.map((b) => ({ label: b.label, value: cancelledByBucket.get(b.key) ?? 0 })),
      },
    ],
    notes: [
      "Tepat waktu dihitung dari WO dengan due_at dan done_at di dalam periode; WO CANCELLED tidak masuk metrik waktu/kepatuhan.",
      ...assetFilterNote(filters),
    ],
    definitions: {
      created: "WO dengan created_at di dalam periode.",
      closed: "WO dengan closed_at di dalam periode.",
      cancelled: "WO dengan cancelled_at di dalam periode.",
      onTime: "Persentase WO dengan due_at dan done_at di dalam periode yang done_at ≤ due_at.",
      completionRate: "WO ditutup dalam periode ÷ WO dibuat dalam periode × 100%.",
    },
  };
}

// ---------------------------------------------------------------------------
// wo-backlog
// ---------------------------------------------------------------------------

export async function runWoBacklog(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const now = new Date();
  const periodEnd = new Date(range.endExclusive.getTime() - 1);
  const at = periodEnd.getTime() < now.getTime() ? periodEnd : now;
  const base = await baseWhere(auth, filters);

  const openRows = await boundedRows(
    tx.workOrder.findMany({
      where: {
        AND: [
          base,
          { createdAt: { lte: at } },
          { OR: [{ closedAt: null }, { closedAt: { gt: at } }] },
          { OR: [{ cancelledAt: null }, { cancelledAt: { gt: at } }] },
        ],
      },
      select: { createdAt: true },
      take: MAX_FETCH,
    }),
  );

  const buckets = { d0_7: 0, d8_30: 0, d31_90: 0, d90plus: 0 };
  for (const row of openRows) {
    const days = Math.floor((at.getTime() - row.createdAt.getTime()) / DAY_MS);
    if (days <= 7) buckets.d0_7 += 1;
    else if (days <= 30) buckets.d8_30 += 1;
    else if (days <= 90) buckets.d31_90 += 1;
    else buckets.d90plus += 1;
  }

  const overdueWhere: Prisma.WorkOrderWhereInput = {
    AND: [
      base,
      { status: { in: [...OPEN_STATUSES] } },
      { dueAt: { lt: now } },
    ],
  };
  const [overdueTotal, overdueRows] = await Promise.all([
    tx.workOrder.count({ where: overdueWhere }),
    tx.workOrder.findMany({
      where: overdueWhere,
      orderBy: { dueAt: "asc" },
      take: 200,
      select: {
        id: true,
        title: true,
        status: true,
        dueAt: true,
        building: { select: { buildingCode: true, buildingName: true } },
        asset: { select: { assetCode: true, assetName: true } },
        assignee: { select: { name: true } },
      },
    }),
  ]);

  return {
    summary: [
      { key: "openAtT", label: "Belum ditutup pada akhir periode (T)", value: openRows.length, unit: "WO" },
      { key: "overdueNow", label: "Terlambat saat ini", value: overdueTotal, unit: "WO" },
      { key: "bucket0_7", label: "Umur 0–7 hari", value: buckets.d0_7, unit: "WO" },
      { key: "bucket8_30", label: "Umur 8–30 hari", value: buckets.d8_30, unit: "WO" },
      { key: "bucket31_90", label: "Umur 31–90 hari", value: buckets.d31_90, unit: "WO" },
      { key: "bucket90plus", label: "Umur > 90 hari", value: buckets.d90plus, unit: "WO" },
    ],
    tables: [
      {
        name: "aging",
        title: "Umur Backlog",
        columns: [
          { key: "bucket", label: "Ember umur" },
          { key: "count", label: "Jumlah", numeric: true },
        ],
        rows: [
          { bucket: "0–7 hari", count: buckets.d0_7 },
          { bucket: "8–30 hari", count: buckets.d8_30 },
          { bucket: "31–90 hari", count: buckets.d31_90 },
          { bucket: "> 90 hari", count: buckets.d90plus },
        ],
      },
      {
        name: "overdue",
        title: "WO Terlambat Saat Ini (maks. 200)",
        columns: [
          { key: "id", label: "ID" },
          { key: "title", label: "Judul" },
          { key: "asset", label: "Aset" },
          { key: "building", label: "Gedung" },
          { key: "status", label: "Status" },
          { key: "assignee", label: "Petugas" },
          { key: "dueAt", label: "Jatuh tempo" },
          { key: "daysOverdue", label: "Hari terlambat", numeric: true },
        ],
        rows: overdueRows.map((row) => ({
          id: row.id,
          title: row.title,
          asset: `${row.asset.assetCode} — ${row.asset.assetName}`,
          building: `${row.building.buildingCode} — ${row.building.buildingName}`,
          status: row.status,
          assignee: row.assignee?.name ?? "—",
          dueAt: row.dueAt ? row.dueAt.toISOString() : "—",
          daysOverdue: row.dueAt ? Math.floor((now.getTime() - row.dueAt.getTime()) / DAY_MS) : 0,
        })),
        total: overdueTotal,
        truncated: overdueTotal > 200,
      },
    ],
    notes: [
      `T = ${at.toISOString()} (akhir periode, atau sekarang bila periode belum berakhir).`,
      "Belum ditutup pada T = created_at ≤ T dan closed_at/cancelled_at kosong atau > T.",
      "Terlambat saat ini hanya memakai status dan due_at terkini; tidak ada rekonstruksi status historis.",
      ...assetFilterNote(filters),
    ],
    definitions: {
      openAtT: "WO dengan created_at ≤ T, closed_at kosong atau > T, cancelled_at kosong atau > T.",
      aging: "T − created_at, ember 0–7, 8–30, 31–90, lebih dari 90 hari.",
      overdue: "due_at < sekarang dan status OPEN/ASSIGNED/IN_PROGRESS/WAITING_PART.",
    },
  };
}

// ---------------------------------------------------------------------------
// wo-times
// ---------------------------------------------------------------------------

function timeStats(values: (number | null)[]) {
  const valid = values.filter((v): v is number => v !== null);
  return {
    n: valid.length,
    mean: round2(mean(valid)),
    median: round2(median(valid)),
    p90: round2(p90(valid)),
  };
}

export async function runWoTimes(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const base = await baseWhere(auth, filters);

  const [responseRows, workRows, mttrRows] = await Promise.all([
    boundedRows(
      tx.workOrder.findMany({
        where: { AND: [base, { startedAt: { gte: range.start, lt: range.endExclusive } }, { status: { not: "CANCELLED" } }] },
        select: { createdAt: true, startedAt: true },
        take: MAX_FETCH,
      }),
    ),
    boundedRows(
      tx.workOrder.findMany({
        where: { AND: [base, { doneAt: { gte: range.start, lt: range.endExclusive } }, { status: { not: "CANCELLED" } }] },
        select: { startedAt: true, doneAt: true, type: true },
        take: MAX_FETCH,
      }),
    ),
    boundedRows(
      tx.workOrder.findMany({
        where: {
          AND: [
            base,
            { type: "CM" },
            { status: { not: "CANCELLED" } },
            { doneAt: { gte: range.start, lt: range.endExclusive } },
          ],
        },
        select: { createdAt: true, doneAt: true },
        take: MAX_FETCH,
      }),
    ),
  ]);

  const response = timeStats(responseRows.map((r) => hoursBetween(r.createdAt, r.startedAt)));
  const work = timeStats(workRows.map((r) => hoursBetween(r.startedAt, r.doneAt)));
  const mttr = timeStats(mttrRows.map((r) => hoursBetween(r.createdAt, r.doneAt)));
  const doneWithoutStart = workRows.filter((r) => r.startedAt === null).length;

  const metricRow = (name: string, s: ReturnType<typeof timeStats>) => ({
    metric: name,
    n: s.n,
    mean: s.mean ?? "—",
    median: s.median ?? "—",
    p90: s.p90 ?? "—",
  });

  return {
    summary: [
      { ...emptyMetric("responseMean", "Rata-rata waktu respon", "jam"), value: response.mean, state: response.n ? "ok" as const : "undefined" as const },
      { ...emptyMetric("workMean", "Rata-rata waktu pengerjaan", "jam"), value: work.mean, state: work.n ? "ok" as const : "undefined" as const },
      { ...emptyMetric("mttrMean", "Rata-rata MTTR (CM)", "jam"), value: mttr.mean, state: mttr.n ? "ok" as const : "undefined" as const },
      { ...emptyMetric("mttrMedian", "Median MTTR (CM)", "jam"), value: mttr.median, state: mttr.n ? "ok" as const : "undefined" as const },
      { ...emptyMetric("mttrP90", "P90 MTTR (CM)", "jam"), value: mttr.p90, state: mttr.n ? "ok" as const : "undefined" as const },
      { key: "mttrN", label: "Jumlah WO CM selesai (n)", value: mttr.n, unit: "WO" },
    ],
    tables: [
      {
        name: "times",
        title: "Statistik Waktu (jam)",
        columns: [
          { key: "metric", label: "Metrik" },
          { key: "n", label: "n", numeric: true },
          { key: "mean", label: "Rata-rata", numeric: true },
          { key: "median", label: "Median", numeric: true },
          { key: "p90", label: "P90", numeric: true },
        ],
        rows: [
          metricRow("Waktu respon", response),
          metricRow("Waktu pengerjaan", work),
          metricRow("MTTR (CM)", mttr),
        ],
      },
    ],
    notes: [
      "Waktu respon = started_at − created_at (WO dengan started_at di periode).",
      "Waktu pengerjaan = done_at − started_at (WO dengan done_at di periode).",
      "MTTR = done_at − created_at untuk tipe CM, kohor done_at di periode; waktu tunggu part ikut terhitung.",
      `WO selesai tanpa started_at: ${doneWithoutStart}. WO tersebut tidak dihitung 0 pada waktu pengerjaan.`,
      "WO CANCELLED tidak masuk metrik waktu.",
      ...assetFilterNote(filters),
    ],
    definitions: {
      response: "started_at − created_at. Ditampilkan rata-rata, median, P90, dan n.",
      work: "done_at − started_at. Ditampilkan rata-rata, median, P90, dan n.",
      mttr: "done_at − created_at untuk WO tipe CM dengan done_at di dalam periode.",
    },
  };
}

// ---------------------------------------------------------------------------
// pm-compliance
// ---------------------------------------------------------------------------

export async function runPmCompliance(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const now = new Date();
  const base = await baseWhere(auth, filters);
  const dueUpper = now.getTime() < range.endExclusive.getTime()
    ? new Date(now.getTime() + 1)
    : range.endExclusive;
  const pmDue: Prisma.WorkOrderWhereInput = {
    AND: [
      base,
      { type: "PM" },
      { dueAt: { gte: range.start, lt: dueUpper } },
    ],
  };

  const [rows, cancelledCount] = await Promise.all([
    boundedRows(
      tx.workOrder.findMany({
        where: { AND: [pmDue, { status: { not: "CANCELLED" } }] },
        select: {
          dueAt: true,
          doneAt: true,
          status: true,
          buildingId: true,
          building: { select: { buildingCode: true, buildingName: true } },
          asset: {
            select: {
              equipmentType: { select: { equipmentTypeName: true, equipmentFamily: true } },
            },
          },
        },
        take: MAX_FETCH,
      }),
    ),
    tx.workOrder.count({ where: { AND: [pmDue, { status: "CANCELLED" }] } }),
  ]);

  type Group = { due: number; onTime: number; late: number; missed: number };
  const makeGroup = (): Group => ({ due: 0, onTime: 0, late: 0, missed: 0 });
  const byBuilding = new Map<string, Group>();
  const byType = new Map<string, Group>();
  const byFamily = new Map<string, Group>();
  const overall = makeGroup();

  const bump = (group: Group, outcome: "onTime" | "late" | "missed") => {
    group.due += 1;
    group[outcome] += 1;
  };
  const addTo = (map: Map<string, Group>, key: string, outcome: "onTime" | "late" | "missed") => {
    const group = map.get(key) ?? makeGroup();
    bump(group, outcome);
    map.set(key, group);
  };

  for (const row of rows) {
    let outcome: "onTime" | "late" | "missed";
    if (!row.doneAt) outcome = "missed";
    else if (row.dueAt && row.doneAt.getTime() <= row.dueAt.getTime()) outcome = "onTime";
    else outcome = "late";
    bump(overall, outcome);
    addTo(byBuilding, `${row.building.buildingCode} — ${row.building.buildingName}`, outcome);
    addTo(byType, row.asset.equipmentType.equipmentTypeName, outcome);
    addTo(byFamily, row.asset.equipmentType.equipmentFamily ?? "—", outcome);
  }

  const compliance = rate(overall.onTime, overall.due);
  const groupRows = (map: Map<string, Group>, keyName: string) =>
    [...map.entries()]
      .map(([name, g]) => ({
        [keyName]: name,
        due: g.due,
        onTime: g.onTime,
        late: g.late,
        missed: g.missed,
        compliance: rate(g.onTime, g.due),
      }))
      .sort((a, b) => b.due - a.due);

  return {
    summary: [
      { key: "due", label: "PM jatuh tempo dalam periode", value: overall.due, unit: "WO" },
      { key: "onTime", label: "PM tepat waktu", value: overall.onTime, unit: "WO" },
      { key: "late", label: "Terlambat selesai", value: overall.late, unit: "WO" },
      { key: "missed", label: "Terlewat (belum selesai)", value: overall.missed, unit: "WO" },
      {
        key: "compliance",
        label: "PM Compliance",
        value: compliance,
        unit: "%",
        state: compliance === null ? "undefined" : "ok",
        hint: "PM selesai tepat waktu ÷ PM jatuh tempo (tidak dibatalkan)",
      },
      { key: "cancelled", label: "PM dibatalkan (terpisah)", value: cancelledCount, unit: "WO" },
    ],
    tables: [
      {
        name: "by-building",
        title: "Kepatuhan PM per Gedung",
        columns: [
          { key: "building", label: "Gedung" },
          { key: "due", label: "Jatuh tempo", numeric: true },
          { key: "onTime", label: "Tepat waktu", numeric: true },
          { key: "late", label: "Terlambat", numeric: true },
          { key: "missed", label: "Terlewat", numeric: true },
          { key: "compliance", label: "Compliance %", numeric: true },
        ],
        rows: groupRows(byBuilding, "building"),
      },
      {
        name: "by-type",
        title: "Kepatuhan PM per Tipe Peralatan",
        columns: [
          { key: "type", label: "Tipe" },
          { key: "due", label: "Jatuh tempo", numeric: true },
          { key: "onTime", label: "Tepat waktu", numeric: true },
          { key: "late", label: "Terlambat", numeric: true },
          { key: "missed", label: "Terlewat", numeric: true },
          { key: "compliance", label: "Compliance %", numeric: true },
        ],
        rows: groupRows(byType, "type"),
      },
      {
        name: "by-family",
        title: "Kepatuhan PM per Family",
        columns: [
          { key: "family", label: "Family" },
          { key: "due", label: "Jatuh tempo", numeric: true },
          { key: "onTime", label: "Tepat waktu", numeric: true },
          { key: "late", label: "Terlambat", numeric: true },
          { key: "missed", label: "Terlewat", numeric: true },
          { key: "compliance", label: "Compliance %", numeric: true },
        ],
        rows: groupRows(byFamily, "family"),
      },
    ],
    notes: [
      "Populasi = WO PM tidak dibatalkan dengan due_at di dalam periode dan due_at ≤ sekarang.",
      "Hanya WO PM yang sudah dibuat yang terhitung; jadwal PM yang tidak menghasilkan WO tidak tercakup.",
      "PM dibatalkan ditampilkan terpisah agar tidak mempercantik angka kepatuhan.",
      ...assetFilterNote(filters),
    ],
    definitions: {
      population: "WO tipe PM, status bukan CANCELLED, due_at dalam periode dan due_at ≤ sekarang.",
      onTime: "done_at ≤ due_at.",
      late: "done_at > due_at.",
      missed: "belum selesai (done_at kosong) dan sudah melewati due_at.",
      compliance: "tepat waktu ÷ populasi × 100%; null bila populasi nol.",
    },
  };
}

// ---------------------------------------------------------------------------
// pm-overdue
// ---------------------------------------------------------------------------

export async function runPmOverdue(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const base = await baseWhere(auth, filters);
  const now = new Date();
  const where: Prisma.WorkOrderWhereInput = {
    AND: [
      base,
      { type: "PM" },
      { status: { in: [...OPEN_STATUSES] } },
      { dueAt: { lt: now } },
    ],
  };
  const [total, rows] = await Promise.all([
    tx.workOrder.count({ where }),
    tx.workOrder.findMany({
      where,
      orderBy: { dueAt: "asc" },
      take: 200,
      select: {
        id: true,
        title: true,
        status: true,
        dueAt: true,
        building: { select: { buildingCode: true, buildingName: true } },
        asset: { select: { assetCode: true, assetName: true } },
        assignee: { select: { name: true } },
      },
    }),
  ]);

  const mapped = rows.map((row) => ({
    id: row.id,
    title: row.title,
    asset: `${row.asset.assetCode} — ${row.asset.assetName}`,
    building: `${row.building.buildingCode} — ${row.building.buildingName}`,
    status: row.status,
    assignee: row.assignee?.name ?? "—",
    dueAt: row.dueAt ? row.dueAt.toISOString() : "—",
    daysOverdue: row.dueAt ? Math.floor((now.getTime() - row.dueAt.getTime()) / DAY_MS) : 0,
  }));

  return {
    summary: [
      { key: "total", label: "PM terlambat saat ini", value: total, unit: "WO" },
      { key: "oldest", label: "Keterlambatan terlama", value: mapped[0]?.daysOverdue ?? 0, unit: "hari" },
    ],
    tables: [
      {
        name: "overdue",
        title: "WO PM Terlambat (maks. 200)",
        columns: [
          { key: "id", label: "ID" },
          { key: "title", label: "Judul" },
          { key: "asset", label: "Aset" },
          { key: "building", label: "Gedung" },
          { key: "status", label: "Status" },
          { key: "assignee", label: "Petugas" },
          { key: "dueAt", label: "Jatuh tempo" },
          { key: "daysOverdue", label: "Hari terlambat", numeric: true },
        ],
        rows: mapped,
        total,
        truncated: total > 200,
      },
    ],
    notes: ["Hanya WO PM berstatus OPEN, ASSIGNED, IN_PROGRESS, atau WAITING_PART dengan due_at < sekarang."],
    definitions: {
      overdue: "WO tipe PM berstatus OPEN..WAITING_PART dengan due_at < sekarang, urut keterlambatan terbanyak.",
    },
  };
}

// ---------------------------------------------------------------------------
// cost
// ---------------------------------------------------------------------------

export async function runCost(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const base = await baseWhere(auth, filters);
  const top = filters.top ?? 20;

  const rows = await boundedRows(
    tx.workOrder.findMany({
      where: {
        AND: [
          base,
          { status: "CLOSED" },
          { closedAt: { gte: range.start, lt: range.endExclusive } },
        ],
      },
      select: {
        id: true,
        type: true,
        actualCost: true,
        buildingId: true,
        assetId: true,
        closedAt: true,
        building: { select: { buildingCode: true, buildingName: true } },
        asset: { select: { assetCode: true, assetName: true } },
      },
      take: MAX_FETCH,
    }),
  );

  let total = new Prisma.Decimal(0);
  let withCost = 0;
  let withoutCost = 0;
  const byBuilding = new Map<string, { total: Prisma.Decimal; count: number }>();
  const byType = new Map<string, { total: Prisma.Decimal; count: number }>();
  const byAsset = new Map<
    number,
    { label: string; total: Prisma.Decimal; count: number }
  >();
  for (const row of rows) {
    if (!row.actualCost) {
      withoutCost += 1;
      continue;
    }
    withCost += 1;
    total = total.plus(row.actualCost);
    const buildingKey = `${row.building.buildingCode} — ${row.building.buildingName}`;
    const b = byBuilding.get(buildingKey) ?? { total: new Prisma.Decimal(0), count: 0 };
    b.total = b.total.plus(row.actualCost);
    b.count += 1;
    byBuilding.set(buildingKey, b);
    const t = byType.get(row.type) ?? { total: new Prisma.Decimal(0), count: 0 };
    t.total = t.total.plus(row.actualCost);
    t.count += 1;
    byType.set(row.type, t);
    const a = byAsset.get(row.assetId) ?? {
      label: `${row.asset.assetCode} — ${row.asset.assetName}`,
      total: new Prisma.Decimal(0),
      count: 0,
    };
    a.total = a.total.plus(row.actualCost);
    a.count += 1;
    byAsset.set(row.assetId, a);
  }

  const avg = withCost > 0 ? total.dividedBy(withCost).toDecimalPlaces(2) : null;
  const money = (value: Prisma.Decimal) => value.toFixed(2);

  return {
    summary: [
      { key: "totalCost", label: "Total biaya (WO CLOSED dengan biaya)", value: money(total), unit: "IDR" },
      { key: "woWithCost", label: "WO dengan biaya", value: withCost, unit: "WO" },
      { key: "woWithoutCost", label: "WO tanpa biaya (tidak dijumlahkan)", value: withoutCost, unit: "WO" },
      {
        key: "avgCost",
        label: "Rata-rata biaya per WO berbiaya",
        value: avg ? money(avg) : null,
        unit: "IDR",
        state: avg ? "ok" : "undefined",
      },
    ],
    tables: [
      {
        name: "by-building",
        title: "Biaya per Gedung",
        columns: [
          { key: "building", label: "Gedung" },
          { key: "count", label: "WO berbiaya", numeric: true },
          { key: "total", label: "Total (IDR)", numeric: true },
        ],
        rows: [...byBuilding.entries()]
          .sort((a, b) => b[1].total.comparedTo(a[1].total))
          .map(([building, v]) => ({ building, count: v.count, total: money(v.total) })),
      },
      {
        name: "by-type",
        title: "Biaya per Tipe WO",
        columns: [
          { key: "type", label: "Tipe" },
          { key: "count", label: "WO berbiaya", numeric: true },
          { key: "total", label: "Total (IDR)", numeric: true },
        ],
        rows: [...byType.entries()]
          .sort((a, b) => b[1].total.comparedTo(a[1].total))
          .map(([type, v]) => ({ type, count: v.count, total: money(v.total) })),
      },
      {
        name: "by-asset",
        title: `Biaya per Aset (${top} teratas)`,
        columns: [
          { key: "asset", label: "Aset" },
          { key: "count", label: "WO berbiaya", numeric: true },
          { key: "total", label: "Total (IDR)", numeric: true },
        ],
        rows: [...byAsset.values()]
          .sort((a, b) => b.total.comparedTo(a.total))
          .slice(0, top)
          .map((v) => ({ asset: v.label, count: v.count, total: money(v.total) })),
      },
    ],
    notes: [
      `Biaya diambil dari actual_cost WO CLOSED dengan closed_at di dalam periode. ${withoutCost} WO CLOSED tanpa biaya tidak dijumlahkan.`,
      "Biaya suku cadang dan tenaga kerja belum tersedia di skema; total hanya mencakup actual_cost yang tercatat.",
      ...assetFilterNote(filters),
    ],
    definitions: {
      totalCost: "Jumlah actual_cost WO berstatus CLOSED dengan closed_at di dalam periode. Nilai dalam Decimal, dikirim sebagai string.",
      tanpaBiaya: "WO CLOSED dengan closed_at di dalam periode tetapi actual_cost kosong; dihitung terpisah.",
      avgCost: "Total biaya ÷ jumlah WO berbiaya; null bila tidak ada WO berbiaya.",
    },
  };
}

// ---------------------------------------------------------------------------
// repeat-failures
// ---------------------------------------------------------------------------

export async function runRepeatFailures(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const base = await baseWhere(auth, filters);
  const minCount = filters.minCount ?? 3;

  const rows = await boundedRows(
    tx.workOrder.findMany({
      where: {
        AND: [
          base,
          { type: "CM" },
          { status: { not: "CANCELLED" } },
          { createdAt: { gte: range.start, lt: range.endExclusive } },
        ],
      },
      select: {
        id: true,
        title: true,
        createdAt: true,
        assetId: true,
        building: { select: { buildingCode: true, buildingName: true } },
        asset: { select: { assetCode: true, assetName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: MAX_FETCH,
    }),
  );

  type Group = {
    assetCode: string;
    assetName: string;
    building: string;
    count: number;
    first: Date;
    last: Date;
    latest: { id: number; title: string; createdAt: Date }[];
  };
  const map = new Map<number, Group>();
  for (const row of rows) {
    let g = map.get(row.assetId);
    if (!g) {
      g = {
        assetCode: row.asset.assetCode,
        assetName: row.asset.assetName,
        building: `${row.building.buildingCode} — ${row.building.buildingName}`,
        count: 0,
        first: row.createdAt,
        last: row.createdAt,
        latest: [],
      };
      map.set(row.assetId, g);
    }
    g.count += 1;
    if (row.createdAt < g.first) g.first = row.createdAt;
    if (row.createdAt > g.last) g.last = row.createdAt;
    if (g.latest.length < 5) g.latest.push({ id: row.id, title: row.title, createdAt: row.createdAt });
  }

  const assets = [...map.values()]
    .filter((g) => g.count >= minCount)
    .sort((a, b) => b.count - a.count || b.last.getTime() - a.last.getTime());

  const tableRows = assets.slice(0, 100).map((g) => ({
    asset: `${g.assetCode} — ${g.assetName}`,
    building: g.building,
    count: g.count,
    firstAt: g.first.toISOString(),
    lastAt: g.last.toISOString(),
    latest: g.latest.map((w) => `#${w.id} ${w.title}`).join(" | "),
  }));

  return {
    summary: [
      { key: "assets", label: `Aset dengan ≥ ${minCount} kerusakan`, value: assets.length, unit: "aset" },
      { key: "failures", label: "Total WO CM pada aset tersebut", value: assets.reduce((s, g) => s + g.count, 0), unit: "WO" },
      { key: "minCount", label: "Ambang minimum", value: minCount, unit: "WO" },
    ],
    tables: [
      {
        name: "repeat",
        title: `Aset dengan Kerusakan Berulang (maks. 100)`,
        columns: [
          { key: "asset", label: "Aset" },
          { key: "building", label: "Gedung" },
          { key: "count", label: "Jumlah WO CM", numeric: true },
          { key: "firstAt", label: "Pertama" },
          { key: "lastAt", label: "Terakhir" },
          { key: "latest", label: "5 WO terakhir" },
        ],
        rows: tableRows,
        total: assets.length,
        truncated: assets.length > 100,
      },
    ],
    notes: [
      "Hanya WO tipe CM yang tidak dibatalkan, dengan created_at di dalam periode.",
      "Pengelompokan per aset; ambang minCount dapat diatur 2–20 (bawaan 3).",
      ...assetFilterNote(filters),
    ],
    definitions: {
      repeat: `Aset dengan jumlah WO CM tidak dibatalkan (created_at dalam periode) ≥ minCount (bawaan 3).`,
    },
  };
}

// ---------------------------------------------------------------------------
// performance
// ---------------------------------------------------------------------------

export async function runPerformance(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const base = await baseWhere(auth, filters);
  const selfOnly = !hasPermission(auth, "report:read");
  const assigneeConstraint: Prisma.WorkOrderWhereInput = selfOnly
    ? { assigneeId: auth.userId }
    : { assigneeId: { not: null } };

  const [doneRows, activeRows] = await Promise.all([
    boundedRows(
      tx.workOrder.findMany({
        where: {
          AND: [
            base,
            assigneeConstraint,
            { status: { not: "CANCELLED" } },
            { doneAt: { gte: range.start, lt: range.endExclusive } },
          ],
        },
        select: {
          assigneeId: true,
          doneAt: true,
          dueAt: true,
          startedAt: true,
          reworkCount: true,
        },
        take: MAX_FETCH,
      }),
    ),
    tx.workOrder.groupBy({
      by: ["assigneeId"],
      where: {
        AND: [
          base,
          assigneeConstraint,
          { status: { in: [...OPEN_STATUSES] } },
        ],
      },
      _count: { _all: true },
    }),
  ]);

  type Agg = {
    completed: number;
    onTime: number;
    withDue: number;
    noRework: number;
    workHours: number[];
    active: number;
  };
  const agg = new Map<number, Agg>();
  const getAgg = (id: number): Agg => {
    let a = agg.get(id);
    if (!a) {
      a = { completed: 0, onTime: 0, withDue: 0, noRework: 0, workHours: [], active: 0 };
      agg.set(id, a);
    }
    return a;
  };

  for (const row of doneRows) {
    if (row.assigneeId === null) continue;
    const a = getAgg(row.assigneeId);
    a.completed += 1;
    if (row.reworkCount === 0) a.noRework += 1;
    if (row.dueAt && row.doneAt) {
      a.withDue += 1;
      if (row.doneAt.getTime() <= row.dueAt.getTime()) a.onTime += 1;
    }
    const h = hoursBetween(row.startedAt, row.doneAt);
    if (h !== null) a.workHours.push(h);
  }
  for (const row of activeRows) {
    if (row.assigneeId === null) continue;
    getAgg(row.assigneeId).active = row._count._all;
  }

  const userIds = [...agg.keys()];
  const users = userIds.length
    ? await tx.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      })
    : [];
  const userMap = new Map(users.map((u) => [u.id, u.name]));

  const tableRows = [...agg.entries()]
    .map(([id, a]) => ({
      technician: userMap.get(id) ?? `#${id}`,
      completed: a.completed,
      onTime: rate(a.onTime, a.withDue),
      noRework: rate(a.noRework, a.completed),
      medianWorkHours: round2(median(a.workHours)),
      active: a.active,
      lowSample: a.completed < 5,
    }))
    .sort((a, b) => b.completed - a.completed);

  const totalCompleted = doneRows.length;
  const lowSampleCount = tableRows.filter((r) => r.lowSample).length;

  return {
    summary: [
      { key: "technicians", label: "Petugas dengan aktivitas", value: tableRows.length, unit: "orang" },
      { key: "completed", label: "WO selesai dalam periode", value: totalCompleted, unit: "WO" },
      { key: "lowSample", label: "Petugas dengan sampel < 5", value: lowSampleCount, unit: "orang" },
    ],
    tables: [
      {
        name: "performance",
        title: "Kinerja Petugas",
        columns: [
          { key: "technician", label: "Petugas" },
          { key: "completed", label: "Selesai", numeric: true },
          { key: "onTime", label: "Tepat waktu %", numeric: true },
          { key: "noRework", label: "Tanpa pengerjaan ulang %", numeric: true },
          { key: "medianWorkHours", label: "Median waktu pengerjaan (jam)", numeric: true },
          { key: "active", label: "Sedang dikerjakan", numeric: true },
          { key: "lowSample", label: "Sampel rendah (< 5)", numeric: false },
        ],
        rows: tableRows,
      },
    ],
    notes: [
      "Atribusi memakai assignee_id saat ini; WO yang berpindah petugas dikreditkan ke petugas terakhir.",
      "Persentase tepat waktu memakai WO selesai yang memiliki due_at; tanpa pengerjaan ulang = rework_count 0.",
      "n < 5 ditandai lowSample. Tidak ada skor gabungan atau peringkat otomatis.",
      ...(selfOnly ? ["Petugas hanya dapat melihat kinerjanya sendiri."] : []),
      ...assetFilterNote(filters),
    ],
    definitions: {
      completed: "WO dengan done_at di dalam periode dan assignee_id terisi.",
      onTime: "WO selesai dengan due_at yang done_at ≤ due_at ÷ WO selesai dengan due_at × 100%.",
      noRework: "WO selesai dengan rework_count = 0 ÷ total WO selesai × 100%.",
      medianWork: "Median done_at − started_at (jam) untuk WO selesai dengan started_at.",
      active: "WO berstatus OPEN/ASSIGNED/IN_PROGRESS/WAITING_PART saat ini.",
    },
  };
}
