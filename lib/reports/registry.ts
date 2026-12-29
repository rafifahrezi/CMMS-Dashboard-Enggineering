import type { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import type { AuthContext } from "@/lib/types/auth";
import { recordAudit } from "@/lib/security/audit";
import {
  baseReportSchema,
  costReportSchema,
  inventoryReportSchema,
  repeatFailuresSchema,
} from "@/lib/reports/schemas";
import { runInReportTransaction, ReportError } from "@/lib/reports/runner";
import {
  REPORT_DEFINITION_VERSION,
  REPORT_TIMEZONE,
  type ReportFilters,
  type ReportMeta,
  type ReportPayload,
  type ReportResult,
  type ReportRunner,
  type ReportScopeKind,
} from "@/lib/reports/types";
import { runAssetsSummary } from "@/lib/assets/reports";
import { runWrSummary } from "@/lib/work-requests/reports";
import {
  runCost,
  runPmCompliance,
  runPmOverdue,
  runPerformance,
  runRepeatFailures,
  runWoBacklog,
  runWoSummary,
  runWoTimes,
} from "@/lib/work-orders/reports";
import { runInventoryCritical, runInventoryMovements } from "@/lib/inventory/reports";

export type ReportCategory =
  | "assets"
  | "work-requests"
  | "work-orders"
  | "maintenance"
  | "cost"
  | "performance"
  | "inventory";

export type ReportEntry = {
  key: string;
  title: string;
  description: string;
  category: ReportCategory;
  needs: readonly string[];
  input: z.ZodType;
  run: ReportRunner;
  sensitive?: boolean;
  definitions: Record<string, string>;
};

export type ReportCatalogItem = {
  key: string;
  title: string;
  description: string;
  category: ReportCategory;
  sensitive: boolean;
};

export const REPORT_ENTRIES: readonly ReportEntry[] = [
  {
    key: "assets-summary",
    title: "Ringkasan Aset",
    description: "Aset per gedung × status, kategori, dan tipe; ditambah serta dipensiunkan dalam periode.",
    category: "assets",
    needs: ["asset.list"],
    input: baseReportSchema,
    run: runAssetsSummary,
    definitions: {
      source: "Tabel assets; potret saat laporan dibuat.",
    },
  },
  {
    key: "wr-summary",
    title: "Ringkasan Work Request",
    description: "Volume, status, prioritas, waktu triase, dan antrean NEW yang menua.",
    category: "work-requests",
    needs: ["wr:read"],
    input: baseReportSchema,
    run: runWrSummary,
    definitions: { source: "Tabel work_requests dengan scope modul Work Request." },
  },
  {
    key: "wo-summary",
    title: "Ringkasan Work Order",
    description: "WO dibuat, ditutup, dibatalkan, tepat waktu; per tipe, prioritas, gedung, dan tren.",
    category: "work-orders",
    needs: ["wo:read"],
    input: baseReportSchema,
    run: runWoSummary,
    definitions: { source: "Tabel work_orders dengan scope modul Work Order." },
  },
  {
    key: "wo-backlog",
    title: "Backlog Work Order",
    description: "WO belum ditutup pada akhir periode, umur backlog, dan WO terlambat saat ini.",
    category: "work-orders",
    needs: ["wo:read"],
    input: baseReportSchema,
    run: runWoBacklog,
    definitions: { source: "Tabel work_orders; tidak ada tabel riwayat status." },
  },
  {
    key: "wo-times",
    title: "Waktu & MTTR",
    description: "Waktu respon, waktu pengerjaan, dan MTTR (CM) dengan rata-rata, median, P90, dan n.",
    category: "work-orders",
    needs: ["wo:read"],
    input: baseReportSchema,
    run: runWoTimes,
    definitions: { source: "Kolom created_at, started_at, done_at, type pada work_orders." },
  },
  {
    key: "pm-compliance",
    title: "Kepatuhan PM",
    description: "PM tepat waktu, terlambat selesai, terlewat, dan dibatalkan; per gedung, tipe, family.",
    category: "maintenance",
    needs: ["wo:read"],
    input: baseReportSchema,
    run: runPmCompliance,
    definitions: { source: "WO tipe PM (due_at, done_at, status). Tabel jadwal PM tidak dibaca." },
  },
  {
    key: "pm-overdue",
    title: "PM Terlambat",
    description: "WO PM berstatus terbuka dengan due_at yang sudah lewat, urut keterlambatan.",
    category: "maintenance",
    needs: ["wo:read"],
    input: baseReportSchema,
    run: runPmOverdue,
    definitions: { source: "work_orders tipe PM; status dan due_at terkini." },
  },
  {
    key: "cost",
    title: "Analisis Biaya",
    description: "Biaya actual_cost WO CLOSED per gedung, tipe, aset, dan periode.",
    category: "cost",
    needs: ["wo:read", "wo:cost-read"],
    input: costReportSchema,
    run: runCost,
    sensitive: true,
    definitions: { source: "Kolom actual_cost pada work_orders; WO tanpa biaya dihitung terpisah." },
  },
  {
    key: "repeat-failures",
    title: "Kerusakan Berulang",
    description: "Aset dengan jumlah WO CM berulang dalam periode (ambang dapat diatur).",
    category: "work-orders",
    needs: ["wo:read"],
    input: repeatFailuresSchema,
    run: runRepeatFailures,
    definitions: { source: "work_orders tipe CM tidak dibatalkan, dikelompokkan per aset." },
  },
  {
    key: "performance",
    title: "Kinerja Petugas",
    description: "WO selesai, tepat waktu, tanpa pengerjaan ulang, median waktu, dan beban aktif.",
    category: "performance",
    needs: ["wo:read"],
    input: baseReportSchema,
    run: runPerformance,
    sensitive: true,
    definitions: { source: "work_orders berdasarkan assignee_id saat ini. n < 5 ditandai." },
  },
  {
    key: "inventory-movements",
    title: "Mutasi & Konsumsi Stok",
    description: "Qty masuk, keluar, penyesuaian per gedung dan per item pada periode.",
    category: "inventory",
    needs: ["inv:read"],
    input: inventoryReportSchema,
    run: runInventoryMovements,
    definitions: { source: "stock_movements POSTED dengan scope Inventory." },
  },
  {
    key: "inventory-critical",
    title: "Stok Kritis",
    description: "Saldo stok saat ini ≤ min stock per gedung; low stock dan out of stock.",
    category: "inventory",
    needs: ["inv:read"],
    input: inventoryReportSchema,
    run: runInventoryCritical,
    definitions: { source: "stock_balances + spare_parts.min_stock; potret saat ini." },
  },
] as const;

const ENTRY_MAP = new Map(REPORT_ENTRIES.map((entry) => [entry.key, entry]));

export function getReportEntry(key: string): ReportEntry | undefined {
  return ENTRY_MAP.get(key);
}

export function canRunReport(auth: AuthContext, entry: ReportEntry): boolean {
  const selfPerformance =
    entry.key === "performance" &&
    !hasPermission(auth, "report:read") &&
    hasPermission(auth, "report:read-self");
  if (!hasPermission(auth, "report:read") && !selfPerformance) return false;
  return entry.needs.every((code) => hasPermission(auth, code));
}

export function listReportCatalog(auth: AuthContext): ReportCatalogItem[] {
  return REPORT_ENTRIES.filter((entry) => canRunReport(auth, entry)).map((entry) => ({
    key: entry.key,
    title: entry.title,
    description: entry.description,
    category: entry.category,
    sensitive: Boolean(entry.sensitive),
  }));
}

export function reportScopeKind(auth: AuthContext): ReportScopeKind {
  if (auth.globalBuildingScope) return "ALL";
  if (!hasPermission(auth, "report:read")) return "OWN";
  return "BUILDINGS";
}

async function buildingCount(auth: AuthContext): Promise<number> {
  if (auth.globalBuildingScope) return prisma.building.count();
  return auth.buildingIds.length;
}

function cleanFilters(filters: ReportFilters): Record<string, unknown> {
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined));
}

async function assertFloorBelongsToBuilding(filters: ReportFilters): Promise<void> {
  if (!filters.floorId) return;
  if (filters.buildingId === "ALL") {
    throw new ReportError("INVALID_INPUT", "Filter lantai membutuhkan gedung tertentu");
  }
  const floor = await prisma.floor.findUnique({
    where: { id: filters.floorId },
    select: { buildingId: true },
  });
  if (!floor || floor.buildingId !== filters.buildingId) {
    throw new ReportError("INVALID_INPUT", "Lantai bukan milik gedung yang dipilih");
  }
}

export async function runReport(
  key: string,
  auth: AuthContext,
  filters: ReportFilters,
): Promise<ReportResult> {
  const entry = getReportEntry(key);
  if (!entry) throw new ReportError("NOT_FOUND", "Laporan tidak dikenal");
  if (!canRunReport(auth, entry)) {
    throw new ReportError("FORBIDDEN", "Anda tidak memiliki izin menjalankan laporan ini");
  }
  await assertFloorBelongsToBuilding(filters);

  const payload: ReportPayload = await runInReportTransaction((tx) =>
    entry.run(tx, auth, filters),
  );

  const meta: ReportMeta = {
    reportKey: entry.key,
    definitionVersion: REPORT_DEFINITION_VERSION,
    generatedAt: new Date().toISOString(),
    timezone: REPORT_TIMEZONE,
    period: { from: filters.from, to: filters.to },
    filters: cleanFilters(filters),
    scope: { kind: reportScopeKind(auth), buildingCount: await buildingCount(auth) },
    definitions: {
      ...entry.definitions,
      ...(payload.definitions ?? {}),
      timezone: "Semua tanggal dihitung dalam Asia/Jakarta; periode from..to inklusif.",
    },
    notes: payload.notes ?? [],
  };

  if (entry.sensitive) {
    // Sensitive reports are audited on every view; a failed audit means no data returned.
    await recordAudit({
      actorUserId: auth.userId,
      action: "REPORT_VIEW",
      module: "report",
      entityType: "reports",
      entityId: entry.key,
      newValues: {
        reportKey: entry.key,
        filters: meta.filters,
        scope: meta.scope,
        definitionVersion: meta.definitionVersion,
      },
      result: "SUCCESS",
    });
  }

  return { data: payload, meta };
}


