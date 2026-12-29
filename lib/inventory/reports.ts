import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";
import type { ReportFilters, ReportPayload } from "@/lib/reports/types";
import { buildBuckets, bucketKey, periodToUtcRange } from "@/lib/reports/period";
import { inventoryBalancesScope, inventoryMovementsScope } from "./scope";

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

function invalidInput(message: string): never {
  const error = new Error(message);
  Object.assign(error, { code: "INVALID_INPUT" });
  throw error;
}

function rejectUnsupportedFilters(filters: ReportFilters): void {
  if (filters.floorId || filters.categoryId) {
    invalidInput("Filter lantai/kategori aset tidak berlaku untuk laporan inventory; gunakan kategori part");
  }
}

function partFilter(filters: ReportFilters): Prisma.SparePartWhereInput {
  const part: Prisma.SparePartWhereInput = {};
  if (filters.partCategory) part.category = { equals: filters.partCategory, mode: "insensitive" };
  if (filters.typeId) {
    part.equipmentTypes = { some: { equipmentTypeId: filters.typeId } };
  }
  return part;
}

function movementWhere(auth: AuthContext, filters: ReportFilters): Prisma.StockMovementWhereInput {
  rejectUnsupportedFilters(filters);
  const and: Prisma.StockMovementWhereInput[] = [
    inventoryMovementsScope(auth),
    { status: "POSTED" },
  ];
  if (filters.buildingId !== "ALL") and.push({ buildingId: filters.buildingId });
  if (filters.partId) and.push({ partId: filters.partId });
  const part = partFilter(filters);
  if (Object.keys(part).length > 0) and.push({ part: { is: part } });
  return { AND: and };
}

function balanceWhere(auth: AuthContext, filters: ReportFilters): Prisma.StockBalanceWhereInput {
  rejectUnsupportedFilters(filters);
  const and: Prisma.StockBalanceWhereInput[] = [inventoryBalancesScope(auth)];
  if (filters.buildingId !== "ALL") and.push({ buildingId: filters.buildingId });
  if (filters.partId) and.push({ partId: filters.partId });
  const part = partFilter(filters);
  if (Object.keys(part).length > 0) and.push({ part: { is: part } });
  return { AND: and };
}

export async function runInventoryMovements(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const range = periodToUtcRange(filters.from, filters.to);
  const where: Prisma.StockMovementWhereInput = {
    AND: [movementWhere(auth, filters), { occurredAt: { gte: range.start, lt: range.endExclusive } }],
  };

  const [byBuilding, byPart, timeline] = await Promise.all([
    tx.stockMovement.groupBy({
      by: ["buildingId", "type"],
      where,
      _sum: { qty: true },
      _count: { _all: true },
    }),
    tx.stockMovement.groupBy({
      by: ["partId", "type"],
      where,
      _sum: { qty: true },
      _count: { _all: true },
      orderBy: { partId: "asc" },
      take: 1000,
    }),
    boundedRows(
      tx.stockMovement.findMany({
        where,
        select: { occurredAt: true, type: true, qty: true },
        take: MAX_FETCH,
      }),
    ),
  ]);

  const buildingIds = [...new Set(byBuilding.map((r) => r.buildingId))];
  const partIds = [...new Set(byPart.map((r) => r.partId))];
  const [buildings, parts] = await Promise.all([
    buildingIds.length
      ? tx.building.findMany({
          where: { id: { in: buildingIds } },
          select: { id: true, buildingCode: true, buildingName: true },
        })
      : [],
    partIds.length
      ? tx.sparePart.findMany({
          where: { id: { in: partIds } },
          select: { id: true, code: true, name: true, unit: true },
        })
      : [],
  ]);
  const buildingMap = new Map(buildings.map((b) => [b.id, b]));
  const partMap = new Map(parts.map((p) => [p.id, p]));

  type Bucket = { in: number; out: number; adjust: number; count: number };
  const buildingAgg = new Map<number, Bucket>();
  for (const row of byBuilding) {
    const agg = buildingAgg.get(row.buildingId) ?? { in: 0, out: 0, adjust: 0, count: 0 };
    const qty = row._sum.qty ?? 0;
    if (row.type === "IN") agg.in += qty;
    else if (row.type === "OUT") agg.out += Math.abs(qty);
    else agg.adjust += qty;
    agg.count += row._count._all;
    buildingAgg.set(row.buildingId, agg);
  }

  type PartAgg = { in: number; out: number; adjust: number; count: number };
  const partAgg = new Map<number, PartAgg>();
  for (const row of byPart) {
    const agg = partAgg.get(row.partId) ?? { in: 0, out: 0, adjust: 0, count: 0 };
    const qty = row._sum.qty ?? 0;
    if (row.type === "IN") agg.in += qty;
    else if (row.type === "OUT") agg.out += Math.abs(qty);
    else agg.adjust += qty;
    agg.count += row._count._all;
    partAgg.set(row.partId, agg);
  }

  const buckets = buildBuckets(filters.from, filters.to, filters.bucket);
  const inByBucket = new Map<string, number>();
  const outByBucket = new Map<string, number>();
  let totalIn = 0;
  let totalOut = 0;
  let totalAdjust = 0;
  for (const row of timeline) {
    const qty = Math.abs(row.qty);
    const key = bucketKey(row.occurredAt, filters.bucket);
    if (row.type === "IN") {
      totalIn += qty;
      inByBucket.set(key, (inByBucket.get(key) ?? 0) + qty);
    } else if (row.type === "OUT") {
      totalOut += qty;
      outByBucket.set(key, (outByBucket.get(key) ?? 0) + qty);
    } else {
      totalAdjust += row.qty;
    }
  }

  return {
    summary: [
      { key: "in", label: "Total qty masuk", value: totalIn, unit: "qty" },
      { key: "out", label: "Total qty keluar", value: totalOut, unit: "qty" },
      { key: "adjust", label: "Penyesuaian net", value: totalAdjust, unit: "qty" },
      { key: "movements", label: "Transaksi stok", value: timeline.length, unit: "transaksi" },
    ],
    tables: [
      {
        name: "by-building",
        title: "Mutasi per Gedung",
        columns: [
          { key: "building", label: "Gedung" },
          { key: "in", label: "Masuk", numeric: true },
          { key: "out", label: "Keluar", numeric: true },
          { key: "adjust", label: "Penyesuaian net", numeric: true },
          { key: "count", label: "Transaksi", numeric: true },
        ],
        rows: [...buildingAgg.entries()]
          .map(([id, agg]) => {
            const b = buildingMap.get(id);
            return {
              building: b ? `${b.buildingCode} — ${b.buildingName}` : `#${id}`,
              in: agg.in,
              out: agg.out,
              adjust: agg.adjust,
              count: agg.count,
            };
          })
          .sort((a, b) => b.count - a.count),
      },
      {
        name: "by-part",
        title: "Mutasi per Item (maks. 1000)",
        columns: [
          { key: "part", label: "Item" },
          { key: "unit", label: "Satuan" },
          { key: "in", label: "Masuk", numeric: true },
          { key: "out", label: "Keluar", numeric: true },
          { key: "adjust", label: "Penyesuaian net", numeric: true },
          { key: "count", label: "Transaksi", numeric: true },
        ],
        rows: [...partAgg.entries()]
          .map(([id, agg]) => {
            const p = partMap.get(id);
            return {
              part: p ? `${p.code} — ${p.name}` : `#${id}`,
              unit: p?.unit ?? "—",
              in: agg.in,
              out: agg.out,
              adjust: agg.adjust,
              count: agg.count,
            };
          })
          .sort((a, b) => b.out - a.out),
        total: partAgg.size,
        truncated: byPart.length >= 1000,
      },
    ],
    series: [
      {
        key: "in",
        name: "Qty masuk",
        unit: "qty",
        chart: "bar",
        points: buckets.map((b) => ({ label: b.label, value: inByBucket.get(b.key) ?? 0 })),
      },
      {
        key: "out",
        name: "Qty keluar",
        unit: "qty",
        chart: "bar",
        points: buckets.map((b) => ({ label: b.label, value: outByBucket.get(b.key) ?? 0 })),
      },
    ],
    notes: [
      "Hanya transaksi POSTED yang dihitung. Qty keluar ditampilkan sebagai nilai absolut.",
      "Kuantitas tidak dijumlahkan lintas satuan yang berbeda; lihat tabel per item untuk satuannya.",
      "Nilai biaya/konsumsi tidak tersedia karena transaksi stok tidak menyimpan nilai biaya.",
    ],
    definitions: {
      in: "Jumlah qty movement POSTED bertipe IN pada periode dan filter.",
      out: "Jumlah |qty| movement POSTED bertipe OUT pada periode dan filter.",
      adjust: "Penyesuaian net (qty ADJUST) pada periode dan filter.",
    },
  };
}

export async function runInventoryCritical(
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportPayload> {
  const where = balanceWhere(auth, filters);
  const balances = await boundedRows(
    tx.stockBalance.findMany({
      where,
      select: {
        id: true,
        qty: true,
        reservedQty: true,
        partId: true,
        buildingId: true,
        part: {
          select: {
            code: true,
            name: true,
            unit: true,
            minStock: true,
            category: true,
            isActive: true,
          },
        },
        building: { select: { buildingCode: true, buildingName: true } },
      },
      take: MAX_FETCH,
    }),
  );

  const critical = balances
    .filter((row) => row.part.isActive && row.qty <= row.part.minStock)
    .map((row) => ({
      part: `${row.part.code} — ${row.part.name}`,
      category: row.part.category ?? "—",
      building: `${row.building.buildingCode} — ${row.building.buildingName}`,
      unit: row.part.unit,
      onHand: row.qty,
      available: row.qty - row.reservedQty,
      minStock: row.part.minStock,
      deficit: row.part.minStock - row.qty,
      status: row.qty <= 0 ? "OUT_OF_STOCK" : "LOW_STOCK",
    }))
    .sort((a, b) => b.deficit - a.deficit || b.onHand - a.onHand);

  const outOfStock = critical.filter((r) => r.status === "OUT_OF_STOCK").length;
  const lowStock = critical.length - outOfStock;

  return {
    summary: [
      { key: "critical", label: "Saldo kritis (≤ min stock)", value: critical.length, unit: "baris" },
      { key: "low", label: "Low stock", value: lowStock, unit: "baris" },
      { key: "out", label: "Out of stock", value: outOfStock, unit: "baris" },
      { key: "totalBalances", label: "Total baris saldo diperiksa", value: balances.length, unit: "baris" },
    ],
    tables: [
      {
        name: "critical",
        title: "Stok Kritis (potret saat ini, maks. 500)",
        columns: [
          { key: "part", label: "Item" },
          { key: "category", label: "Kategori" },
          { key: "building", label: "Gedung" },
          { key: "unit", label: "Satuan" },
          { key: "onHand", label: "On hand", numeric: true },
          { key: "available", label: "Available", numeric: true },
          { key: "minStock", label: "Min", numeric: true },
          { key: "deficit", label: "Defisit", numeric: true },
          { key: "status", label: "Status" },
        ],
        rows: critical.slice(0, 500),
        total: critical.length,
        truncated: critical.length > 500,
      },
    ],
    notes: [
      "Potret saldo stok saat laporan dijalankan (bukan rata-rata historis).",
      "Hanya part aktif dengan qty ≤ min_stock yang ditampilkan. Qty ≤ 0 diklasifikasikan OUT_OF_STOCK.",
      "Nilai inventori dan inventory turnover tidak tersedia karena tidak ada valuasi persediaan historis yang valid.",
    ],
    definitions: {
      critical: "Saldo part aktif per gedung dengan qty ≤ min_stock part.",
      out: "Saldo kritis dengan qty ≤ 0.",
      low: "Saldo kritis dengan 0 < qty ≤ min_stock.",
    },
  };
}
