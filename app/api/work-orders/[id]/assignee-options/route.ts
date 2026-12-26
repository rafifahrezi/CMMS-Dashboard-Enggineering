import { guard } from "@/lib/auth/guard";
import { getAssigneeOptions, woErrorResponse } from "@/lib/work-orders/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guard("wo:assign", request);
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
  }
  const result = await getAssigneeOptions(auth.ctx, id);
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data });
}
