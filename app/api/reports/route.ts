import { NextResponse } from "next/server";
import { guard } from "@/lib/auth/guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { listReportCatalog } from "@/lib/reports/registry";
import { ReportError, reportErrorResponse, reportGuardError } from "@/lib/reports/runner";

export async function GET(request: Request) {
  const auth = await guard(undefined, request);
  if (auth.response) return reportGuardError(auth.response);
  const ctx = auth.ctx;
  if (!hasPermission(ctx, "report:read") && !hasPermission(ctx, "report:read-self")) {
    return reportErrorResponse(new ReportError("FORBIDDEN", "Anda tidak memiliki izin mengakses laporan"));
  }
  return NextResponse.json(
    { data: listReportCatalog(ctx), meta: { timezone: "Asia/Jakarta", generatedAt: new Date().toISOString() } },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
