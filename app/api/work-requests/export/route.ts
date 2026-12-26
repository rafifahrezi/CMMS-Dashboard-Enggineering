import { guard } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/security/request-meta";
import { WR_CSV_COLUMNS, toCsv } from "@/lib/csv";
import { parseWrListQuery } from "@/lib/work-requests/schemas";
import { exportWrRows, wrErrorResponse } from "@/lib/work-requests/service";

export async function GET(request: Request) {
  const auth = await guard("wr:export", request);
  if (auth.response) return auth.response;

  const parsed = parseWrListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await exportWrRows(
    auth.ctx,
    parsed.filters,
    getRequestMeta(request),
  );
  if (!result.ok) return wrErrorResponse(result);

  const csv = toCsv(WR_CSV_COLUMNS, result.data.rows);
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="work-requests-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
