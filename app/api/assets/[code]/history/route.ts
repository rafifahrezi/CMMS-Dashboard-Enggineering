import { guard } from "@/lib/auth/guard";
import {
  assetErrorResponse,
  getAssetHistory,
} from "@/lib/assets/service";

function decodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function parsePositive(raw: string | null): number | undefined | null {
  if (raw === null) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const auth = await guard("asset.history", request);
  if (auth.response) return auth.response;
  const { code } = await context.params;

  const params = new URL(request.url).searchParams;
  const page = parsePositive(params.get("page"));
  if (page === null) {
    return assetErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "page tidak valid",
    });
  }
  const pageSize = parsePositive(params.get("pageSize"));
  if (pageSize === null || (pageSize !== undefined && pageSize > 50)) {
    return assetErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "pageSize tidak valid",
    });
  }

  const result = await getAssetHistory(auth.ctx, decodeCode(code), {
    page,
    pageSize,
  });
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}
