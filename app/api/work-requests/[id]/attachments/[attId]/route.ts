import { guard, guardMutation } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/security/request-meta";
import {
  getAttachment,
  removeAttachment,
  wrErrorResponse,
} from "@/lib/work-requests/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function safeHeaderName(name: string): string {
  return name.replace(/["\\\r\n]/g, "_");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; attId: string }> },
) {
  const auth = await guard("wr:read", request);
  if (auth.response) return auth.response;
  const { id: rawId, attId: rawAttId } = await context.params;
  const id = parseId(rawId);
  const attId = parseId(rawAttId);
  if (id === null || attId === null) {
    return wrErrorResponse({ ok: false, code: "NOT_FOUND", message: "Lampiran tidak ditemukan" });
  }
  const result = await getAttachment(auth.ctx, id, attId);
  if (!result.ok) return wrErrorResponse(result);
  return new Response(new Uint8Array(result.data.buffer), {
    status: 200,
    headers: {
      "Content-Type": result.data.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${safeHeaderName(result.data.originalName)}"`,
    },
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; attId: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { id: rawId, attId: rawAttId } = await context.params;
  const id = parseId(rawId);
  const attId = parseId(rawAttId);
  if (id === null || attId === null) {
    return wrErrorResponse({ ok: false, code: "NOT_FOUND", message: "Lampiran tidak ditemukan" });
  }
  const result = await removeAttachment(
    auth.ctx,
    id,
    attId,
    getRequestMeta(request),
  );
  if (!result.ok) return wrErrorResponse(result);
  return Response.json({ data: result.data });
}
