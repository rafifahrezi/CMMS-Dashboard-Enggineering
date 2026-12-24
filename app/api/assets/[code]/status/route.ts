import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { statusSchema } from "@/lib/assets/schemas";
import { assetErrorResponse, changeStatus } from "@/lib/assets/service";

function decodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { code } = await context.params;

  const body = await readJsonBody(request);
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return assetErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input tidak valid",
    });
  }
  const result = await changeStatus(
    auth.ctx,
    decodeCode(code),
    parsed.data,
    getRequestMeta(request),
  );
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({ data: result.data });
}
