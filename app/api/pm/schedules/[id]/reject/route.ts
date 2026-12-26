import { guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parsePmId } from "@/lib/pm/rules";
import { rejectScheduleSchema } from "@/lib/pm/schemas";
import { pmErrorResponse, rejectSchedule } from "@/lib/pm/service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Ctx) {
  const auth = await guardMutation(request, "pm:schedule-approve");
  if (auth.response) return auth.response;
  const id = parsePmId((await context.params).id);
  if (id === null) {
    return pmErrorResponse({ ok: false, code: "NOT_FOUND", message: "Jadwal PM tidak ditemukan" });
  }
  const parsed = rejectScheduleSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return pmErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input penolakan tidak valid (alasan wajib diisi)",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await rejectSchedule(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data });
}
