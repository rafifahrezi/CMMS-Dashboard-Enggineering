import type { ReportFilters, ReportMetric, ReportScopeKind } from "@/lib/reports/types";

export const WIB = "Asia/Jakarta";

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB,
  dateStyle: "medium",
  timeStyle: "short",
});

const numberFormatter = new Intl.NumberFormat("id-ID");

export function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return `${dateTimeFormatter.format(date)} WIB`;
}

export function formatMetricValue(metric: ReportMetric): string {
  if (metric.value === null || metric.state === "undefined") return "N/A";
  if (metric.state === "missing") return "Data tidak tersedia";
  if (typeof metric.value === "number") {
    const unit = metric.unit ?? "";
    if (unit === "%") return `${numberFormatter.format(metric.value)}%`;
    if (unit === "IDR") return `IDR ${metric.value}`;
    return unit ? `${numberFormatter.format(metric.value)} ${unit}` : numberFormatter.format(metric.value);
  }
  const unit = metric.unit ?? "";
  if (unit === "IDR") return `IDR ${metric.value}`;
  return unit ? `${metric.value} ${unit}` : metric.value;
}

export function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (typeof value === "number") return numberFormatter.format(value);
  const raw = String(value);
  if (raw === "OPEN" || raw === "ASSIGNED" || raw === "IN_PROGRESS" || raw === "WAITING_PART" ||
      raw === "DONE" || raw === "VERIFIED" || raw === "CLOSED" || raw === "CANCELLED" ||
      raw === "LOW_STOCK" || raw === "OUT_OF_STOCK" || raw === "ACTIVE" || raw === "RETIRED" ||
      raw === "OUT_OF_SERVICE") {
    return raw.replaceAll("_", " ");
  }
  return raw;
}

export function filtersToSearchParams(filters: Partial<ReportFilters>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  return params;
}

export function scopeLabel(kind: ReportScopeKind, buildingCount: number): string {
  if (kind === "ALL") return `Semua gedung (${buildingCount})`;
  if (kind === "OWN") return "Data milik sendiri";
  return `${buildingCount} gedung dalam scope`;
}

export function statusLabel(metric: ReportMetric): string {
  if (metric.state === "undefined") return "Tidak terdefinisi (pembagi nol)";
  if (metric.state === "missing") return "Data tidak tersedia";
  return "";
}
