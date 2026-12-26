import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parsePmId } from "@/lib/pm/rules";
import { templateVersionSchema } from "@/lib/pm/schemas";
import { createTemplateVersion, pmErrorResponse } from "@/lib/pm/service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Ctx) {
  const auth = await guardMutation(request, "pm:template-manage");
  if (auth.response) return auth.response;
  const id = parsePmId((await context.params).id);
  if (id === null) {
    return pmErrorResponse({ ok: false, code: "NOT_FOUND", message: "Template PM tidak ditemukan" });
  }
  const body = (await readJsonBody(request)) ?? {};
  const parsed = templateVersionSchema.safeParse(body);
  if (!parsed.success) {
    return pmErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Input tidak valid" });
  }
  const result = await createTemplateVersion(auth.ctx, id, getRequestMeta(request));
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
