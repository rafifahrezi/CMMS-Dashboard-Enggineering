import { NextResponse } from "next/server";
import { guard } from "@/lib/auth/guard";
import { parseReportQuery } from "@/lib/reports/schemas";
import { getReportEntry, runReport } from "@/lib/reports/registry";
import { ReportError, reportErrorResponse, reportGuardError } from "@/lib/reports/runner";

function errorResponse(error: unknown): Response {
  if (error instanceof ReportError) return reportErrorResponse(error);
  return reportErrorResponse(new ReportError("INVALID_INPUT", "Gagal memuat laporan"));
}

export async function GET(
  request: Request,
  context: { params: Promise<{ key: string }> },
) {
  const auth = await guard(undefined, request);
  if (auth.response) return reportGuardError(auth.response);
  try {
    const { key } = await context.params;
    const entry = getReportEntry(key);
    if (!entry) throw new ReportError("NOT_FOUND", "Laporan tidak dikenal");
    const url = new URL(request.url);
    const parsed = parseReportQuery(entry.input, url.searchParams);
    if (!parsed.ok) throw new ReportError("INVALID_INPUT", parsed.message);
    const result = await runReport(key, auth.ctx, parsed.filters);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
