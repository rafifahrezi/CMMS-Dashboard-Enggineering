import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { createSchema, parseAssetListQuery } from "@/lib/assets/schemas";
import {
  assetErrorResponse,
  createAsset,
  listAssets,
} from "@/lib/assets/service";

function invalidInput() {
  return assetErrorResponse({
    ok: false,
    code: "INVALID_INPUT",
    message: "Input tidak valid",
  });
}

export async function GET(request: Request) {
  const auth = await guard("asset.list", request);
  if (auth.response) return auth.response;

  const parsed = parseAssetListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return assetErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.message,
    });
  }
  const result = await listAssets(auth.ctx, parsed.filters);
  if (!result.ok) return assetErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request, "asset.write");
  if (auth.response) return auth.response;

  const body = await readJsonBody(request);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return invalidInput();

  const result = await createAsset(
    auth.ctx,
    parsed.data,
    getRequestMeta(request),
  );
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
