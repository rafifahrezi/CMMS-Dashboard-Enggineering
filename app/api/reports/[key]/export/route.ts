import { guard } from "@/lib/auth/guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { parseReportQuery } from "@/lib/reports/schemas";
import { getReportEntry } from "@/lib/reports/registry";
import { ReportError, reportErrorResponse, reportGuardError } from "@/lib/reports/runner";
import { exportReportCsv } from "@/lib/reports/export";

function errorResponse(error: unknown): Response {
  if (error instanceof ReportError) return reportErrorResponse(error);
  return reportErrorResponse(new ReportError("INVALID_INPUT", "Gagal export laporan"));
}

export async function GET(
  request: Request,
  context: { params: Promise<{ key: string }> },
) {
  const auth = await guard(undefined, request);
  if (auth.response) return reportGuardError(auth.response);
  try {
    if (!hasPermission(auth.ctx, "report:export")) {
      throw new ReportError("FORBIDDEN", "Anda tidak memiliki izin export laporan");
    }
    const { key } = await context.params;
    const entry = getReportEntry(key);
    if (!entry) throw new ReportError("NOT_FOUND", "Laporan tidak dikenal");
    const url = new URL(request.url);
    const table = url.searchParams.get("table") ?? undefined;
    if (table !== undefined && table.length > 100) {
      throw new ReportError("INVALID_INPUT", "Nama tabel tidak valid");
    }
    const query = new URLSearchParams(url.searchParams);
    query.delete("table");
    const parsed = parseReportQuery(entry.input, query);
    if (!parsed.ok) throw new ReportError("INVALID_INPUT", parsed.message);
    const result = await exportReportCsv(key, auth.ctx, parsed.filters, table);
    return new Response(result.csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
