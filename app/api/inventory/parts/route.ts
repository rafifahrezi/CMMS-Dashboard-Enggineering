import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parsePartListQuery, partCreateSchema } from "@/lib/inventory/schemas";
import { createPart, inventoryErrorResponse, listParts } from "@/lib/inventory/service";

function invalid(message = "Input tidak valid") {
  return inventoryErrorResponse({ ok: false, code: "INVALID_INPUT", message });
}

export async function GET(request: Request) {
  const auth = await guard("inv:read", request);
  if (auth.response) return auth.response;
  const parsed = parsePartListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return invalid(parsed.message);
  const result = await listParts(auth.ctx, parsed.filters);
  if (!result.ok) return inventoryErrorResponse(result);
  return jsonOk({
    data: result.data.rows,
    page: result.data.page,
    pageSize: result.data.pageSize,
    total: result.data.total,
  });
}

export async function POST(request: Request) {
  const auth = await guardMutation(request, "inv:part-manage");
  if (auth.response) return auth.response;
  const parsed = partCreateSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return inventoryErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: parsed.error.issues[0]?.message ?? "Input tidak valid",
      details: { issues: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  const result = await createPart(auth.ctx, parsed.data, getRequestMeta(request));
  if (!result.ok) return inventoryErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
