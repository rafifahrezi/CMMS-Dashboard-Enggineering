import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parsePmId } from "@/lib/pm/rules";
import { rescheduleSchema } from "@/lib/pm/schemas";
import { pmErrorResponse, rescheduleSchedule } from "@/lib/pm/service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Ctx) {
  const auth = await guardMutation(request, "pm:reschedule");
  if (auth.response) return auth.response;
  const id = parsePmId((await context.params).id);
  if (id === null) {
    return pmErrorResponse({ ok: false, code: "NOT_FOUND", message: "Jadwal PM tidak ditemukan" });
  }
  const parsed = rescheduleSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return pmErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input reschedule tidak valid (alasan wajib diisi)",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await rescheduleSchedule(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data });
}
