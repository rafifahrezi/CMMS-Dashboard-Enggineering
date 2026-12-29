import { hasPermission } from "@/lib/authorization/access-control";
import type { AuthContext } from "@/lib/types/auth";
import { toCsv } from "@/lib/csv";
import { recordAudit } from "@/lib/security/audit";
import { MAX_REPORT_ROWS, ReportError } from "@/lib/reports/runner";
import { runReport } from "@/lib/reports/registry";
import type { ReportFilters, ReportTable } from "@/lib/reports/types";

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function tableToCsv(table: ReportTable): string {
  const headers = table.columns.map((column) => column.label);
  const rows = table.rows.map((row) => table.columns.map((column) => cellText(row[column.key])));
  return toCsv(headers, rows);
}

/**
 * Export one table of a report as CSV.
 * Order: report:export -> run -> audit REPORT_EXPORT -> return file.
 * A failed audit means no file is returned.
 */
export async function exportReportCsv(
  key: string,
  auth: AuthContext,
  filters: ReportFilters,
  tableName?: string,
): Promise<{ filename: string; csv: string; rows: number; table: string }> {
  if (!hasPermission(auth, "report:export")) {
    throw new ReportError("FORBIDDEN", "Anda tidak memiliki izin export laporan");
  }
  const result = await runReport(key, auth, filters);
  const tables = result.data.tables;
  if (tables.length === 0) {
    throw new ReportError("INVALID_INPUT", "Laporan tidak memiliki tabel untuk diexport");
  }
  let table: ReportTable | undefined;
  if (tableName) {
    table = tables.find((t) => t.name === tableName);
    if (!table) throw new ReportError("INVALID_INPUT", "Tabel tidak ditemukan pada laporan ini");
  } else {
    table = tables[0];
  }
  if (!table) throw new ReportError("INVALID_INPUT", "Tabel tidak ditemukan pada laporan ini");

  const totalRows = tables.reduce((sum, t) => sum + t.rows.length, 0);
  if (totalRows > MAX_REPORT_ROWS || table.rows.length > MAX_REPORT_ROWS) {
    throw new ReportError("TOO_MANY_ROWS", "Data terlalu banyak untuk diexport; persempit filter");
  }

  const csv = tableToCsv(table);
  // Audit before returning the file: if this write fails, no file is returned.
  await recordAudit({
    actorUserId: auth.userId,
    action: "REPORT_EXPORT",
    module: "report",
    entityType: "reports",
    entityId: key,
    newValues: {
      reportKey: key,
      filters: result.meta.filters,
      scope: result.meta.scope,
      table: table.name,
      rows: table.rows.length,
      rowCount: table.rows.length,
      tables: tables.map((t) => t.name),
      definitionVersion: result.meta.definitionVersion,
    },
    result: "SUCCESS",
  });

  const filename = `report-${key}-${filters.from}_${filters.to}.csv`;
  return { filename, csv, rows: table.rows.length, table: table.name };
}
