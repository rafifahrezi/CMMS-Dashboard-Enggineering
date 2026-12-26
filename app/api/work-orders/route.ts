import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { createSchema, parseWoListQuery } from "@/lib/work-orders/schemas";
import {
  createWo,
  listWos,
  woErrorResponse,
} from "@/lib/work-orders/service";

export async function GET(request: Request) {
  const auth = await guard("wo:read", request);
  if (auth.response) return auth.response;
  const parsed = parseWoListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await listWos(auth.ctx, parsed.filters);
  if (!result.ok) return woErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const body = await readJsonBody(request);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return woErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input tidak valid",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await createWo(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
