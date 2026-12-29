import type { Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "@/lib/types/auth";

export const REPORT_TIMEZONE = "Asia/Jakarta";
export const REPORT_DEFINITION_VERSION = "1.0.0";

export type ReportTableColumn = {
  key: string;
  label: string;
  numeric?: boolean;
};

export type ReportTable = {
  name: string;
  title: string;
  columns: ReportTableColumn[];
  rows: Record<string, unknown>[];
  total?: number;
  truncated?: boolean;
};

export type ReportMetric = {
  key: string;
  label: string;
  value: string | number | null;
  unit?: string;
  /** "undefined" = zero denominator (N/A), "missing" = source data absent. */
  state?: "ok" | "undefined" | "missing";
  hint?: string;
};

export type ReportSeriesPoint = { label: string; value: number | null };

export type ReportSeries = {
  key: string;
  name: string;
  unit: string;
  chart: "line" | "bar";
  points: ReportSeriesPoint[];
};

export type ReportPayload = {
  summary: ReportMetric[];
  tables: ReportTable[];
  series?: ReportSeries[];
  notes?: string[];
  definitions?: Record<string, string>;
};

export type ReportFilters = {
  from: string;
  to: string;
  buildingId: number | "ALL";
  floorId?: number;
  categoryId?: number;
  typeId?: number;
  bucket: "day" | "week" | "month";
  minCount?: number;
  top?: number;
  partId?: number;
  partCategory?: string;
};

export type ReportScopeKind = "ALL" | "BUILDINGS" | "OWN";

export type ReportMeta = {
  reportKey: string;
  definitionVersion: string;
  generatedAt: string;
  timezone: string;
  period: { from: string; to: string };
  filters: Record<string, unknown>;
  scope: { kind: ReportScopeKind; buildingCount: number };
  definitions: Record<string, string>;
  notes: string[];
};

export type ReportResult = {
  data: ReportPayload;
  meta: ReportMeta;
};

export type ReportRunner = (
  tx: Prisma.TransactionClient,
  auth: AuthContext,
  filters: ReportFilters,
) => Promise<ReportPayload>;
