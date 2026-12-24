import { guard } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/security/request-meta";
import { ASSET_CSV_COLUMNS, toCsv } from "@/lib/assets/csv";
import { parseAssetListQuery } from "@/lib/assets/schemas";
import { assetErrorResponse, exportRows } from "@/lib/assets/service";

export async function GET(request: Request) {
  const auth = await guard("asset.export", request);
  if (auth.response) return auth.response;

  const parsed = parseAssetListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return assetErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.message,
    });
  }
  const result = await exportRows(
    auth.ctx,
    parsed.filters,
    getRequestMeta(request),
  );
  if (!result.ok) return assetErrorResponse(result);

  const csv = toCsv(ASSET_CSV_COLUMNS, result.data.rows);
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="assets-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
