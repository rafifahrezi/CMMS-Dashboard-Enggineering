import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import {
  createSchema,
  parseWrListQuery,
} from "@/lib/work-requests/schemas";
import {
  createWr,
  listWrs,
  wrErrorResponse,
} from "@/lib/work-requests/service";

function invalidInput(message = "Input tidak valid") {
  return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message });
}

export async function GET(request: Request) {
  const auth = await guard("wr:read", request);
  if (auth.response) return auth.response;

  const parsed = parseWrListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return invalidInput(parsed.message);
  const result = await listWrs(auth.ctx, parsed.filters);
  if (!result.ok) return wrErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request, "wr:create");
  if (auth.response) return auth.response;

  const body = await readJsonBody(request);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return invalidInput();

  const result = await createWr(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return wrErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
