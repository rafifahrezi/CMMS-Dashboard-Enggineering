import { guard } from "@/lib/auth/guard";
import { getWrHistory, wrErrorResponse } from "@/lib/work-requests/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parsePositive(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guard("wr:history", request);
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return wrErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Request tidak ditemukan" });
  }
  const params = new URL(request.url).searchParams;
  const page = parsePositive(params.get("page"));
  if (page === null) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "page tidak valid" });
  }
  const pageSize = parsePositive(params.get("pageSize"));
  if (pageSize === null || (pageSize !== undefined && pageSize > 50)) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "pageSize tidak valid" });
  }
  const result = await getWrHistory(auth.ctx, id, { page, pageSize });
  if (!result.ok) return wrErrorResponse(result);
  return Response.json({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}
