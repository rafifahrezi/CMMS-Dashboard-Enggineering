import { guard, guardMutation } from "@/lib/auth/guard";
import { readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parsePmId } from "@/lib/pm/rules";
import { updateScheduleSchema } from "@/lib/pm/schemas";
import {
  getSchedule,
  pmErrorResponse,
  updateSchedule,
} from "@/lib/pm/service";

type Ctx = { params: Promise<{ id: string }> };

function notFound() {
  return pmErrorResponse({ ok: false, code: "NOT_FOUND", message: "Jadwal PM tidak ditemukan" });
}

export async function GET(request: Request, context: Ctx) {
  const auth = await guard("pm:read", request);
  if (auth.response) return auth.response;
  const id = parsePmId((await context.params).id);
  if (id === null) return notFound();
  const result = await getSchedule(auth.ctx, id);
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data });
}

export async function PATCH(request: Request, context: Ctx) {
  const auth = await guardMutation(request, "pm:schedule-update");
  if (auth.response) return auth.response;
  const id = parsePmId((await context.params).id);
  if (id === null) return notFound();
  const parsed = updateScheduleSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return pmErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "Input jadwal tidak valid",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await updateSchedule(auth.ctx, id, parsed.data, getRequestMeta(request));
  if (!result.ok) return pmErrorResponse(result);
  return Response.json({ data: result.data });
}
