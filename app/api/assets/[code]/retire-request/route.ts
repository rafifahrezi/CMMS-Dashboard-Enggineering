import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import {
  retireRequestSchema,
  retireResolveSchema,
} from "@/lib/assets/schemas";
import {
  assetErrorResponse,
  requestRetire,
  resolveRetire,
} from "@/lib/assets/service";

function decodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function invalidInput() {
  return assetErrorResponse({
    ok: false,
    code: "INVALID_INPUT",
    message: "Input tidak valid",
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const auth = await guardMutation(request, "asset.retire_request");
  if (auth.response) return auth.response;
  const { code } = await context.params;

  const body = await readJsonBody(request);
  const parsed = retireRequestSchema.safeParse(body);
  if (!parsed.success) return invalidInput();

  const result = await requestRetire(
    auth.ctx,
    decodeCode(code),
    parsed.data,
    getRequestMeta(request),
  );
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { code } = await context.params;

  const body = await readJsonBody(request);
  const parsed = retireResolveSchema.safeParse(body ?? {});
  if (!parsed.success) return invalidInput();

  const result = await resolveRetire(
    auth.ctx,
    decodeCode(code),
    parsed.data,
    getRequestMeta(request),
  );
  if (!result.ok) return assetErrorResponse(result);
  return Response.json({ data: result.data });
}
