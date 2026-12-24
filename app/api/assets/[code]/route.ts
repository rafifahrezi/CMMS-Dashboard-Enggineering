import { guard, guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { updateSchema } from "@/lib/assets/schemas";
import {
  assetErrorResponse,
  getAssetByCode,
  updateAsset,
} from "@/lib/assets/service";

function decodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const auth = await guard("asset.read", request);
  if (auth.response) return auth.response;
  const { code } = await context.params;
  const result = await getAssetByCode(auth.ctx, decodeCode(code));
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const auth = await guardMutation(request, "asset.write");
  if (auth.response) return auth.response;
  const { code } = await context.params;

  const body = await readJsonBody(request);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return assetErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input tidak valid",
    });
  }
  const result = await updateAsset(
    auth.ctx,
    decodeCode(code),
    parsed.data,
    getRequestMeta(request),
  );
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({ data: result.data });
}

export function DELETE() {
  return new Response(
    JSON.stringify({
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Aset tidak mendukung hapus permanen",
      },
    }),
    {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "GET, PATCH" },
    },
  );
}
