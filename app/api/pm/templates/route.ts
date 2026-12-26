import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import {
  createTemplateSchema,
  parsePmTemplateListQuery,
} from "@/lib/pm/schemas";
import {
  createTemplate,
  listTemplates,
  pmErrorResponse,
} from "@/lib/pm/service";

export async function GET(request: Request) {
  const auth = await guard("pm:read", request);
  if (auth.response) return auth.response;
  const parsed = parsePmTemplateListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return pmErrorResponse({ ok: false, code: "INVALID_INPUT", message: parsed.message });
  }
  const result = await listTemplates(auth.ctx, parsed.filters);
  if (!result.ok) return pmErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request, "pm:template-manage");
  if (auth.response) return auth.response;
  const parsed = createTemplateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return pmErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input template tidak valid",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await createTemplate(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
