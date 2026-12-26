import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { generateDueSchema } from "@/lib/pm/schemas";
import { generateDue, pmErrorResponse } from "@/lib/pm/service";

export async function POST(request: Request) {
  const auth = await guardMutation(request, "pm:generate");
  if (auth.response) return auth.response;
  const body = (await readJsonBody(request)) ?? {};
  const parsed = generateDueSchema.safeParse(body);
  if (!parsed.success) {
    return pmErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Input tidak valid" });
  }
  const result = await generateDue(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data });
}
